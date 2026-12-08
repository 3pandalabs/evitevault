import { and, asc, eq, isNull, lt, lte, or } from "drizzle-orm";
import { db } from "../db/index.js";
import { printOrderItems, printOrders, type PrintOrder } from "../db/schema.js";
import { gelatoProvider, lobProvider } from "../lib/print/access.js";
import {
  afterSubmitFailure,
  gelatoReference,
  isDue,
  isoDay,
  lobIdempotencyKey,
  lobSendDate,
  piecesToSubmit,
  STALE_SUBMITTING_MS,
} from "../lib/print/orderPolicy.js";
import { PrintProviderError } from "../lib/print/providers/types.js";
import { featureMode } from "../lib/videoInvites/policy.js";
import { alertAdmin, notifyHost, rollupOrder } from "../lib/print/store.js";
import { presignProviderDownload } from "../plugins/r2.js";

// Sends paid print orders to the provider, one at a time, inside the API
// process: the same "one interval in the one container" shape as
// jobs/videoInvites.ts.
//
// Safety properties:
//   - Only `paid` rows are claimed, and only the signed Stripe webhook writes
//     `paid`. The claim is a conditional UPDATE (paid -> submitting), so two
//     overlapping ticks (or two API copies) never take the same order.
//   - Lob: one postcard per guest with Idempotency-Key = orderId:guestId. Each
//     created piece id is stored at once, and a retry only creates the pieces
//     still without one, so nothing is mailed twice.
//   - Gelato: one order with orderReferenceId = rsvpvault-<orderId>. Before
//     retrying after a transient error (a timeout may have landed), the job
//     searches by that reference first and adopts what it finds.
//   - Transient errors release the order back to `paid` with backoff
//     (1, 4, 16, 64 min); a permanent error or the 5th attempt fails it with
//     refund_needed, emails ops ("PRINT ORDER FAILED, REFUND NEEDED") and the host.
//   - A `submitting` row older than 15 min (process died) goes back to `paid`.

const EVERY_MS = 60 * 1000;
const FIRST_RUN_MS = 2 * 60 * 1000;

type Log = { info: (m: unknown, msg?: string) => void; warn: (m: unknown, msg?: string) => void; error: (m: unknown, msg?: string) => void };

let running = false;

function asLog(log: (msg: string) => void): Log {
  const f = (m: unknown, msg?: string) => log(msg ? `${msg} ${JSON.stringify(m)}` : String(m));
  return { info: f, warn: f, error: f };
}

export async function runPrintOrdersTick(logFn: (msg: string) => void, now = new Date()): Promise<void> {
  if (running) return;
  running = true;
  const log = asLog(logFn);
  try {
    // Reclaim work a dead process left half done (attempts still count).
    await db
      .update(printOrders)
      .set({ status: "paid", claimedAt: null, updatedAt: now })
      .where(and(eq(printOrders.status, "submitting"), lt(printOrders.claimedAt, new Date(now.getTime() - STALE_SUBMITTING_MS))));

    const candidates = await db
      .select()
      .from(printOrders)
      .where(
        and(
          eq(printOrders.status, "paid"),
          or(isNull(printOrders.nextAttemptAt), lte(printOrders.nextAttemptAt, now)),
          // Gelato waits for its send date; Lob goes at once (it holds the pieces).
          or(eq(printOrders.provider, "lob"), lte(printOrders.sendDate, isoDay(now))),
        ),
      )
      .orderBy(asc(printOrders.paidAt))
      .limit(5);
    const next = candidates.find((o) => isDue(o, now));
    if (!next) return;

    const [order] = await db
      .update(printOrders)
      .set({ status: "submitting", claimedAt: now, updatedAt: now })
      .where(and(eq(printOrders.id, next.id), eq(printOrders.status, "paid")))
      .returning();
    if (!order) return;

    const attempts = order.attempts + 1;
    try {
      if (order.provider === "lob") await submitLob(order, now, log);
      else await submitGelato(order, attempts, log);
      await db
        .update(printOrders)
        .set({ attempts, submittedAt: new Date(), claimedAt: null, lastError: null, nextAttemptAt: null, updatedAt: new Date() })
        .where(eq(printOrders.id, order.id));
      logFn(`print order ${order.id} submitted to ${order.provider}`);
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 1000);
      const outcome = afterSubmitFailure(attempts, err, new Date());
      await db
        .update(printOrders)
        .set({
          status: outcome.status,
          attempts,
          nextAttemptAt: outcome.nextAttemptAt,
          refundNeeded: outcome.refundNeeded || order.refundNeeded,
          claimedAt: null,
          lastError: message,
          updatedAt: new Date(),
        })
        .where(and(eq(printOrders.id, order.id), eq(printOrders.status, "submitting")));
      if (outcome.alert) {
        logFn(`PRINT ORDER FAILED, REFUND NEEDED: order ${order.id} (${order.chargeCents} cents, ${order.stripePaymentIntentId ?? "no payment intent"}): ${message}`);
        await alertAdmin(order, message, log);
        await notifyHost(order.id, "problem", log);
      } else {
        logFn(`print order ${order.id} attempt ${attempts} failed, will retry: ${message}`);
      }
    }
  } finally {
    running = false;
  }
}

/**
 * Lob: one postcard per item. A permanent error on ONE piece (an address Lob
 * refuses) fails that piece only; a transient error stops the run and throws,
 * so the order is retried and only the remaining pieces are created.
 */
async function submitLob(order: PrintOrder, now: Date, log: Log): Promise<void> {
  if (!order.frontKey || !order.backKey) throw new PrintProviderError("lob", "permanent", "order has no artwork");
  const [frontUrl, backUrl] = await Promise.all([presignProviderDownload(order.frontKey), presignProviderDownload(order.backKey)]);
  const items = await db.select().from(printOrderItems).where(eq(printOrderItems.orderId, order.id));
  const lob = lobProvider();
  const sendDate = lobSendDate(order.sendDate, now);
  for (const item of piecesToSubmit(items)) {
    try {
      const piece = await lob.createOrder({
        testMode: order.testMode,
        idempotencyKey: lobIdempotencyKey(order.id, item.guestId ?? item.id),
        orderId: order.id,
        guestId: item.guestId ?? item.id,
        to: {
          name: item.name,
          line1: item.line1,
          line2: item.line2,
          city: item.city,
          region: item.region,
          postalCode: item.postalCode,
          country: item.country,
        },
        quantity: 1,
        frontUrl,
        backUrl,
        sendDate,
      });
      await db
        .update(printOrderItems)
        .set({ providerPieceId: piece.providerOrderId, status: "submitted", lastError: null, updatedAt: new Date() })
        .where(and(eq(printOrderItems.id, item.id), eq(printOrderItems.status, "pending")));
    } catch (err) {
      if (err instanceof PrintProviderError && !err.transient) {
        await db
          .update(printOrderItems)
          .set({ status: "failed", lastError: err.message.slice(0, 500), updatedAt: new Date() })
          .where(and(eq(printOrderItems.id, item.id), eq(printOrderItems.status, "pending")));
        continue;
      }
      throw err;
    }
  }
  const after = await db
    .select({ status: printOrderItems.status })
    .from(printOrderItems)
    .where(eq(printOrderItems.orderId, order.id));
  if (after.length > 0 && after.every((i) => i.status === "failed")) {
    throw new PrintProviderError("lob", "permanent", "every postcard was refused");
  }
  await db
    .update(printOrders)
    .set({ status: "submitted", updatedAt: new Date() })
    .where(and(eq(printOrders.id, order.id), eq(printOrders.status, "submitting")));
  await notifyHost(order.id, "submitted", log);
  // Some pieces refused: flags the partial refund and tells the host.
  await rollupOrder(order.id, log);
}

async function submitGelato(order: PrintOrder, attempts: number, log: Log): Promise<void> {
  if (!order.frontKey) throw new PrintProviderError("gelato", "permanent", "order has no artwork");
  if (!order.shipTo) throw new PrintProviderError("gelato", "permanent", "order has no shipping address");
  const gelato = gelatoProvider();
  const reference = gelatoReference(order.id);
  // A retry after a timeout: the earlier create may have landed. Adopt it.
  let placed = attempts > 1 ? await gelato.findByReference(reference, { testMode: order.testMode }) : null;
  if (!placed) {
    placed = await gelato.createOrder({
      testMode: order.testMode,
      idempotencyKey: reference,
      orderId: order.id,
      to: { ...order.shipTo, line2: order.shipTo.line2 ?? null },
      quantity: order.quantity,
      frontUrl: await presignProviderDownload(order.frontKey),
      ...(order.shipmentMethodUid ? { shipmentMethodUid: order.shipmentMethodUid } : {}),
    });
  }
  await db
    .update(printOrders)
    .set({ status: "submitted", providerOrderId: placed.providerOrderId, trackingUrl: placed.trackingUrl ?? null, updatedAt: new Date() })
    .where(and(eq(printOrders.id, order.id), eq(printOrders.status, "submitting")));
  await notifyHost(order.id, "submitted", log);
}

/** Started unless PRINT_US is off (it is off by default). */
export function startPrintOrdersJob(log: (msg: string) => void): void {
  if (featureMode(process.env.PRINT_US) === "off") return;
  const tick = () => runPrintOrdersTick(log).catch((err) => log(`print order job error: ${String(err)}`));
  setTimeout(() => {
    void tick();
    setInterval(() => void tick(), EVERY_MS);
  }, FIRST_RUN_MS);
}
