import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { db } from "../db/index.js";
import { printOrders, users, type BusinessCardSnapshot, type PrintAddressSnapshot } from "../db/schema.js";
import { env } from "../env.js";
import { normalizeUsAddress } from "../lib/print/address.js";
import { gelatoProvider } from "../lib/print/access.js";
import {
  BUSINESS_CARD_DEFAULTS,
  BUSINESS_CARD_LIMITS,
  BUSINESS_CARD_MARKUP_ENV,
  BUSINESS_CARD_PRODUCT,
  BUSINESS_CARD_QUANTITIES,
  BUSINESS_CARD_SOURCE,
  BUSINESS_CARD_TEMPLATES,
  businessCardMarkupBps,
  businessCardsConfigured,
  businessCardsVisibleTo,
  BUSINESS_CARD_MIN_DPI,
  BUSINESS_CARD_UPLOAD_MAX_BYTES,
  normalizeBusinessCard,
  priceBusinessCards,
  uploadedCardSnapshot,
  uploadWarnings,
} from "../lib/print/businessCard.js";
import { isoDay } from "../lib/print/orderPolicy.js";
import {
  buildBusinessCardPdf,
  buildUploadedBusinessCardPdf,
  inspectBusinessCardUpload,
  uploadKind,
  type UploadInspection,
} from "../lib/print/pdf.js";
import { addDeliveryDays, retailFromCost } from "../lib/print/policy.js";
import type { Quote } from "../lib/print/providers/types.js";
import { printStripeConfigured } from "../lib/print/stripe.js";
import { adminStanding, hostIdentity } from "../lib/testMode/index.js";
import {
  BUSINESS_CARD_LOGO_MAX_BYTES,
  businessCardLogoKey,
  businessCardPdfKey,
  businessCardUploadKey,
  isOwnBusinessCardUploadKey,
  presignUploadSized,
  getObjectBytes,
  headObject,
  isOwnBusinessCardLogoKey,
  presignUpload,
  putObject,
} from "../plugins/r2.js";
import { addressBody, cancelOrder, hostShipTo, insertOrderAndCheckout, orderView, resolveShipTo } from "./print.js";

// Business cards (admin only, PRINTING.md "Business cards"): 3PandaLabs'
// own printed business cards, through the printed-cards pipeline. Real
// admins (and an admin's test host, in test mode) only, WHATEVER PRINT_US
// says: everyone else gets 404, as if there were no such route. Gelato
// prints them (GELATO_PRODUCT_UID_BUSINESS_CARD) and ships one box to one
// address. Price = Gelato's live quote (cards + chosen shipping) + markup
// (PRINT_BUSINESS_CARD_MARKUP_BPS). The order is a print_orders row
// (source 'business_card'), so Stripe checkout, the signed webhook, the
// order job, Gelato webhooks, tracking, emails and cancel are the shared code.

const cardBody = z.object({
  name: z.string().max(BUSINESS_CARD_LIMITS.name * 2),
  title: z.string().max(BUSINESS_CARD_LIMITS.title * 2).nullish(),
  company: z.string().max(BUSINESS_CARD_LIMITS.company * 2),
  email: z.string().max(BUSINESS_CARD_LIMITS.email * 2).nullish(),
  phone: z.string().max(BUSINESS_CARD_LIMITS.phone * 2).nullish(),
  website: z.string().max(BUSINESS_CARD_LIMITS.website * 2).nullish(),
  addressLine: z.string().max(BUSINESS_CARD_LIMITS.addressLine * 2).nullish(),
  template: z.enum(BUSINESS_CARD_TEMPLATES),
});

const quoteBody = z.object({
  quantity: z.number().int().min(1).max(10_000),
  shipTo: addressBody,
  shipmentMethodUid: z.string().max(100).nullish(),
});

const checkoutBody = quoteBody.extend({
  /** "template" (default): the card fields; "upload": the admin's own files. */
  design: z.enum(["template", "upload"]).nullish(),
  card: cardBody.nullish(),
  logoKey: z.string().max(300).nullish(),
  upload: z
    .object({
      /** A PNG/JPEG front, or a PDF of 1-2 pages (page 2 = the back). */
      frontKey: z.string().max(300),
      /** Optional PNG/JPEG or 1-page PDF back (not with a 2-page front PDF). */
      backKey: z.string().max(300).nullish(),
    })
    .nullish(),
});

type UploadKindName = "png" | "jpg" | "pdf";

/**
 * An uploaded file: under the caller's own upload prefix, present, at most
 * 10 MB, and its BYTES (not its name or the browser's type) a PNG, JPEG or
 * PDF matching its extension and one of `allowed`.
 */
async function loadUpload(
  userId: string,
  key: string,
  allowed: readonly UploadKindName[],
): Promise<{ ok: true; bytes: Uint8Array; kind: UploadKindName } | { ok: false; error: "upload_invalid" | "upload_too_large" | "upload_wrong_type" }> {
  if (!isOwnBusinessCardUploadKey(userId, key)) return { ok: false, error: "upload_invalid" };
  const head = await headObject(key);
  if (!head) return { ok: false, error: "upload_invalid" };
  if (head.size > BUSINESS_CARD_UPLOAD_MAX_BYTES) return { ok: false, error: "upload_too_large" };
  const bytes = new Uint8Array(await getObjectBytes(key));
  const kind = uploadKind(bytes);
  if (!kind || !key.endsWith(`.${kind}`)) return { ok: false, error: "upload_wrong_type" };
  if (!allowed.includes(kind)) return { ok: false, error: "upload_wrong_type" };
  return { ok: true, bytes, kind };
}

function markup(): number {
  return businessCardMarkupBps(process.env[BUSINESS_CARD_MARKUP_ENV]);
}

/** Can an order be placed right now (null = yes)? */
function unavailableReason(): "payments_off" | "not_configured" | null {
  if (!businessCardsConfigured(process.env)) return "not_configured";
  if (!printStripeConfigured()) return "payments_off";
  return null;
}

/** A typed address as a snapshot, without saving it (quotes only). */
function addressSnapshot(a: z.infer<typeof addressBody>): { ok: true; to: PrintAddressSnapshot } | { ok: false; error: string } {
  const n = normalizeUsAddress({ line1: a.addressLine1, line2: a.addressLine2, city: a.city, region: a.region, postalCode: a.postalCode, country: a.country });
  if (!n.ok) return { ok: false, error: n.error };
  if (!n.address) return { ok: false, error: "address_incomplete" };
  return { ok: true, to: { name: a.name, ...n.address } };
}

/** Gelato's live quote for business cards (never an estimate: no quote = no order). */
async function liveQuote(quantity: number, to: PrintAddressSnapshot, testMode: boolean, shipmentMethodUid?: string | null): Promise<Quote> {
  return gelatoProvider().getQuote({
    testMode,
    mode: "ship_to_host",
    country: "US",
    quantity,
    item: "business_card",
    to: { ...to, line2: to.line2 },
    ...(shipmentMethodUid ? { shipmentMethodUid } : {}),
  });
}

/** What the page shows: the total, the window, and every shipping choice priced the same way. */
function quoteView(quantity: number, quote: Quote, testMode: boolean, now: Date) {
  const bps = markup();
  const priced = priceBusinessCards({ quantity, providerCostCents: quote.costCents, markupBps: bps, testMode });
  const product = quote.productCostCents ?? 0;
  return {
    priced,
    view: {
      quantity,
      testMode,
      ...(priced.ok
        ? { unitCents: priced.unitCents, retailCents: priced.retailCents, totalCents: priced.chargeCents, taxIncluded: true }
        : { problem: priced.reason }),
      // Admin-only page: our cost and markup are shown openly.
      providerCostCents: quote.costCents,
      productCostCents: quote.productCostCents ?? null,
      shippingCostCents: quote.shippingCostCents ?? null,
      markupBps: bps,
      shipmentMethodUid: quote.shipmentMethodUid ?? null,
      shippingOptions: (quote.shippingOptions ?? []).map((o) => ({
        ...o,
        retailCents: retailFromCost(product + o.priceCents, bps),
      })),
      delivery: {
        earliest: isoDay(addDeliveryDays(now, quote.minDays, "ship_to_host")),
        latest: isoDay(addDeliveryDays(now, quote.maxDays, "ship_to_host")),
        estimated: quote.estimated,
      },
    },
  };
}

async function businessCardOrders(hostId: string, orderId?: string) {
  const base = and(eq(printOrders.hostId, hostId), eq(printOrders.source, BUSINESS_CARD_SOURCE));
  const rows = await db
    .select()
    .from(printOrders)
    .where(orderId ? and(base, eq(printOrders.id, orderId)) : base)
    .orderBy(desc(printOrders.createdAt))
    .limit(20);
  const shown = orderId ? rows : rows.filter((r) => !(r.status === "cancelled" && !r.paidAt));
  return shown.map((o) => ({
    ...orderView(o, []),
    card: o.businessCard
      ? { name: o.businessCard.name, company: o.businessCard.company, template: o.businessCard.template, design: o.businessCard.design ?? "template" }
      : null,
  }));
}

export async function businessCardRoutes(app: FastifyInstance) {
  app.register(async (r) => {
    r.addHook("onRequest", requireAuth);
    r.addHook("onRequest", async (req, reply) => {
      if (!req.userId) return;
      if (!businessCardsVisibleTo(await adminStanding(req.userId))) return reply.code(404).send({ error: "not_found" });
    });

    // Everything the page needs in one read.
    r.get("/print/business-cards", async (req) => {
      const { testMode } = await hostIdentity(req.userId!);
      const reason = unavailableReason();
      return {
        enabled: true,
        available: reason === null,
        reason,
        testMode,
        today: isoDay(new Date()),
        defaults: BUSINESS_CARD_DEFAULTS,
        templates: BUSINESS_CARD_TEMPLATES,
        quantities: BUSINESS_CARD_QUANTITIES,
        limits: BUSINESS_CARD_LIMITS,
        markupBps: markup(),
        upload: { maxBytes: BUSINESS_CARD_UPLOAD_MAX_BYTES, minDpi: BUSINESS_CARD_MIN_DPI },
        hostAddress: await hostShipTo(req.userId!),
        orders: await businessCardOrders(req.userId!),
      };
    });

    // The logo goes straight from the browser to R2, like every other upload.
    r.post(
      "/print/business-cards/logo/presign-upload",
      { schema: { body: z.object({ contentType: z.enum(["image/png", "image/jpeg"]) }) } },
      async (req) => {
        const { contentType } = req.body as { contentType: "image/png" | "image/jpeg" };
        const key = businessCardLogoKey(req.userId!, contentType === "image/png" ? "png" : "jpg");
        return { key, uploadUrl: await presignUpload(key, contentType) };
      },
    );

    // "Upload my own": a front/back image or a 1-2 page PDF, straight to R2.
    // The exact byte length is signed into the PUT (10 MB cap); the type is
    // re-checked from the bytes on inspect and at checkout.
    r.post(
      "/print/business-cards/upload/presign-upload",
      {
        schema: {
          body: z.object({
            contentType: z.enum(["image/png", "image/jpeg", "application/pdf"]),
            size: z.number().int().min(1),
          }),
        },
      },
      async (req, reply) => {
        const { contentType, size } = req.body as { contentType: "image/png" | "image/jpeg" | "application/pdf"; size: number };
        if (size > BUSINESS_CARD_UPLOAD_MAX_BYTES) return reply.code(400).send({ error: "upload_too_large" });
        const ext = contentType === "image/png" ? "png" : contentType === "image/jpeg" ? "jpg" : "pdf";
        const key = businessCardUploadKey(req.userId!, ext);
        return { key, uploadUrl: await presignUploadSized(key, contentType, size) };
      },
    );

    // What an upload is, and the warnings for each side (shape, resolution,
    // bleed). Warnings never block an order.
    r.post(
      "/print/business-cards/upload/inspect",
      { schema: { body: z.object({ key: z.string().max(300), side: z.enum(["front", "back"]) }) } },
      async (req, reply) => {
        const { key, side } = req.body as { key: string; side: "front" | "back" };
        const file = await loadUpload(req.userId!, key, ["png", "jpg", "pdf"]);
        if (!file.ok) return reply.code(400).send({ error: file.error });
        let info: UploadInspection;
        try {
          info = await inspectBusinessCardUpload(file.bytes);
        } catch {
          return reply.code(400).send({ error: "upload_invalid" });
        }
        if (info.kind === "pdf") {
          // The front may be 1-2 pages (page 2 = the back); a back PDF is 1 page.
          if (info.pages.length < 1 || info.pages.length > (side === "front" ? 2 : 1)) return reply.code(400).send({ error: "pdf_pages" });
          return {
            kind: "pdf",
            pages: info.pages.length,
            sides: info.pages.map((p) => ({ ...p, warnings: uploadWarnings({ kind: "pdf", ...p }) })),
          };
        }
        return {
          kind: info.kind,
          pages: 1,
          sides: [{ widthPx: info.widthPx, heightPx: info.heightPx, warnings: uploadWarnings({ kind: "image", widthPx: info.widthPx, heightPx: info.heightPx }) }],
        };
      },
    );

    // Price for a quantity, address and shipping method (POST: the address is in the body).
    r.post("/print/business-cards/quote", { schema: { body: quoteBody } }, async (req, reply) => {
      const body = req.body as z.infer<typeof quoteBody>;
      const reason = unavailableReason();
      if (reason === "not_configured") return reply.code(503).send({ error: "print_unavailable", reason });
      if (!(BUSINESS_CARD_QUANTITIES as readonly number[]).includes(body.quantity)) return reply.code(400).send({ error: "bad_quantity" });
      const a = addressSnapshot(body.shipTo);
      if (!a.ok) return reply.code(400).send({ error: a.error });
      const { testMode } = await hostIdentity(req.userId!);
      let quote: Quote;
      try {
        quote = await liveQuote(body.quantity, a.to, testMode, body.shipmentMethodUid);
      } catch (err) {
        req.log.warn({ err: String(err) }, "business card quote failed");
        return reply.code(502).send({ error: "quote_failed" });
      }
      return quoteView(body.quantity, quote, testMode, new Date()).view;
    });

    r.post("/print/business-cards/checkout", { schema: { body: checkoutBody } }, async (req, reply) => {
      const body = req.body as z.infer<typeof checkoutBody>;
      const reason = unavailableReason();
      if (reason) return reply.code(503).send({ error: "print_unavailable", reason });
      if (!(BUSINESS_CARD_QUANTITIES as readonly number[]).includes(body.quantity)) return reply.code(400).send({ error: "bad_quantity" });
      // The print file and the snapshot, from the template fields or the uploads.
      let buildPdf: () => Promise<Uint8Array>;
      let snapshot: BusinessCardSnapshot;
      let label: string;
      if (body.design === "upload") {
        if (!body.upload) return reply.code(400).send({ error: "upload_required" });
        const front = await loadUpload(req.userId!, body.upload.frontKey, ["png", "jpg", "pdf"]);
        if (!front.ok) return reply.code(400).send({ error: front.error });
        let back: Uint8Array | null = null;
        if (body.upload.backKey) {
          // A 2-page front PDF carries its own back; the builder refuses a
          // second one (business_card_back_with_pdf). A 1-page PDF takes one.
          const b = await loadUpload(req.userId!, body.upload.backKey, ["png", "jpg", "pdf"]);
          if (!b.ok) return reply.code(400).send({ error: b.error });
          back = b.bytes;
        }
        buildPdf = () => buildUploadedBusinessCardPdf({ front: front.bytes, back });
        snapshot = uploadedCardSnapshot(body.upload.frontKey, body.upload.backKey ?? null);
        label = "Uploaded";
      } else {
        if (!body.card) return reply.code(400).send({ error: "name_required" });
        const card = normalizeBusinessCard(body.card);
        if (!card.ok) return reply.code(400).send({ error: card.error });
        let logo: Buffer | null = null;
        if (body.logoKey) {
          if (!isOwnBusinessCardLogoKey(req.userId!, body.logoKey)) return reply.code(400).send({ error: "logo_invalid" });
          const head = await headObject(body.logoKey);
          if (!head) return reply.code(400).send({ error: "logo_invalid" });
          if (head.size > BUSINESS_CARD_LOGO_MAX_BYTES) return reply.code(400).send({ error: "logo_too_large" });
          logo = await getObjectBytes(body.logoKey);
        }
        buildPdf = () => buildBusinessCardPdf(card.card, logo ? new Uint8Array(logo) : null);
        snapshot = { ...card.card, logoKey: body.logoKey ?? null, design: "template" };
        label = card.card.company;
      }

      const [me] = await db.select({ email: users.email }).from(users).where(eq(users.id, req.userId!)).limit(1);
      if (!me) return reply.code(401).send({ error: "not_authenticated" });
      const identity = await hostIdentity(req.userId!);
      const ship = await resolveShipTo(req.userId!, body.shipTo, me.email);
      if (!ship.ok) return reply.code(400).send({ error: ship.error });

      // The price is quoted again here: never what the browser was shown.
      const now = new Date();
      let quote: Quote;
      try {
        quote = await liveQuote(body.quantity, ship.shipTo, identity.testMode, body.shipmentMethodUid);
      } catch (err) {
        req.log.warn({ err: String(err) }, "business card quote failed");
        return reply.code(502).send({ error: "quote_failed" });
      }
      const { priced, view } = quoteView(body.quantity, quote, identity.testMode, now);
      if (!priced.ok) return reply.code(400).send({ error: priced.reason });

      const orderId = crypto.randomUUID();
      const frontKey = businessCardPdfKey(req.userId!, orderId);
      try {
        const pdf = await buildPdf();
        await putObject(frontKey, Buffer.from(pdf), "application/pdf");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === "business_card_logo_invalid") return reply.code(400).send({ error: "logo_invalid" });
        if (msg === "business_card_upload_invalid") return reply.code(400).send({ error: "upload_invalid" });
        if (msg === "business_card_pdf_pages") return reply.code(400).send({ error: "pdf_pages" });
        if (msg === "business_card_back_with_pdf") return reply.code(400).send({ error: "back_with_pdf" });
        req.log.error({ err: msg }, "business card pdf build failed");
        return reply.code(500).send({ error: "artwork_failed" });
      }

      const back = `${env.WEB_ORIGIN}/dashboard/print/business-cards`;
      const done = await insertOrderAndCheckout(
        {
          orderId,
          hostId: req.userId!,
          source: BUSINESS_CARD_SOURCE,
          eventId: null,
          greetingId: null,
          provider: "gelato",
          mode: "ship_to_host",
          product: BUSINESS_CARD_PRODUCT,
          quantity: body.quantity,
          priced,
          quote,
          // Gelato has no scheduling: the job sends it on its next run.
          sendDate: isoDay(now),
          backMessage: null,
          shipTo: ship.shipTo,
          testMode: identity.testMode,
          frontKey,
          backKey: null,
          items: [],
          artworkKey: null,
          businessCard: snapshot,
          hostEmail: me.email,
          productName: `${label} business cards: ${body.quantity}, shipped to ${ship.shipTo.name} (tax included)`,
          returnUrl: (result) => `${back}?print=${result}&order=${orderId}`,
        },
        req.log,
        reply,
      );
      return "checkoutUrl" in (done as object) ? { ...(done as object), quote: view } : done;
    });

    const orderParams = z.object({ orderId: z.string().uuid() });

    r.get("/print/business-cards/orders/:orderId", { schema: { params: orderParams } }, async (req, reply) => {
      const { orderId } = req.params as { orderId: string };
      const [order] = await businessCardOrders(req.userId!, orderId);
      if (!order) return reply.code(404).send({ error: "not_found" });
      return order;
    });

    r.post("/print/business-cards/orders/:orderId/cancel", { schema: { params: orderParams } }, async (req, reply) => {
      const { orderId } = req.params as { orderId: string };
      const [order] = await db
        .select()
        .from(printOrders)
        .where(and(eq(printOrders.id, orderId), eq(printOrders.hostId, req.userId!), eq(printOrders.source, BUSINESS_CARD_SOURCE)))
        .limit(1);
      if (!order) return reply.code(404).send({ error: "not_found" });
      return cancelOrder(order, req.log, reply);
    });
  });
}
