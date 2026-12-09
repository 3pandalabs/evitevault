import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import { db } from "../../db/index.js";
import { events, greetings, printOrderItems, printOrders, type PrintOrder } from "../../db/schema.js";
import { env } from "../../env.js";
import { buildPrintAdminAlert, buildPrintEmail, type PrintEmailKind } from "../emails/print.js";
import { mailerConfigured, sendMail } from "../mailer.js";
import { newUserAlertTo } from "../newUserAlert.js";
import { hostIdentity } from "../testMode/index.js";
import { isUndeliverableEmail } from "../testMode/policy.js";
import { deleteObject } from "../../plugins/r2.js";
import { providerByName } from "./access.js";
import {
  decidePrintPaid,
  emailFor,
  groupChargeCents,
  mixedPartLabel,
  itemUpdate,
  orderRollupMove,
  printOrderLinks,
  type ItemStatus,
  type PrintWebhookAction,
} from "./orderPolicy.js";
import { orderStatusFor, transitionDecision, type PrintOrderStatus } from "./policy.js";
import type { NormalizedEvent, ProviderStatus } from "./providers/types.js";

// Printed cards: the database side of payments, provider events and host
// email. Every status write is a conditional UPDATE on the status it leaves,
// so Stripe / Lob / Gelato retries and replays change nothing.

type Log = Pick<FastifyBaseLogger, "info" | "warn" | "error">;

// ---------------------------------------------------------------------------
// Host email (once per kind per order).
// ---------------------------------------------------------------------------

export async function notifyHost(orderId: string, kind: PrintEmailKind, log: Log): Promise<void> {
  try {
    // Claim the kind first: two deliveries racing send one email.
    const [order] = await db
      .update(printOrders)
      .set({ notified: sql`${printOrders.notified} || to_jsonb(${kind}::text)` })
      .where(and(eq(printOrders.id, orderId), sql`not jsonb_exists(${printOrders.notified}, ${kind})`))
      .returning();
    if (!order || !mailerConfigured()) return;
    // An event's invitation, or a greeting mailed as holiday cards.
    const [titled] = order.eventId
      ? await db.select({ title: events.title }).from(events).where(eq(events.id, order.eventId)).limit(1)
      : order.greetingId
        ? await db.select({ title: greetings.title }).from(greetings).where(eq(greetings.id, order.greetingId)).limit(1)
        : [];
    // A mixed order: the host's page is the order's (parent's) page, and the
    // "confirmed" email covers both parts with the one total they paid.
    const parts = await orderParts(order);
    const links = printOrderLinks({ ...order, id: order.parentOrderId ?? order.id }, env.WEB_ORIGIN);
    const pack = !order.parentOrderId ? parts.find((p) => p.id !== order.id) : undefined;
    const id = await hostIdentity(order.hostId);
    const to = id.safeTo[0];
    if (!to || isUndeliverableEmail(to)) return;
    const mail = buildPrintEmail({
      to,
      kind,
      eventTitle:
        titled?.title ??
        (order.source === "business_card"
          ? `${order.businessCard?.company || "your"} business cards`
          : order.source === "greeting"
            ? "your holiday cards"
            : "your event"),
      mode: order.deliveryMode as "mail_to_guests" | "ship_to_host",
      quantity: order.quantity,
      totalCents: kind === "confirmed" ? groupChargeCents(parts) : order.chargeCents,
      sendDate: order.sendDate,
      orderUrl: links.orderUrl,
      ...(kind === "confirmed" && pack ? { alsoShipCards: pack.quantity } : {}),
      ...(order.parentOrderId ? { handOut: true } : {}),
      audience: links.audience,
      trackingUrl: order.trackingUrl,
      testMode: order.testMode,
    });
    const r = await sendMail([mail], (m) => log.info(m));
    if (!r.delivered) log.warn({ orderId, kind }, "print email not delivered");
  } catch (err) {
    log.error({ orderId, kind, err: String(err) }, "print email failed");
  }
}

/**
 * The rows one checkout paid for: a plain order alone, or a mixed order's
 * postcards order and its hand-out pack part (either row may be given).
 */
export async function orderParts(order: Pick<PrintOrder, "id" | "parentOrderId">): Promise<PrintOrder[]> {
  const root = order.parentOrderId ?? order.id;
  return db
    .select()
    .from(printOrders)
    .where(or(eq(printOrders.id, root), eq(printOrders.parentOrderId, root)));
}

/** The ops alert for an order that failed for good. Never throws. */
export async function alertAdmin(order: PrintOrder, error: string, log: Log): Promise<void> {
  try {
    const to = process.env.PRINT_ALERT_EMAIL?.trim() || newUserAlertTo();
    if (!to || !mailerConfigured()) return;
    // A mixed order fails per part: say which one, so ops refunds only that.
    const part = order.parentOrderId ? null : (await orderParts(order)).find((p) => p.id !== order.id);
    const partLabel = mixedPartLabel(order, part?.id ?? null);
    await sendMail(
      [
        buildPrintAdminAlert(to, {
          orderId: order.id,
          provider: order.provider,
          mode: order.deliveryMode,
          quantity: order.quantity,
          chargeCents: order.chargeCents,
          testMode: order.testMode,
          paymentIntent: order.stripePaymentIntentId,
          error,
          part: partLabel,
        }),
      ],
      (m) => log.info(m),
    );
  } catch (err) {
    log.error({ orderId: order.id, err: String(err) }, "print admin alert failed");
  }
}

// ---------------------------------------------------------------------------
// Stripe.
// ---------------------------------------------------------------------------

export async function applyPrintStripeEvent(
  action: Exclude<PrintWebhookAction, { kind: "none" }>,
  log: Log,
): Promise<"paid" | "already" | "cancelled" | "not_found" | "amount_mismatch"> {
  const [row] = await db.select().from(printOrders).where(eq(printOrders.id, action.orderId)).limit(1);
  if (!row) return "not_found";
  // A mixed order: this checkout also pays for its hand-out pack part. Every
  // write below covers the order and its part in ONE statement.
  const parts = await orderParts(row);
  const partIds = parts.map((p) => p.id);
  const inGroup = inArray(printOrders.id, partIds);

  if (action.kind === "print_expired") {
    const gone = await db
      .update(printOrders)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(and(inGroup, eq(printOrders.status, "pending_payment")))
      .returning({ id: printOrders.id });
    if (!gone.some((g) => g.id === row.id)) return "already";
    await db
      .update(printOrderItems)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(inArray(printOrderItems.orderId, partIds));
    // Abandoned checkout: the PDFs were made for nothing.
    for (const p of parts) for (const key of [p.frontKey, p.backKey]) if (key) await deleteObject(key).catch(() => undefined);
    return "cancelled";
  }

  // The session's amount is the order's charge plus its part's.
  const decision = decidePrintPaid({ status: row.status, chargeCents: groupChargeCents(parts) }, action.amountTotal);
  if (decision === "already") {
    // Paid after the host cancelled (or after the session was expired): the
    // money arrived for nothing. Flag it for a refund, once.
    if (row.status === "cancelled" && !row.refundNeeded) {
      const flagged = await db
        .update(printOrders)
        .set({ refundNeeded: true, stripePaymentIntentId: action.paymentIntent, updatedAt: new Date() })
        .where(and(inGroup, eq(printOrders.status, "cancelled"), eq(printOrders.refundNeeded, false)))
        .returning({ id: printOrders.id });
      if (flagged.length) log.error({ orderId: row.id }, "PRINT ORDER PAID AFTER CANCEL, REFUND NEEDED");
    }
    return "already";
  }
  if (decision === "amount_mismatch") {
    log.error({ orderId: row.id, amountTotal: action.amountTotal }, "print order amount mismatch");
    return "amount_mismatch";
  }
  const now = new Date();
  const updated = await db
    .update(printOrders)
    .set({
      status: "paid",
      paidAt: now,
      // The session belongs to the order; its part never holds one.
      stripeSessionId: sql`case when ${printOrders.id} = ${row.id} then ${action.sessionId} else null end`,
      stripePaymentIntentId: action.paymentIntent,
      nextAttemptAt: null,
      updatedAt: now,
    })
    .where(and(inGroup, eq(printOrders.status, "pending_payment")))
    .returning({ id: printOrders.id });
  if (!updated.some((u) => u.id === row.id)) return "already";
  log.info({ orderId: row.id, parts: updated.length }, "print order paid");
  await notifyHost(row.id, "confirmed", log);
  return "paid";
}

// ---------------------------------------------------------------------------
// Provider events.
// ---------------------------------------------------------------------------

/** Moves an order by the transition rules; emails the host on the moves that matter. */
export async function moveOrder(
  order: Pick<PrintOrder, "id" | "status">,
  to: PrintOrderStatus,
  log: Log,
  extra: Partial<Pick<PrintOrder, "trackingUrl" | "refundNeeded">> = {},
): Promise<"apply" | "noop" | "reject"> {
  const decision = transitionDecision(order.status as PrintOrderStatus, to);
  if (decision !== "apply") return decision;
  const refund = to === "failed" || to === "returned" ? { refundNeeded: true } : {};
  const done = await db
    .update(printOrders)
    .set({ status: to, ...refund, ...extra, updatedAt: new Date() })
    .where(and(eq(printOrders.id, order.id), eq(printOrders.status, order.status)))
    .returning({ id: printOrders.id });
  if (!done.length) return "noop"; // someone else moved it first
  log.info({ orderId: order.id, from: order.status, to }, "print order moved");
  const mail = emailFor(to);
  if (mail) await notifyHost(order.id, mail, log);
  return "apply";
}

/** After a piece changed: roll the order up from all its pieces. */
export async function rollupOrder(orderId: string, log: Log): Promise<void> {
  const [order] = await db.select().from(printOrders).where(eq(printOrders.id, orderId)).limit(1);
  if (!order) return;
  const items = await db
    .select({ status: printOrderItems.status })
    .from(printOrderItems)
    .where(eq(printOrderItems.orderId, orderId));
  const statuses = items.map((i) => i.status as ItemStatus);
  const next = orderRollupMove(order.status as PrintOrderStatus, statuses);
  if (next) await moveOrder(order, next, log);
  // A piece that dropped out of an order still going ahead is a partial refund.
  if (!order.refundNeeded && statuses.some((s) => s === "failed" || s === "returned")) {
    await db.update(printOrders).set({ refundNeeded: true, updatedAt: new Date() }).where(eq(printOrders.id, orderId));
    await notifyHost(orderId, "problem", log);
  }
}

/** One Lob postcard event. Unknown piece ids are acknowledged and ignored. */
export async function applyLobEvent(ev: NormalizedEvent, log: Log): Promise<"applied" | "noop" | "ignored"> {
  if (!ev.status) return "ignored";
  const [item] = await db
    .select()
    .from(printOrderItems)
    .where(eq(printOrderItems.providerPieceId, ev.providerOrderId))
    .limit(1);
  if (!item) return "ignored";
  const r = itemUpdate(item.status as ItemStatus, ev.status);
  if (r.decision !== "apply") {
    if (r.decision === "reject") log.warn({ itemId: item.id, from: item.status, to: r.to, type: ev.eventType }, "lob event rejected");
    return "noop";
  }
  const done = await db
    .update(printOrderItems)
    .set({ status: r.to, updatedAt: new Date() })
    .where(and(eq(printOrderItems.id, item.id), eq(printOrderItems.status, item.status)))
    .returning({ id: printOrderItems.id });
  if (!done.length) return "noop";
  await rollupOrder(item.orderId, log);
  return "applied";
}

/**
 * One Gelato event: the body is unsigned, so it only names the order. The
 * status comes from GET /orders/{id} with our own key, never from the body.
 */
export async function applyGelatoEvent(ev: NormalizedEvent, log: Log): Promise<"applied" | "noop" | "ignored"> {
  const [order] = await db
    .select()
    .from(printOrders)
    .where(and(eq(printOrders.provider, "gelato"), eq(printOrders.providerOrderId, ev.providerOrderId)))
    .limit(1);
  if (!order) return "ignored";
  const fresh = await providerByName("gelato").getOrderStatus(ev.providerOrderId, { testMode: order.testMode });
  return applyOrderStatus(order, fresh.status, fresh.trackingUrl ?? null, log);
}

export async function applyOrderStatus(
  order: PrintOrder,
  status: ProviderStatus,
  trackingUrl: string | null,
  log: Log,
): Promise<"applied" | "noop" | "ignored"> {
  if (trackingUrl && trackingUrl !== order.trackingUrl) {
    await db.update(printOrders).set({ trackingUrl, updatedAt: new Date() }).where(eq(printOrders.id, order.id));
    order = { ...order, trackingUrl };
  }
  const r = await moveOrder(order, orderStatusFor(status), log);
  return r === "apply" ? "applied" : "noop";
}
