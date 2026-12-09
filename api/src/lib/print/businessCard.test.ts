import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BUSINESS_CARD_DEFAULTS,
  BUSINESS_CARD_QUANTITIES,
  DEFAULT_BUSINESS_CARD_MARKUP_BPS,
  businessCardLines,
  businessCardMarkupBps,
  businessCardsConfigured,
  businessCardsVisibleTo,
  normalizeBusinessCard,
  priceBusinessCards,
  printJobScope,
} from "./businessCard.js";
import { coverCropShare, coverDpi, uploadedCardSnapshot, uploadWarnings, BUSINESS_CARD_UPLOAD_MAX_BYTES } from "./businessCard.js";
import { printOrderLinks } from "./orderPolicy.js";
import { printOrderLabel } from "./report.js";

test("only admins (or an admin's test host) see business cards, whatever PRINT_US says", () => {
  assert.equal(businessCardsVisibleTo({ realAdmin: true, adminTestHost: false }), true);
  assert.equal(businessCardsVisibleTo({ realAdmin: false, adminTestHost: true }), true);
  assert.equal(businessCardsVisibleTo({ realAdmin: false, adminTestHost: false }), false);
});

test("configured = Gelato key + business card product UID", () => {
  assert.equal(businessCardsConfigured({}), false);
  assert.equal(businessCardsConfigured({ GELATO_API_KEY: "k" }), false);
  assert.equal(businessCardsConfigured({ GELATO_PRODUCT_UID_BUSINESS_CARD: "u" }), false);
  assert.equal(businessCardsConfigured({ GELATO_API_KEY: "k", GELATO_PRODUCT_UID_BUSINESS_CARD: " " }), false);
  assert.equal(businessCardsConfigured({ GELATO_API_KEY: "k", GELATO_PRODUCT_UID_BUSINESS_CARD: "u" }), true);
});

test("print job scope: all orders while PRINT_US is on/admins; only business cards when off", () => {
  const bc = { GELATO_API_KEY: "k", GELATO_PRODUCT_UID_BUSINESS_CARD: "u" };
  assert.equal(printJobScope({ PRINT_US: "on" }), "all");
  assert.equal(printJobScope({ PRINT_US: "admins" }), "all");
  assert.equal(printJobScope({ PRINT_US: "off", ...bc }), "business_cards");
  assert.equal(printJobScope({ ...bc }), "business_cards");
  assert.equal(printJobScope({ PRINT_US: "off" }), "off");
  assert.equal(printJobScope({}), "off");
});

test("the 3PandaLabs defaults are a valid card", () => {
  const r = normalizeBusinessCard(BUSINESS_CARD_DEFAULTS);
  assert.ok(r.ok);
  assert.equal(r.card.company, "3PandaLabs");
  assert.equal(r.card.name, "Prachi Bhatnagar");
  assert.equal(r.card.email, "3pandas@3pandalabs.com");
  assert.equal(r.card.phone, "+1 (332) 316-8453");
  assert.equal(r.card.website, "3pandalabs.com");
});

test("normalizeBusinessCard: trims, collapses lines, cleans the website, checks the fields", () => {
  const r = normalizeBusinessCard({
    name: "  Ana \n Lee ",
    company: "Acme",
    email: " Ana@Example.COM ",
    website: "https://acme.example/",
    template: "bold",
  });
  assert.ok(r.ok);
  assert.deepEqual(r.card, {
    name: "Ana Lee",
    title: "",
    company: "Acme",
    email: "ana@example.com",
    phone: "",
    website: "acme.example",
    addressLine: "",
    template: "bold",
  });
  const bad = (over: Record<string, string>) => normalizeBusinessCard({ ...BUSINESS_CARD_DEFAULTS, ...over });
  assert.deepEqual(bad({ name: "  " }), { ok: false, error: "name_required" });
  assert.deepEqual(bad({ company: "" }), { ok: false, error: "company_required" });
  assert.deepEqual(bad({ email: "nope" }), { ok: false, error: "bad_email" });
  assert.deepEqual(bad({ phone: "call me" }), { ok: false, error: "bad_phone" });
  assert.deepEqual(bad({ phone: "123" }), { ok: false, error: "bad_phone" });
  assert.deepEqual(bad({ website: "not a site" }), { ok: false, error: "bad_website" });
  assert.deepEqual(bad({ template: "fancy" }), { ok: false, error: "bad_template" });
  assert.deepEqual(bad({ name: "x".repeat(61) }), { ok: false, error: "too_long" });
  // Optional fields may be blank.
  assert.ok(bad({ title: "", email: "", phone: "", website: "", addressLine: "" }).ok);
});

test("businessCardLines: the person on the front, the brand on the back, blanks left off", () => {
  const r = normalizeBusinessCard({ ...BUSINESS_CARD_DEFAULTS, phone: "", addressLine: "New York, NY" });
  assert.ok(r.ok);
  assert.deepEqual(businessCardLines(r.card), {
    front: {
      name: "Prachi Bhatnagar",
      title: "Co-founder",
      company: "3PandaLabs",
      contacts: ["3pandas@3pandalabs.com", "3pandalabs.com", "New York, NY"],
    },
    back: { company: "3PandaLabs", website: "3pandalabs.com" },
  });
});

test("markup override: a sane integer 0..50000 bps, else the 25% default", () => {
  assert.equal(DEFAULT_BUSINESS_CARD_MARKUP_BPS, 2500);
  assert.equal(businessCardMarkupBps(undefined), 2500);
  assert.equal(businessCardMarkupBps(""), 2500);
  assert.equal(businessCardMarkupBps("abc"), 2500);
  assert.equal(businessCardMarkupBps("-1"), 2500);
  assert.equal(businessCardMarkupBps("50001"), 2500);
  assert.equal(businessCardMarkupBps("12.5"), 2500);
  assert.equal(businessCardMarkupBps("0"), 0);
  assert.equal(businessCardMarkupBps(" 4000 "), 4000);
});

test("price = Gelato cost (cards + shipping) + markup, rounded up; tax included; margin from policy", () => {
  // Gelato live quote 2026-12-09, NY address: 100 cards $21.90 + USPS Ground Advantage $5.73.
  const p100 = priceBusinessCards({ quantity: 100, providerCostCents: 2190 + 573, markupBps: 2500, testMode: false });
  assert.ok(p100.ok);
  assert.equal(p100.retailCents, 3454); // 2763 x 1.25 = 3453.75, up
  assert.equal(p100.chargeCents, 3454);
  assert.equal(p100.unitCents, 35);
  assert.equal(p100.marginCents, 3454 - 2763);
  assert.equal(p100.marginBps, Math.round(((3454 - 2763) * 10_000) / 3454));
  assert.equal(p100.taxCents, 0);
  // 250 cards $37.43 + ShipX ground $6.96.
  const p250 = priceBusinessCards({ quantity: 250, providerCostCents: 3743 + 696, markupBps: 2500, testMode: false });
  assert.ok(p250.ok);
  assert.equal(p250.retailCents, 5549);
  // Test mode: the 50-cent charge, same retail.
  const t = priceBusinessCards({ quantity: 100, providerCostCents: 2763, markupBps: 2500, testMode: true });
  assert.ok(t.ok);
  assert.equal(t.chargeCents, 50);
  assert.equal(t.retailCents, 3454);
  // No markup = cost.
  const z = priceBusinessCards({ quantity: 50, providerCostCents: 2275, markupBps: 0, testMode: false });
  assert.ok(z.ok);
  assert.equal(z.retailCents, 2275);
});

test("price refuses quantities off the list and a missing cost", () => {
  for (const q of BUSINESS_CARD_QUANTITIES) assert.ok(priceBusinessCards({ quantity: q, providerCostCents: 100, markupBps: 2500, testMode: false }).ok);
  for (const q of [0, 10, 75, 101, 2000, 1.5]) {
    assert.deepEqual(priceBusinessCards({ quantity: q, providerCostCents: 100, markupBps: 2500, testMode: false }), { ok: false, reason: "bad_quantity" });
  }
  assert.deepEqual(priceBusinessCards({ quantity: 100, providerCostCents: 0, markupBps: 2500, testMode: false }), { ok: false, reason: "no_cost" });
});

test("business card orders link to their own page and are labelled in the admin report", () => {
  assert.deepEqual(printOrderLinks({ id: "o9", source: "business_card", eventId: null, greetingId: null }, "https://x.test"), {
    orderUrl: "https://x.test/dashboard/print/business-cards?order=o9",
    audience: "contacts",
  });
  assert.equal(printOrderLabel("business_card", null, null), "Business cards");
});

// --- "Upload my own" checks ---------------------------------------------------


test("upload cap is 10 MB", () => {
  assert.equal(BUSINESS_CARD_UPLOAD_MAX_BYTES, 10 * 1024 * 1024);
});

test("coverDpi: the binding axis of a cover-scaled raster on the 3.75 x 2.25in bleed page", () => {
  assert.equal(coverDpi(1125, 675), 300); // exactly bleed size at 300 dpi
  assert.equal(coverDpi(1050, 600), 266.6666666666667); // trim-size 300 dpi file, enlarged to fill the bleed
  assert.equal(coverDpi(3000, 675), 300); // very wide: height binds
});

test("coverCropShare: how much cover-scaling cuts off", () => {
  assert.equal(coverCropShare(375, 225), 0);
  assert.ok(Math.abs(coverCropShare(1000, 1000) - 0.4) < 1e-9); // square: 40% of the height cut
  assert.ok(coverCropShare(4000, 1000) > 0.5);
});

test("uploadWarnings: a good 300 dpi bleed-size image has none", () => {
  assert.deepEqual(uploadWarnings({ kind: "image", widthPx: 1125, heightPx: 675 }), []);
  assert.deepEqual(uploadWarnings({ kind: "image", widthPx: 1050, heightPx: 600 }), []); // trim size, 266 dpi
  assert.deepEqual(uploadWarnings({ kind: "pdf", widthPt: 270, heightPt: 162 }), []);
});

test("uploadWarnings: low resolution, far-off shape, vertical, PDF without bleed", () => {
  assert.deepEqual(uploadWarnings({ kind: "image", widthPx: 700, heightPx: 400 }), [{ code: "low_resolution", dpi: 177 }]);
  assert.deepEqual(uploadWarnings({ kind: "image", widthPx: 2000, heightPx: 2000 }), [{ code: "aspect", ratio: 1, croppedPercent: 40 }]);
  const vertical = uploadWarnings({ kind: "image", widthPx: 600, heightPx: 1050 });
  assert.deepEqual(vertical.map((w) => w.code), ["vertical", "low_resolution"]);
  assert.deepEqual(uploadWarnings({ kind: "pdf", widthPt: 252, heightPt: 144 }), [{ code: "no_bleed" }]);
  // A vector PDF never gets a resolution warning, however small its page.
  assert.deepEqual(uploadWarnings({ kind: "pdf", widthPt: 612, heightPt: 792 }).map((w) => w.code), ["vertical"]);
  // Nonsense sizes: nothing to say.
  assert.deepEqual(uploadWarnings({ kind: "image", widthPx: 0, heightPx: 10 }), []);
});

test("uploaded-card snapshot keeps the R2 keys and marks the design", () => {
  const s = uploadedCardSnapshot("business-cards/u/upload/a.png", null);
  assert.equal(s.design, "upload");
  assert.equal(s.template, "upload");
  assert.equal(s.uploadFrontKey, "business-cards/u/upload/a.png");
  assert.equal(s.uploadBackKey, null);
  assert.equal(s.logoKey, null);
});
