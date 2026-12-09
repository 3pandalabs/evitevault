import crypto from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { db } from "../db/index.js";
import {
  contacts,
  guests,
  hostAddresses,
  printOrderItems,
  printOrders,
  users,
  type Event,
  type BusinessCardSnapshot,
  type Greeting,
  type PrintAddressSnapshot,
  type PrintOrder,
  type PrintOrderItem,
} from "../db/schema.js";
import { env } from "../env.js";
import { loadOwnedEvent, loadOwnedGreeting } from "../lib/ownership.js";
import { contactOrderItems, splitContacts } from "../lib/print/contacts.js";
import { normalizeUsAddress } from "../lib/print/address.js";
import { gelatoProvider, lobProvider, printVisible, providerFor, providerByName } from "../lib/print/access.js";
import {
  cancelPlan,
  checkoutGate,
  defaultBackMessage,
  defaultGreetingBackMessage,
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
  checkArriveBy,
  checkCutoff,
  cutoffDays,
  CUTOFF_ENV,
  MIN_CARDS,
  MAX_CARDS,
  printPriceCents,
  PRINT_PRICE_ENV,
  holidaySeason,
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
  greetingPrintArtworkKey,
  greetingPrintPdfKey,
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
export const addressBody = z.object({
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

/** Holiday cards: a greeting printed for the host's contacts (or shipped to the host). */
const greetingCheckoutBody = checkoutBody.omit({ guestIds: true }).extend({
  /** Mail to contacts: a subset of the ready contacts (default: all of them). */
  contactIds: z.array(z.string().uuid()).max(MAX_CARDS).nullish(),
  /** Optional YYYY-MM-DD the cards must arrive by; blocks a window that can't make it. */
  arriveBy: z.string().max(10).nullish(),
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

/** An event's start (the cards must arrive before it), or a holiday card's optional "arrive by". */
type Deadline = { eventStart: Date } | { arriveBy: Date | null };

function quoteView(args: {
  deadline: Deadline;
  mode: DeliveryMode;
  quantity: number;
  sendDate: string;
  testMode: boolean;
  quote: Quote | null;
}) {
  const priced = priceOrder({ mode: args.mode, quantity: args.quantity, unitCents: unitPrice(args.mode), testMode: args.testMode });
  const send = new Date(`${args.sendDate}T12:00:00Z`);
  const cutoff =
    "eventStart" in args.deadline
      ? checkCutoff(new Date(args.deadline.eventStart), send, args.mode, args.quote?.maxDays ?? null, {
          providerMinDays: args.quote?.minDays ?? null,
          cutoffDays: cutoffDays(args.mode, process.env[CUTOFF_ENV[args.mode]]),
        })
      : checkArriveBy(send, args.mode, args.deadline.arriveBy, args.quote?.maxDays ?? null, args.quote?.minDays ?? null);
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

export function orderView(o: PrintOrder, items: PrintOrderItem[]) {
  const status = o.status as PrintOrderStatus;
  const plan = cancelPlan(status);
  return {
    id: o.id,
    source: o.source,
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
    // Host-only: names and towns, not full addresses (they are on the guest list / in contacts).
    items: items.map((i) => ({
      id: i.id,
      guestId: i.guestId,
      contactId: i.contactId,
      name: i.name,
      city: i.city,
      region: i.region,
      status: i.status,
      trackingUrl: i.trackingUrl,
    })),
  };
}

/** The newest orders of an event or a greeting (owner already checked), with their pieces. */
async function ordersFor(owner: { eventId: string } | { greetingId: string }, orderId?: string) {
  const base = "eventId" in owner ? eq(printOrders.eventId, owner.eventId) : eq(printOrders.greetingId, owner.greetingId);
  const rows = await db
    .select()
    .from(printOrders)
    .where(orderId ? and(base, eq(printOrders.id, orderId)) : base)
    .orderBy(desc(printOrders.createdAt))
    .limit(20);
  // Abandoned checkouts are noise on the host's list.
  const shown = orderId ? rows : rows.filter((r) => !(r.status === "cancelled" && !r.paidAt));
  const items = shown.length
    ? await db.select().from(printOrderItems).where(inArray(printOrderItems.orderId, shown.map((r) => r.id)))
    : [];
  return shown.map((o) => orderView(o, items.filter((i) => i.orderId === o.id)));
}

export async function hostShipTo(userId: string): Promise<PrintAddressSnapshot | null> {
  const [a] = await db.select().from(hostAddresses).where(eq(hostAddresses.userId, userId)).limit(1);
  if (!a) return null;
  return { name: a.name, line1: a.line1, line2: a.line2, city: a.city, region: a.region, postalCode: a.postalCode, country: a.country };
}

type Reply = FastifyReply;
type Log = FastifyRequest["log"];

/** The browser's PNG: under the owner's print/art prefix, present and not too big. Null = fine. */
async function artworkProblem(artworkKey: string, prefix: string): Promise<string | null> {
  if (!artworkKey.startsWith(`${prefix}/print/art/`) || !artworkKey.endsWith(".png")) return "artwork_required";
  const head = await headObject(artworkKey);
  if (!head) return "artwork_required";
  if (head.size > PRINT_ART_MAX_BYTES) return "artwork_too_large";
  return null;
}

/**
 * Ship to host: the address typed now (saved back as the host's address) or
 * the saved one, with the host's email for the carrier.
 */
export async function resolveShipTo(
  userId: string,
  typed: z.infer<typeof addressBody> | null | undefined,
  email: string,
): Promise<{ ok: true; shipTo: PrintAddressSnapshot } | { ok: false; error: string }> {
  let shipTo: PrintAddressSnapshot | null = null;
  if (typed) {
    const n = normalizeUsAddress({
      line1: typed.addressLine1,
      line2: typed.addressLine2,
      city: typed.city,
      region: typed.region,
      postalCode: typed.postalCode,
      country: typed.country,
    });
    if (!n.ok) return { ok: false, error: n.error };
    if (!n.address) return { ok: false, error: "address_incomplete" };
    shipTo = { name: typed.name, ...n.address };
    const values = { name: shipTo.name, line1: shipTo.line1, line2: shipTo.line2, city: shipTo.city, region: shipTo.region, postalCode: shipTo.postalCode, country: "US" };
    await db
      .insert(hostAddresses)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: hostAddresses.userId, set: { ...values, updatedAt: new Date() } });
  } else {
    shipTo = await hostShipTo(userId);
  }
  if (!shipTo) return { ok: false, error: "ship_address_required" };
  if (!isUndeliverableEmail(email)) shipTo = { ...shipTo, email };
  return { ok: true, shipTo };
}

/**
 * The browser's PNG becomes print PDFs the provider fetches. Mail: front +
 * postcard back, two files (Lob). Ship: ONE 2-page PDF (front, card back) at
 * Gelato's size, stored as the front file. Throws print_png_* for a bad PNG.
 */
async function buildPrintFiles(a: { mode: DeliveryMode; product: string; artworkKey: string; message: string; frontKey: string; backKey: string | null }) {
  const png = await getObjectBytes(a.artworkKey);
  if (a.mode === "ship_to_host") {
    const front = await buildCardPdf(new Uint8Array(png), a.product as PrintProduct);
    const back = await buildCardBackPdf5x7({ message: a.message });
    const twoSided = await buildTwoSidedPdf(front, back, { cropToMm: GELATO_5X7_FILE_MM });
    await putObject(a.frontKey, Buffer.from(twoSided), "application/pdf");
  } else {
    // Lob renders only landscape 6x9 pages: a portrait design is turned on the page.
    const front = await buildPostcardFrontPdf(new Uint8Array(png), a.product as PrintProduct);
    await putObject(a.frontKey, Buffer.from(front), "application/pdf");
  }
  if (a.backKey) {
    const back = await buildPostcardBackPdf({ message: a.message, product: a.product as PrintProduct });
    await putObject(a.backKey, Buffer.from(back), "application/pdf");
  }
}

export type NewOrder = {
  orderId: string;
  hostId: string;
  source: "event" | "greeting" | "business_card";
  eventId: string | null;
  greetingId: string | null;
  provider: string;
  mode: DeliveryMode;
  product: string;
  quantity: number;
  priced: Extract<ReturnType<typeof priceOrder>, { ok: true }>;
  quote: Quote | null;
  sendDate: string;
  backMessage: string | null;
  shipTo: PrintAddressSnapshot | null;
  testMode: boolean;
  frontKey: string;
  backKey: string | null;
  items: (typeof printOrderItems.$inferInsert)[];
  /** The browser's PNG, deleted once the PDFs exist (none for business cards). */
  artworkKey: string | null;
  /** Business cards: the card as printed. */
  businessCard?: BusinessCardSnapshot | null;
  hostEmail: string;
  productName: string;
  /** Where Stripe sends the host back (print=paid|cancelled is appended). */
  returnUrl: (result: "paid" | "cancelled") => string;
};

/**
 * Inserts the pending_payment order + its pieces and opens the Stripe
 * Checkout session (kind=print). Shared by event and holiday-card orders.
 */
export async function insertOrderAndCheckout(o: NewOrder, log: Log, reply: Reply) {
  await db.insert(printOrders).values({
    id: o.orderId,
    hostId: o.hostId,
    source: o.source,
    eventId: o.eventId,
    greetingId: o.greetingId,
    provider: o.provider,
    deliveryMode: o.mode,
    product: o.product,
    quantity: o.quantity,
    unitCents: o.priced.unitCents,
    retailCents: o.priced.retailCents,
    chargeCents: o.priced.chargeCents,
    providerCostCents: o.quote?.costCents ?? null,
    status: "pending_payment",
    sendDate: o.sendDate,
    backMessage: o.backMessage,
    shipTo: o.shipTo,
    shipmentMethodUid: o.quote?.shipmentMethodUid ?? null,
    businessCard: o.businessCard ?? null,
    testMode: o.testMode,
    frontKey: o.frontKey,
    backKey: o.backKey,
  });
  if (o.items.length) await db.insert(printOrderItems).values(o.items);
  // The browser's PNG has done its job.
  if (o.artworkKey) await deleteObject(o.artworkKey).catch(() => undefined);
  try {
    const session = await createPrintCheckoutSession({
      orderId: o.orderId,
      eventId: o.eventId,
      greetingId: o.greetingId,
      ...(o.source === "business_card" ? { source: o.source } : {}),
      hostEmail: isUndeliverableEmail(o.hostEmail) ? null : o.hostEmail,
      amountCents: o.priced.chargeCents,
      testMode: o.testMode,
      productName: o.productName,
      successUrl: o.returnUrl("paid"),
      cancelUrl: o.returnUrl("cancelled"),
    });
    await db.update(printOrders).set({ stripeSessionId: session.id, updatedAt: new Date() }).where(eq(printOrders.id, o.orderId));
    return { checkoutUrl: session.url, orderId: o.orderId };
  } catch (err) {
    log.error(err);
    await db.update(printOrders).set({ status: "cancelled", updatedAt: new Date() }).where(eq(printOrders.id, o.orderId));
    return reply.code(502).send({ error: "checkout_failed" });
  }
}

/**
 * Cancel while it still can be: before submission here, or at the provider
 * while it allows (Lob before the send date, Gelato before production). A
 * paid order that is cancelled is flagged refund_needed: ops refunds it in
 * Stripe, as with video invites.
 */
export async function cancelOrder(order: PrintOrder, log: Log, reply: Reply) {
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
      log.warn({ err: String(err) }, "gelato cancel refused");
      return reply.code(409).send({ error: "not_cancellable" });
    }
    await moveOrder(order, "cancelled", log, { refundNeeded: true });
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
      if (!(err instanceof PrintProviderError) || err.transient) log.warn({ err: String(err) }, "lob cancel failed");
    }
  }
  if (cancelled === 0) return reply.code(409).send({ error: "not_cancellable" });
  await db.update(printOrders).set({ refundNeeded: true, updatedAt: new Date() }).where(eq(printOrders.id, order.id));
  await rollupOrder(order.id, log);
  return { cancelled: refused === 0, partial: refused > 0, cancelledCards: cancelled, refusedCards: refused, refund: true };
}

/** What every "Order printed cards" form needs to know per mode. */
async function modesFor(userId: string) {
  const modes: Record<string, unknown> = {};
  for (const mode of DELIVERY_MODES) {
    const sel = await providerFor(userId, mode);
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
  return modes;
}

// --- Holiday cards: a greeting mailed to the host's contacts -------------------

async function hostContacts(hostId: string) {
  return db
    .select({
      id: contacts.id,
      name: contacts.name,
      addressLine1: contacts.addressLine1,
      addressLine2: contacts.addressLine2,
      city: contacts.city,
      region: contacts.region,
      postalCode: contacts.postalCode,
      country: contacts.country,
      addressDeliverable: contacts.addressDeliverable,
    })
    .from(contacts)
    .where(eq(contacts.hostId, hostId))
    .orderBy(asc(contacts.name));
}

function greetingBackMessage(g: Greeting): string {
  return defaultGreetingBackMessage({ title: g.title, message: g.message, from: g.hostDisplayName });
}

function arriveByDate(v: string | null | undefined): Date | null | "bad" {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "bad";
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || isoDay(d) !== v ? "bad" : d;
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
      const modes = await modesFor(req.userId!);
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
        orders: await ordersFor({ eventId }),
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
        return quoteView({ deadline: { eventStart: event.startsAt }, mode: q.mode, quantity, sendDate: q.sendDate, testMode, quote }).view;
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
      const dateProblem = sendDateProblem(body.sendDate, new Date());
      if (dateProblem) return reply.code(400).send({ error: dateProblem });
      const art = await artworkProblem(body.artworkKey, `events/${eventId}`);
      if (art) return reply.code(400).send({ error: art });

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
      const orderId = crypto.randomUUID();
      let items: (typeof printOrderItems.$inferInsert)[] = [];
      let shipTo: PrintAddressSnapshot | null = null;
      let quantity: number;
      if (body.mode === "mail_to_guests") {
        const ready = (await readyGuests(eventId)).ready;
        const wanted = body.guestIds ? new Set(body.guestIds) : null;
        items = ready
          .filter((g) => !wanted || wanted.has(g.id))
          .map((g) => ({ orderId, guestId: g.id, name: g.name, ...g.address }));
        if (items.length === 0) return reply.code(400).send({ error: "no_addresses" });
        quantity = items.length;
      } else {
        const r = await resolveShipTo(req.userId!, body.shipTo, me.email);
        if (!r.ok) return reply.code(400).send({ error: r.error });
        shipTo = r.shipTo;
        quantity = body.quantity ?? MIN_CARDS.ship_to_host;
      }

      const quote = await providerQuote(body.mode, quantity, identity.testMode, shipTo ?? undefined);
      const { priced, cutoff, view } = quoteView({ deadline: { eventStart: event.startsAt }, mode: body.mode, quantity, sendDate: body.sendDate, testMode: identity.testMode, quote });
      if (!priced.ok) return reply.code(400).send({ error: priced.reason, min: priced.min, max: priced.max, step: priced.step });
      if (cutoff.result === "block") return reply.code(409).send({ error: "print_cutoff", reason: cutoff.reason, quote: view });

      const frontKey = printPdfKey(eventId, orderId, "front");
      const backKey = body.mode === "mail_to_guests" ? printPdfKey(eventId, orderId, "back") : null;
      const message =
        body.backMessage?.trim() ||
        defaultBackMessage({ title: event.title, whenLine: whenLine(event), rsvpUrl: `${env.WEB_ORIGIN}/e/${event.slug}` });
      try {
        await buildPrintFiles({ mode: body.mode, product: body.product, artworkKey: body.artworkKey, message, frontKey, backKey });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === "print_png_wrong_size" || msg === "print_png_invalid") return reply.code(400).send({ error: msg });
        req.log.error({ err: msg }, "print pdf build failed");
        return reply.code(500).send({ error: "artwork_failed" });
      }

      const back = `${env.WEB_ORIGIN}/dashboard/events/${eventId}?tab=invitation`;
      const done = await insertOrderAndCheckout(
        {
          orderId,
          hostId: req.userId!,
          source: "event",
          eventId,
          greetingId: null,
          provider: sel.provider,
          mode: body.mode,
          product: body.product,
          quantity,
          priced,
          quote,
          sendDate: body.sendDate,
          backMessage: body.backMessage?.trim() || null,
          shipTo,
          testMode: identity.testMode,
          frontKey,
          backKey,
          items,
          artworkKey: body.artworkKey,
          hostEmail: me.email,
          productName:
            body.mode === "mail_to_guests"
              ? `RsvpVault printed postcards: ${quantity} mailed to your guests (tax included)`
              : `RsvpVault printed cards: ${quantity} shipped to you (tax included)`,
          returnUrl: (r) => `${back}&print=${r}#print`,
        },
        req.log,
        reply,
      );
      return "checkoutUrl" in (done as object) ? { ...(done as object), quote: view } : done;
    });

    host.get("/events/:eventId/print/orders", { schema: { params } }, async (req, reply) => {
      const { eventId } = req.params as { eventId: string };
      if (!(await loadOwnedEvent(eventId, req.userId!, reply))) return;
      return { orders: await ordersFor({ eventId }) };
    });

    const orderParams = z.object({ eventId: z.string().uuid(), orderId: z.string().uuid() });

    host.get("/events/:eventId/print/orders/:orderId", { schema: { params: orderParams } }, async (req, reply) => {
      const { eventId, orderId } = req.params as { eventId: string; orderId: string };
      if (!(await loadOwnedEvent(eventId, req.userId!, reply))) return;
      const [order] = await ordersFor({ eventId }, orderId);
      if (!order) return reply.code(404).send({ error: "not_found" });
      return order;
    });

    host.post("/events/:eventId/print/orders/:orderId/cancel", { schema: { params: orderParams } }, async (req, reply) => {
      const { eventId, orderId } = req.params as { eventId: string; orderId: string };
      if (!(await loadOwnedEvent(eventId, req.userId!, reply))) return;
      const [order] = await db
        .select()
        .from(printOrders)
        .where(and(eq(printOrders.id, orderId), eq(printOrders.eventId, eventId)))
        .limit(1);
      if (!order) return reply.code(404).send({ error: "not_found" });
      return cancelOrder(order, req.log, reply);
    });

    // --- Holiday cards: a greeting mailed to the host's contacts ---------------
    // Same modes, prices, providers, checkout, job and emails as an event
    // order; recipients come from the host's contacts (/me/contacts) and an
    // optional "arrive by" date replaces the event's cutoff.

    // The seasonal banner on the Greetings page (null outside the season).
    host.get("/print/season", async () => ({ today: isoDay(new Date()), season: holidaySeason(new Date()) }));

    const gParams = z.object({ greetingId: z.string().uuid() });

    host.get("/greetings/:greetingId/print", { schema: { params: gParams } }, async (req, reply) => {
      const { greetingId } = req.params as { greetingId: string };
      const greeting = await loadOwnedGreeting(greetingId, req.userId!, reply);
      if (!greeting) return;
      const { testMode } = await hostIdentity(req.userId!);
      const split = splitContacts(await hostContacts(req.userId!));
      return {
        enabled: true,
        testMode,
        today: isoDay(new Date()),
        season: holidaySeason(new Date()),
        modes: await modesFor(req.userId!),
        contacts: {
          ready: split.ready.map((c) => ({ id: c.id, name: c.name, city: c.address.city, region: c.address.region, verified: c.verified })),
          missing: split.missing,
          undeliverable: split.undeliverable,
        },
        hostAddress: await hostShipTo(req.userId!),
        defaultBackMessage: greetingBackMessage(greeting),
        orders: await ordersFor({ greetingId }),
      };
    });

    host.get(
      "/greetings/:greetingId/print/quote",
      {
        schema: {
          params: gParams,
          querystring: z.object({
            mode: modeSchema,
            sendDate: z.string().max(10),
            quantity: z.coerce.number().int().min(1).max(MAX_CARDS).optional(),
            arriveBy: z.string().max(10).optional(),
          }),
        },
      },
      async (req, reply) => {
        const { greetingId } = req.params as { greetingId: string };
        const q = req.query as { mode: DeliveryMode; sendDate: string; quantity?: number; arriveBy?: string };
        if (!(await loadOwnedGreeting(greetingId, req.userId!, reply))) return;
        const problem = sendDateProblem(q.sendDate, new Date());
        if (problem) return reply.code(400).send({ error: problem });
        const arriveBy = arriveByDate(q.arriveBy);
        if (arriveBy === "bad") return reply.code(400).send({ error: "bad_arrive_by" });
        const { testMode } = await hostIdentity(req.userId!);
        const quantity =
          q.mode === "mail_to_guests"
            ? (q.quantity ?? splitContacts(await hostContacts(req.userId!)).ready.length)
            : (q.quantity ?? MIN_CARDS.ship_to_host);
        if (quantity < 1) return reply.code(400).send({ error: "no_addresses" });
        const to = q.mode === "ship_to_host" ? await hostShipTo(req.userId!) : undefined;
        const quote = await providerQuote(q.mode, quantity, testMode, to ?? undefined);
        return quoteView({ deadline: { arriveBy }, mode: q.mode, quantity, sendDate: q.sendDate, testMode, quote }).view;
      },
    );

    host.post(
      "/greetings/:greetingId/print/artwork/presign-upload",
      { schema: { params: gParams, body: z.object({ contentType: z.literal("image/png") }) } },
      async (req, reply) => {
        const { greetingId } = req.params as { greetingId: string };
        if (!(await loadOwnedGreeting(greetingId, req.userId!, reply))) return;
        const key = greetingPrintArtworkKey(greetingId);
        return { key, uploadUrl: await presignUpload(key, "image/png") };
      },
    );

    host.post("/greetings/:greetingId/print/checkout", { schema: { params: gParams, body: greetingCheckoutBody } }, async (req, reply) => {
      const { greetingId } = req.params as { greetingId: string };
      const body = req.body as z.infer<typeof greetingCheckoutBody>;
      const greeting = await loadOwnedGreeting(greetingId, req.userId!, reply);
      if (!greeting) return;

      const sel = await providerFor(req.userId!, body.mode);
      const gate = checkoutGate(sel, printStripeConfigured());
      if (gate || !sel.ok) return reply.code(gate?.code ?? 503).send({ error: gate?.error ?? "print_unavailable", reason: gate?.reason });
      if (!MODE_PRODUCTS[body.mode].includes(body.product)) return reply.code(400).send({ error: "bad_product" });
      const dateProblem = sendDateProblem(body.sendDate, new Date());
      if (dateProblem) return reply.code(400).send({ error: dateProblem });
      const arriveBy = arriveByDate(body.arriveBy);
      if (arriveBy === "bad") return reply.code(400).send({ error: "bad_arrive_by" });
      const art = await artworkProblem(body.artworkKey, `greetings/${greetingId}`);
      if (art) return reply.code(400).send({ error: art });

      const [me] = await db.select({ email: users.email }).from(users).where(eq(users.id, req.userId!)).limit(1);
      if (!me) return reply.code(401).send({ error: "not_authenticated" });
      const identity = await hostIdentity(req.userId!);

      const orderId = crypto.randomUUID();
      let items: (typeof printOrderItems.$inferInsert)[] = [];
      let shipTo: PrintAddressSnapshot | null = null;
      let quantity: number;
      if (body.mode === "mail_to_guests") {
        const ready = splitContacts(await hostContacts(req.userId!), body.contactIds ?? null).ready;
        if (ready.length === 0) return reply.code(400).send({ error: "no_addresses" });
        // The same card to the same person twice while the first is still on its way: refuse.
        const [dup] = await db
          .select({ id: printOrderItems.id })
          .from(printOrderItems)
          .innerJoin(printOrders, eq(printOrders.id, printOrderItems.orderId))
          .where(
            and(
              eq(printOrders.greetingId, greetingId),
              inArray(printOrders.status, [...ORDER_STATUSES_OPEN]),
              inArray(printOrderItems.contactId, ready.map((c) => c.id)),
            ),
          )
          .limit(1);
        if (dup) return reply.code(409).send({ error: "print_order_in_progress" });
        items = contactOrderItems(orderId, ready);
        quantity = items.length;
      } else {
        const r = await resolveShipTo(req.userId!, body.shipTo, me.email);
        if (!r.ok) return reply.code(400).send({ error: r.error });
        shipTo = r.shipTo;
        quantity = body.quantity ?? MIN_CARDS.ship_to_host;
      }

      const quote = await providerQuote(body.mode, quantity, identity.testMode, shipTo ?? undefined);
      const { priced, cutoff, view } = quoteView({ deadline: { arriveBy }, mode: body.mode, quantity, sendDate: body.sendDate, testMode: identity.testMode, quote });
      if (!priced.ok) return reply.code(400).send({ error: priced.reason, min: priced.min, max: priced.max, step: priced.step });
      if (cutoff.result === "block") return reply.code(409).send({ error: "print_cutoff", reason: cutoff.reason, quote: view });

      const frontKey = greetingPrintPdfKey(greetingId, orderId, "front");
      const backKey = body.mode === "mail_to_guests" ? greetingPrintPdfKey(greetingId, orderId, "back") : null;
      const message = body.backMessage?.trim() || greetingBackMessage(greeting);
      try {
        await buildPrintFiles({ mode: body.mode, product: body.product, artworkKey: body.artworkKey, message, frontKey, backKey });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === "print_png_wrong_size" || msg === "print_png_invalid") return reply.code(400).send({ error: msg });
        req.log.error({ err: msg }, "print pdf build failed");
        return reply.code(500).send({ error: "artwork_failed" });
      }

      const back = `${env.WEB_ORIGIN}/dashboard/greetings/${greetingId}/print`;
      const done = await insertOrderAndCheckout(
        {
          orderId,
          hostId: req.userId!,
          source: "greeting",
          eventId: null,
          greetingId,
          provider: sel.provider,
          mode: body.mode,
          product: body.product,
          quantity,
          priced,
          quote,
          sendDate: body.sendDate,
          backMessage: body.backMessage?.trim() || null,
          shipTo,
          testMode: identity.testMode,
          frontKey,
          backKey,
          items,
          artworkKey: body.artworkKey,
          hostEmail: me.email,
          productName:
            body.mode === "mail_to_guests"
              ? `RsvpVault holiday cards: ${quantity} postcards mailed to your contacts (tax included)`
              : `RsvpVault holiday cards: ${quantity} cards shipped to you (tax included)`,
          returnUrl: (r) => `${back}?print=${r}&order=${orderId}`,
        },
        req.log,
        reply,
      );
      return "checkoutUrl" in (done as object) ? { ...(done as object), quote: view } : done;
    });

    const gOrderParams = z.object({ greetingId: z.string().uuid(), orderId: z.string().uuid() });

    host.get("/greetings/:greetingId/print/orders/:orderId", { schema: { params: gOrderParams } }, async (req, reply) => {
      const { greetingId, orderId } = req.params as { greetingId: string; orderId: string };
      if (!(await loadOwnedGreeting(greetingId, req.userId!, reply))) return;
      const [order] = await ordersFor({ greetingId }, orderId);
      if (!order) return reply.code(404).send({ error: "not_found" });
      return order;
    });

    host.post("/greetings/:greetingId/print/orders/:orderId/cancel", { schema: { params: gOrderParams } }, async (req, reply) => {
      const { greetingId, orderId } = req.params as { greetingId: string; orderId: string };
      if (!(await loadOwnedGreeting(greetingId, req.userId!, reply))) return;
      const [order] = await db
        .select()
        .from(printOrders)
        .where(and(eq(printOrders.id, orderId), eq(printOrders.greetingId, greetingId), eq(printOrders.hostId, req.userId!)))
        .limit(1);
      if (!order) return reply.code(404).send({ error: "not_found" });
      return cancelOrder(order, req.log, reply);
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
