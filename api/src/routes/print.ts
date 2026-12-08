import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { db } from "../db/index.js";
import {
  guests,
  hostAddresses,
  printOrderItems,
  printOrders,
  users,
  type Event,
  type PrintAddressSnapshot,
  type PrintOrder,
  type PrintOrderItem,
} from "../db/schema.js";
import { env } from "../env.js";
import { loadOwnedEvent } from "../lib/ownership.js";
import { normalizeUsAddress } from "../lib/print/address.js";
import { gelatoProvider, lobProvider, printVisible, providerFor, providerByName } from "../lib/print/access.js";
import {
  cancelPlan,
  checkoutGate,
  defaultBackMessage,
  hostOrderState,
  isoDay,
  MODE_PRODUCTS,
  sendDateProblem,
  splitGuestsByAddress,
} from "../lib/print/orderPolicy.js";
import {
  buildCardBackPdf5x7,
  buildCardPdf,
  buildPostcardBackPdf,
  buildPostcardFrontPdf,
  buildTwoSidedPdf,
  GELATO_5X7_FILE_MM,
} from "../lib/print/pdf.js";
import { gelatoEstimate } from "../lib/print/providers/gelato.js";
import {
  CARD_STEP,
  checkCutoff,
  cutoffDays,
  CUTOFF_ENV,
  MIN_CARDS,
  MAX_CARDS,
  printPriceCents,
  PRINT_PRICE_ENV,
  priceOrder,
  type PrintOrderStatus,
} from "../lib/print/policy.js";
import { DELIVERY_MODES, PrintProviderError, type DeliveryMode, type Quote } from "../lib/print/providers/types.js";
import { createPrintCheckoutSession, printStripeConfigured } from "../lib/print/stripe.js";
import { applyGelatoEvent, applyLobEvent, moveOrder, rollupOrder } from "../lib/print/store.js";
import { hostIdentity } from "../lib/testMode/index.js";
import { isUndeliverableEmail } from "../lib/testMode/policy.js";
import type { PrintProduct } from "../lib/theme.js";
import {
  deleteObject,
  getObjectBytes,
  headObject,
  presignUpload,
  printArtworkKey,
  printPdfKey,
  PRINT_ART_MAX_BYTES,
  putObject,
} from "../plugins/r2.js";

// Printed cards, PR 4 (infra/plans/printed-cards.md). US only.
//
//   mail_to_guests  a 6x9 postcard to each guest with an address (Lob)
//   ship_to_host    a box of 5x7 two-sided cards to the host, packs of 10 (Gelato)
//
// PRINT_US = on | admins | off (default off): off for the caller = every host
// route here answers 404. PRINT_PROVIDER_LOB / _GELATO switch each mode.
// Only the signed Stripe webhook (POST /webhooks/stripe, routePrintEvent)
// marks an order paid, and only paid orders reach a provider
// (jobs/printOrders.ts). Owner only: a co-host never orders for an event.

const modeSchema = z.enum(DELIVERY_MODES);
const addressBody = z.object({
  name: z.string().trim().min(1).max(100),
  addressLine1: z.string().max(200),
  addressLine2: z.string().max(200).nullish(),
  city: z.string().max(100),
  region: z.string().max(2),
  postalCode: z.string().max(10),
  country: z.string().max(3).nullish(),
});

const checkoutBody = z.object({
  mode: modeSchema,
  product: z.enum(["print-5x7", "print-6x9", "print-6x9-landscape"]),
  sendDate: z.string().max(10),
  artworkKey: z.string().max(300),
  backMessage: z.string().max(600).nullish(),
  /** Mail to guests: a subset of the ready guests (default: all of them). */
  guestIds: z.array(z.string().uuid()).max(MAX_CARDS).nullish(),
  /** Ship to host: how many cards, in packs of 10 (10, 20, 30...). */
  quantity: z.number().int().min(1).max(MAX_CARDS).nullish(),
  /** Ship to host: where to (default: the saved host address). Saved back. */
  shipTo: addressBody.nullish(),
});

const ORDER_STATUSES_OPEN = ["paid", "submitting"] as const;

function unitPrice(mode: DeliveryMode): number {
  return printPriceCents(mode, process.env[PRINT_PRICE_ENV[mode]]);
}

function whenLine(event: Event): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: event.timezone || "UTC",
    }).format(event.startsAt);
  } catch {
    return event.startsAt.toUTCString();
  }
}

async function readyGuests(eventId: string) {
  const rows = await db
    .select({
      id: guests.id,
      name: guests.name,
      addressLine1: guests.addressLine1,
      addressLine2: guests.addressLine2,
      city: guests.city,
      region: guests.region,
      postalCode: guests.postalCode,
      country: guests.country,
      addressDeliverable: guests.addressDeliverable,
      rsvpStatus: guests.rsvpStatus,
    })
    .from(guests)
    .where(eq(guests.eventId, eventId));
  return splitGuestsByAddress(rows);
}

/**
 * Provider cost + delivery days. Lob is a rate card; Gelato a live quote, or
 * packs x GELATO_PACK_COST_CENTS (no shipping) without an address or when the
 * quote fails. null = no cost known (a quantity that is not whole packs).
 */
async function providerQuote(mode: DeliveryMode, quantity: number, testMode: boolean, to?: PrintAddressSnapshot): Promise<Quote | null> {
  try {
    if (mode === "mail_to_guests") return await lobProvider().getQuote({ testMode, mode, country: "US", quantity });
    if (to) return await gelatoProvider().getQuote({ testMode, mode, country: "US", quantity, to: { ...to, line2: to.line2 } });
  } catch {
    // fall through to the estimate
  }
  if (mode !== "ship_to_host") return null;
  try {
    return gelatoEstimate(quantity);
  } catch {
    return null;
  }
}

function quoteView(args: {
  event: Event;
  mode: DeliveryMode;
  quantity: number;
  sendDate: string;
  testMode: boolean;
  quote: Quote | null;
}) {
  const priced = priceOrder({ mode: args.mode, quantity: args.quantity, unitCents: unitPrice(args.mode), testMode: args.testMode });
  const cutoff = checkCutoff(new Date(args.event.startsAt), new Date(`${args.sendDate}T12:00:00Z`), args.mode, args.quote?.maxDays ?? null, {
    providerMinDays: args.quote?.minDays ?? null,
    cutoffDays: cutoffDays(args.mode, process.env[CUTOFF_ENV[args.mode]]),
  });
  return {
    priced,
    cutoff,
    view: {
      mode: args.mode,
      quantity: args.quantity,
      sendDate: args.sendDate,
      minCards: MIN_CARDS[args.mode],
      cardStep: CARD_STEP[args.mode],
      ...(priced.ok
        ? {
            unitCents: priced.unitCents,
            retailCents: priced.retailCents,
            totalCents: priced.chargeCents,
            taxIncluded: true,
          }
        : { problem: priced.reason }),
      testMode: args.testMode,
      delivery: {
        earliest: isoDay(cutoff.earliestArrival),
        latest: isoDay(cutoff.latestArrival),
        estimated: args.quote?.estimated ?? true,
      },
      cutoff: { result: cutoff.result, reason: cutoff.reason },
    },
  };
}

function orderView(o: PrintOrder, items: PrintOrderItem[]) {
  const status = o.status as PrintOrderStatus;
  const plan = cancelPlan(status);
  return {
    id: o.id,
    mode: o.deliveryMode,
    product: o.product,
    quantity: o.quantity,
    totalCents: o.chargeCents,
    retailCents: o.retailCents,
    state: hostOrderState(status, o.refundNeeded),
    status,
    sendDate: o.sendDate,
    trackingUrl: o.trackingUrl,
    refundNeeded: o.refundNeeded,
    testMode: o.testMode,
    cancellable: plan === "local" || plan === "provider",
    createdAt: o.createdAt,
    shipTo: o.shipTo ? { name: o.shipTo.name, city: o.shipTo.city, region: o.shipTo.region } : null,
    // Host-only: names and towns, not full addresses (they are on the guest list).
    items: items.map((i) => ({
      id: i.id,
      guestId: i.guestId,
      name: i.name,
      city: i.city,
      region: i.region,
      status: i.status,
      trackingUrl: i.trackingUrl,
    })),
  };
}

async function ordersFor(eventId: string, orderId?: string) {
  const rows = await db
    .select()
    .from(printOrders)
    .where(orderId ? and(eq(printOrders.eventId, eventId), eq(printOrders.id, orderId)) : eq(printOrders.eventId, eventId))
    .orderBy(desc(printOrders.createdAt))
    .limit(20);
  // Abandoned checkouts are noise on the host's list.
  const shown = orderId ? rows : rows.filter((r) => !(r.status === "cancelled" && !r.paidAt));
  const items = shown.length
    ? await db.select().from(printOrderItems).where(inArray(printOrderItems.orderId, shown.map((r) => r.id)))
    : [];
  return shown.map((o) => orderView(o, items.filter((i) => i.orderId === o.id)));
}

async function hostShipTo(userId: string): Promise<PrintAddressSnapshot | null> {
  const [a] = await db.select().from(hostAddresses).where(eq(hostAddresses.userId, userId)).limit(1);
  if (!a) return null;
  return { name: a.name, line1: a.line1, line2: a.line2, city: a.city, region: a.region, postalCode: a.postalCode, country: a.country };
}

export async function printRoutes(app: FastifyInstance) {
  app.register(async (host) => {
    host.addHook("onRequest", requireAuth);
    host.addHook("onRequest", async (req, reply) => {
      if (!req.userId) return;
      if (!(await printVisible(req.userId))) return reply.code(404).send({ error: "not_found" });
    });

    const params = z.object({ eventId: z.string().uuid() });

    // Everything the "Order printed cards" panel needs in one read.
    host.get("/events/:eventId/print", { schema: { params } }, async (req, reply) => {
      const { eventId } = req.params as { eventId: string };
      const event = await loadOwnedEvent(eventId, req.userId!, reply);
      if (!event) return;
      const { testMode } = await hostIdentity(req.userId!);
      const split = await readyGuests(eventId);
      const modes: Record<string, unknown> = {};
      for (const mode of DELIVERY_MODES) {
        const sel = await providerFor(req.userId!, mode);
        const gate = checkoutGate(sel, printStripeConfigured());
        modes[mode] = {
          available: gate === null,
          reason: gate?.reason ?? null,
          products: MODE_PRODUCTS[mode],
          unitCents: unitPrice(mode),
          minCards: MIN_CARDS[mode],
          cardStep: CARD_STEP[mode],
          cutoffDays: cutoffDays(mode, process.env[CUTOFF_ENV[mode]]),
        };
      }
      return {
        enabled: true,
        testMode,
        eventStartsAt: event.startsAt,
        today: isoDay(new Date()),
        modes,
        guests: {
          ready: split.ready.map((g) => ({ id: g.id, name: g.name, city: g.address.city, region: g.address.region, verified: g.verified })),
          missing: split.missing,
          undeliverable: split.undeliverable,
        },
        hostAddress: await hostShipTo(req.userId!),
        defaultBackMessage: defaultBackMessage({ title: event.title, whenLine: whenLine(event), rsvpUrl: `${env.WEB_ORIGIN}/e/${event.slug}` }),
        orders: await ordersFor(eventId),
      };
    });

    // Price, delivery window and cutoff for a mode, quantity and send date.
    host.get(
      "/events/:eventId/print/quote",
      {
        schema: {
          params,
          querystring: z.object({
            mode: modeSchema,
            sendDate: z.string().max(10),
            quantity: z.coerce.number().int().min(1).max(MAX_CARDS).optional(),
          }),
        },
      },
      async (req, reply) => {
        const { eventId } = req.params as { eventId: string };
        const q = req.query as { mode: DeliveryMode; sendDate: string; quantity?: number };
        const event = await loadOwnedEvent(eventId, req.userId!, reply);
        if (!event) return;
        const problem = sendDateProblem(q.sendDate, new Date());
        if (problem) return reply.code(400).send({ error: problem });
        const { testMode } = await hostIdentity(req.userId!);
        const quantity = q.mode === "mail_to_guests" ? (q.quantity ?? (await readyGuests(eventId)).ready.length) : (q.quantity ?? MIN_CARDS.ship_to_host);
        if (quantity < 1) return reply.code(400).send({ error: "no_addresses" });
        const to = q.mode === "ship_to_host" ? await hostShipTo(req.userId!) : undefined;
        const quote = await providerQuote(q.mode, quantity, testMode, to ?? undefined);
        return quoteView({ event, mode: q.mode, quantity, sendDate: q.sendDate, testMode, quote }).view;
      },
    );

    // Checks guests' US addresses with Lob on demand ($0.05 each on Lob's
    // Developer plan, so only unchecked ones, at most 100 per call).
    host.post("/events/:eventId/print/verify-addresses", { schema: { params } }, async (req, reply) => {
      const { eventId } = req.params as { eventId: string };
      const event = await loadOwnedEvent(eventId, req.userId!, reply);
      if (!event) return;
      const sel = await providerFor(req.userId!, "mail_to_guests");
      if (!sel.ok) return reply.code(sel.reason === "feature_off" ? 404 : 503).send({ error: "print_unavailable" });
      const { testMode } = await hostIdentity(req.userId!);
      const ready = (await readyGuests(eventId)).ready.filter((g) => !g.verified).slice(0, 100);
      let deliverable = 0;
      let undeliverable = 0;
      for (const g of ready) {
        try {
          const v = await lobProvider().verifyUsAddress({ name: g.name, ...g.address }, { testMode });
          await db
            .update(guests)
            .set({ addressVerifiedAt: new Date(), addressDeliverable: v.deliverable })
            .where(and(eq(guests.id, g.id), eq(guests.eventId, eventId)));
          if (v.deliverable) deliverable++;
          else undeliverable++;
        } catch (err) {
          req.log.warn({ err: String(err) }, "address verify failed");
          return reply.code(502).send({ error: "verify_failed", deliverable, undeliverable });
        }
      }
      return { checked: ready.length, deliverable, undeliverable };
    });

    // The browser renders the front at print size (renderPrintPng) and PUTs
    // it straight to R2, like every other upload.
    host.post(
      "/events/:eventId/print/artwork/presign-upload",
      { schema: { params, body: z.object({ contentType: z.literal("image/png") }) } },
      async (req, reply) => {
        const { eventId } = req.params as { eventId: string };
        if (!(await loadOwnedEvent(eventId, req.userId!, reply))) return;
        const key = printArtworkKey(eventId);
        return { key, uploadUrl: await presignUpload(key, "image/png") };
      },
    );

    host.post("/events/:eventId/print/checkout", { schema: { params, body: checkoutBody } }, async (req, reply) => {
      const { eventId } = req.params as { eventId: string };
      const body = req.body as z.infer<typeof checkoutBody>;
      const event = await loadOwnedEvent(eventId, req.userId!, reply);
      if (!event) return;

      const sel = await providerFor(req.userId!, body.mode);
      const gate = checkoutGate(sel, printStripeConfigured());
      if (gate || !sel.ok) return reply.code(gate?.code ?? 503).send({ error: gate?.error ?? "print_unavailable", reason: gate?.reason });
      if (!MODE_PRODUCTS[body.mode].includes(body.product)) return reply.code(400).send({ error: "bad_product" });
      const now = new Date();
      const dateProblem = sendDateProblem(body.sendDate, now);
      if (dateProblem) return reply.code(400).send({ error: dateProblem });
      if (!body.artworkKey.startsWith(`events/${eventId}/print/art/`) || !body.artworkKey.endsWith(".png")) {
        return reply.code(400).send({ error: "artwork_required" });
      }
      const head = await headObject(body.artworkKey);
      if (!head) return reply.code(400).send({ error: "artwork_required" });
      if (head.size > PRINT_ART_MAX_BYTES) return reply.code(400).send({ error: "artwork_too_large" });

      // One order per mode in flight: a second one would mail everyone twice.
      const [busy] = await db
        .select({ id: printOrders.id })
        .from(printOrders)
        .where(and(eq(printOrders.eventId, eventId), eq(printOrders.deliveryMode, body.mode), inArray(printOrders.status, [...ORDER_STATUSES_OPEN])))
        .limit(1);
      if (busy) return reply.code(409).send({ error: "print_order_in_progress" });

      const [me] = await db.select({ email: users.email }).from(users).where(eq(users.id, req.userId!)).limit(1);
      if (!me) return reply.code(401).send({ error: "not_authenticated" });
      const identity = await hostIdentity(req.userId!);

      // Who / where, snapshotted now: later edits never change a paid order.
      let recipients: { guestId: string; name: string; address: PrintAddressSnapshot }[] = [];
      let shipTo: PrintAddressSnapshot | null = null;
      let quantity: number;
      if (body.mode === "mail_to_guests") {
        const ready = (await readyGuests(eventId)).ready;
        const wanted = body.guestIds ? new Set(body.guestIds) : null;
        recipients = ready
          .filter((g) => !wanted || wanted.has(g.id))
          .map((g) => ({ guestId: g.id, name: g.name, address: { name: g.name, ...g.address } }));
        if (recipients.length === 0) return reply.code(400).send({ error: "no_addresses" });
        quantity = recipients.length;
      } else {
        if (body.shipTo) {
          const n = normalizeUsAddress({
            line1: body.shipTo.addressLine1,
            line2: body.shipTo.addressLine2,
            city: body.shipTo.city,
            region: body.shipTo.region,
            postalCode: body.shipTo.postalCode,
            country: body.shipTo.country,
          });
          if (!n.ok) return reply.code(400).send({ error: n.error });
          if (!n.address) return reply.code(400).send({ error: "address_incomplete" });
          shipTo = { name: body.shipTo.name, ...n.address };
          const values = { name: shipTo.name, line1: shipTo.line1, line2: shipTo.line2, city: shipTo.city, region: shipTo.region, postalCode: shipTo.postalCode, country: "US" };
          await db
            .insert(hostAddresses)
            .values({ userId: req.userId!, ...values })
            .onConflictDoUpdate({ target: hostAddresses.userId, set: { ...values, updatedAt: new Date() } });
        } else {
          shipTo = await hostShipTo(req.userId!);
        }
        if (!shipTo) return reply.code(400).send({ error: "ship_address_required" });
        if (!isUndeliverableEmail(me.email)) shipTo = { ...shipTo, email: me.email };
        quantity = body.quantity ?? MIN_CARDS.ship_to_host;
      }

      const quote = await providerQuote(body.mode, quantity, identity.testMode, shipTo ?? undefined);
      const { priced, cutoff, view } = quoteView({ event, mode: body.mode, quantity, sendDate: body.sendDate, testMode: identity.testMode, quote });
      if (!priced.ok) return reply.code(400).send({ error: priced.reason, min: priced.min, max: priced.max, step: priced.step });
      if (cutoff.result === "block") return reply.code(409).send({ error: "print_cutoff", reason: cutoff.reason, quote: view });

      // Artwork: the browser's PNG becomes print PDFs the provider fetches.
      const orderId = crypto.randomUUID();
      const frontKey = printPdfKey(eventId, orderId, "front");
      // Mail: front + postcard back, two files (Lob). Ship: ONE 2-page PDF
      // (front, card back) at Gelato's size, stored as the front file.
      const backKey = body.mode === "mail_to_guests" ? printPdfKey(eventId, orderId, "back") : null;
      const message =
        body.backMessage?.trim() ||
        defaultBackMessage({ title: event.title, whenLine: whenLine(event), rsvpUrl: `${env.WEB_ORIGIN}/e/${event.slug}` });
      try {
        const png = await getObjectBytes(body.artworkKey);
        if (body.mode === "ship_to_host") {
          const front = await buildCardPdf(new Uint8Array(png), body.product as PrintProduct);
          const back = await buildCardBackPdf5x7({ message });
          const twoSided = await buildTwoSidedPdf(front, back, { cropToMm: GELATO_5X7_FILE_MM });
          await putObject(frontKey, Buffer.from(twoSided), "application/pdf");
        } else {
          // Lob renders only landscape 6x9 pages: a portrait design is turned on the page.
          const front = await buildPostcardFrontPdf(new Uint8Array(png), body.product as PrintProduct);
          await putObject(frontKey, Buffer.from(front), "application/pdf");
        }
        if (backKey) {
          const back = await buildPostcardBackPdf({ message, product: body.product as PrintProduct });
          await putObject(backKey, Buffer.from(back), "application/pdf");
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === "print_png_wrong_size" || msg === "print_png_invalid") return reply.code(400).send({ error: msg });
        req.log.error({ err: msg }, "print pdf build failed");
        return reply.code(500).send({ error: "artwork_failed" });
      }

      await db.insert(printOrders).values({
        id: orderId,
        hostId: req.userId!,
        eventId,
        provider: sel.provider,
        deliveryMode: body.mode,
        product: body.product,
        quantity,
        unitCents: priced.unitCents,
        retailCents: priced.retailCents,
        chargeCents: priced.chargeCents,
        providerCostCents: quote?.costCents ?? null,
        status: "pending_payment",
        sendDate: body.sendDate,
        backMessage: body.backMessage?.trim() || null,
        shipTo,
        shipmentMethodUid: quote?.shipmentMethodUid ?? null,
        testMode: identity.testMode,
        frontKey,
        backKey,
      });
      if (recipients.length) {
        await db.insert(printOrderItems).values(
          recipients.map((r) => ({
            orderId,
            guestId: r.guestId,
            name: r.name,
            line1: r.address.line1,
            line2: r.address.line2,
            city: r.address.city,
            region: r.address.region,
            postalCode: r.address.postalCode,
            country: r.address.country,
          })),
        );
      }
      // The browser's PNG has done its job.
      await deleteObject(body.artworkKey).catch(() => undefined);

      const back = `${env.WEB_ORIGIN}/dashboard/events/${eventId}?tab=invitation`;
      try {
        const session = await createPrintCheckoutSession({
          orderId,
          eventId,
          hostEmail: isUndeliverableEmail(me.email) ? null : me.email,
          amountCents: priced.chargeCents,
          testMode: identity.testMode,
          productName:
            body.mode === "mail_to_guests"
              ? `RsvpVault printed postcards: ${quantity} mailed to your guests (tax included)`
              : `RsvpVault printed cards: ${quantity} shipped to you (tax included)`,
          successUrl: `${back}&print=paid#print`,
          cancelUrl: `${back}&print=cancelled#print`,
        });
        await db.update(printOrders).set({ stripeSessionId: session.id, updatedAt: new Date() }).where(eq(printOrders.id, orderId));
        return { checkoutUrl: session.url, orderId, quote: view };
      } catch (err) {
        req.log.error(err);
        await db.update(printOrders).set({ status: "cancelled", updatedAt: new Date() }).where(eq(printOrders.id, orderId));
        return reply.code(502).send({ error: "checkout_failed" });
      }
    });

    host.get("/events/:eventId/print/orders", { schema: { params } }, async (req, reply) => {
      const { eventId } = req.params as { eventId: string };
      if (!(await loadOwnedEvent(eventId, req.userId!, reply))) return;
      return { orders: await ordersFor(eventId) };
    });

    const orderParams = z.object({ eventId: z.string().uuid(), orderId: z.string().uuid() });

    host.get("/events/:eventId/print/orders/:orderId", { schema: { params: orderParams } }, async (req, reply) => {
      const { eventId, orderId } = req.params as { eventId: string; orderId: string };
      if (!(await loadOwnedEvent(eventId, req.userId!, reply))) return;
      const [order] = await ordersFor(eventId, orderId);
      if (!order) return reply.code(404).send({ error: "not_found" });
      return order;
    });

    // Cancel while it still can be: before submission here, or at the
    // provider while it allows (Lob before the send date, Gelato before
    // production). A paid order that is cancelled is flagged refund_needed:
    // ops refunds it in Stripe, as with video invites.
    host.post("/events/:eventId/print/orders/:orderId/cancel", { schema: { params: orderParams } }, async (req, reply) => {
      const { eventId, orderId } = req.params as { eventId: string; orderId: string };
      if (!(await loadOwnedEvent(eventId, req.userId!, reply))) return;
      const [order] = await db
        .select()
        .from(printOrders)
        .where(and(eq(printOrders.id, orderId), eq(printOrders.eventId, eventId)))
        .limit(1);
      if (!order) return reply.code(404).send({ error: "not_found" });
      const status = order.status as PrintOrderStatus;
      const plan = cancelPlan(status);
      if (plan === "busy") return reply.code(409).send({ error: "try_again" });
      if (plan === "no") return reply.code(409).send({ error: "not_cancellable" });

      if (plan === "local") {
        const done = await db
          .update(printOrders)
          .set({ status: "cancelled", refundNeeded: status === "paid", updatedAt: new Date() })
          .where(and(eq(printOrders.id, order.id), eq(printOrders.status, status)))
          .returning({ id: printOrders.id });
        if (!done.length) return reply.code(409).send({ error: "try_again" });
        await db.update(printOrderItems).set({ status: "cancelled", updatedAt: new Date() }).where(eq(printOrderItems.orderId, order.id));
        if (status === "pending_payment" && order.stripeSessionId) await expireCheckout(order.stripeSessionId).catch(() => undefined);
        return { cancelled: true, refund: status === "paid" };
      }

      // Submitted: ask the provider.
      const provider = providerByName(order.provider as "lob" | "gelato");
      if (order.provider === "gelato") {
        if (!order.providerOrderId) return reply.code(409).send({ error: "not_cancellable" });
        try {
          await provider.cancelOrder(order.providerOrderId, { testMode: order.testMode });
        } catch (err) {
          req.log.warn({ err: String(err) }, "gelato cancel refused");
          return reply.code(409).send({ error: "not_cancellable" });
        }
        await moveOrder(order, "cancelled", req.log, { refundNeeded: true });
        return { cancelled: true, refund: true };
      }

      const items = await db.select().from(printOrderItems).where(eq(printOrderItems.orderId, order.id));
      let cancelled = 0;
      let refused = 0;
      for (const item of items) {
        if (item.status === "pending") {
          await db.update(printOrderItems).set({ status: "cancelled", updatedAt: new Date() }).where(and(eq(printOrderItems.id, item.id), eq(printOrderItems.status, "pending")));
          cancelled++;
          continue;
        }
        if (item.status !== "submitted" || !item.providerPieceId) continue;
        try {
          await provider.cancelOrder(item.providerPieceId, { testMode: order.testMode });
          await db
            .update(printOrderItems)
            .set({ status: "cancelled", updatedAt: new Date() })
            .where(and(eq(printOrderItems.id, item.id), eq(printOrderItems.status, "submitted")));
          cancelled++;
        } catch (err) {
          refused++;
          if (!(err instanceof PrintProviderError) || err.transient) req.log.warn({ err: String(err) }, "lob cancel failed");
        }
      }
      if (cancelled === 0) return reply.code(409).send({ error: "not_cancellable" });
      await db.update(printOrders).set({ refundNeeded: true, updatedAt: new Date() }).where(eq(printOrders.id, order.id));
      await rollupOrder(order.id, req.log);
      return { cancelled: refused === 0, partial: refused > 0, cancelledCards: cancelled, refusedCards: refused, refund: true };
    });
  });

  // --- Provider webhooks -----------------------------------------------------
  // Lob: HMAC-signed over the exact raw bytes (5-minute clock skew).
  app.post("/webhooks/lob", { config: { rawBody: true } }, async (req, reply) => {
    const raw = (req as unknown as { rawBody?: string }).rawBody;
    if (!raw) return reply.code(400).send({ error: "missing_raw_body" });
    const parsed = lobProvider().parseWebhook({ rawBody: raw, headers: req.headers });
    if (!parsed.ok) {
      const code = parsed.reason === "not_configured" ? 503 : parsed.reason === "bad_body" ? 400 : 401;
      return reply.code(code).send({ error: parsed.reason });
    }
    const results = [];
    for (const ev of parsed.events) results.push(await applyLobEvent(ev, req.log));
    return { ok: true, results };
  });

  // Gelato: unsigned. The secret token in the URL must match, and even then
  // the body only names the order: its status is re-read from Gelato.
  app.post(
    "/webhooks/gelato/:token",
    { config: { rawBody: true }, schema: { params: z.object({ token: z.string().max(200) }) } },
    async (req, reply) => {
      const raw = (req as unknown as { rawBody?: string }).rawBody;
      if (!raw) return reply.code(400).send({ error: "missing_raw_body" });
      const { token } = req.params as { token: string };
      const parsed = gelatoProvider().parseWebhook({ rawBody: raw, headers: req.headers, urlToken: token });
      if (!parsed.ok) {
        // A wrong token looks like no such route.
        const code = parsed.reason === "bad_token" ? 404 : parsed.reason === "not_configured" ? 503 : 400;
        return reply.code(code).send({ error: parsed.reason === "bad_token" ? "not_found" : parsed.reason });
      }
      try {
        const results = [];
        for (const ev of parsed.events) results.push(await applyGelatoEvent(ev, req.log));
        return { ok: true, results };
      } catch (err) {
        // Our re-read failed: answer 5xx so Gelato retries the delivery.
        req.log.warn({ err: String(err) }, "gelato webhook re-read failed");
        return reply.code(502).send({ error: "refetch_failed" });
      }
    },
  );
}

/** Closes an unpaid Checkout session so a cancelled order cannot be paid. */
async function expireCheckout(sessionId: string): Promise<void> {
  await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
    signal: AbortSignal.timeout(10_000),
  });
}
