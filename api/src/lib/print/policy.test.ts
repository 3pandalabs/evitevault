import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PRINT_ORDER_STATUSES,
  addBusinessDays,
  canTransition,
  checkCutoff,
  cutoffDays,
  margin,
  markupBps,
  orderStatusFor,
  priceOrder,
  printPriceCents,
  retailFromCost,
  transitionDecision,
} from "./policy.js";
import { PROVIDER_STATUSES } from "./providers/types.js";

// --- prices -----------------------------------------------------------------

test("default prices: postcard 249, ship-to-host 199", () => {
  assert.equal(printPriceCents("mail_to_guests", undefined), 249);
  assert.equal(printPriceCents("ship_to_host", undefined), 199);
});

test("price overrides: sane integers only", () => {
  assert.equal(printPriceCents("mail_to_guests", "299"), 299);
  assert.equal(printPriceCents("mail_to_guests", " 199 "), 199);
  for (const bad of ["", "  ", "abc", "2.49", "0", "-5", "49", "10001"]) {
    assert.equal(printPriceCents("mail_to_guests", bad), 249, bad);
  }
});

test("priceOrder: tax-inclusive total, no tax line", () => {
  const p = priceOrder({ mode: "mail_to_guests", quantity: 60, unitCents: 249, testMode: false });
  assert.ok(p.ok);
  assert.equal(p.retailCents, 14940);
  assert.equal(p.chargeCents, 14940);
  assert.equal(p.taxCents, 0);
  assert.equal(p.taxInclusive, true);
});

test("priceOrder: test mode charges 50 cents but keeps the real retail", () => {
  const p = priceOrder({ mode: "ship_to_host", quantity: 10, unitCents: 199, testMode: true });
  assert.ok(p.ok);
  assert.equal(p.retailCents, 1990);
  assert.equal(p.chargeCents, 50);
});

test("priceOrder: ship-to-host minimum 10, quantity sanity", () => {
  assert.deepEqual(priceOrder({ mode: "ship_to_host", quantity: 9, unitCents: 199, testMode: false }), {
    ok: false,
    reason: "below_minimum",
    min: 10,
    max: 2000,
    step: 10,
  });
  assert.equal(priceOrder({ mode: "mail_to_guests", quantity: 1, unitCents: 249, testMode: false }).ok, true);
  for (const q of [0, -1, 1.5, NaN]) {
    const r = priceOrder({ mode: "mail_to_guests", quantity: q, unitCents: 249, testMode: false });
    assert.equal(r.ok ? "ok" : r.reason, "bad_quantity");
  }
  const big = priceOrder({ mode: "mail_to_guests", quantity: 2001, unitCents: 249, testMode: false });
  assert.equal(big.ok ? "ok" : big.reason, "above_maximum");
});

test("priceOrder: ship-to-host comes in packs of 10, mail in ones", () => {
  for (const q of [10, 20, 30, 2000]) {
    const r = priceOrder({ mode: "ship_to_host", quantity: q, unitCents: 199, testMode: false });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.retailCents, 199 * q);
  }
  for (const q of [11, 15, 25, 1999]) {
    const r = priceOrder({ mode: "ship_to_host", quantity: q, unitCents: 199, testMode: false });
    assert.equal(r.ok ? "ok" : r.reason, "not_pack_multiple");
  }
  assert.equal(priceOrder({ mode: "mail_to_guests", quantity: 7, unitCents: 249, testMode: false }).ok, true);
});

test("margin and markup maths", () => {
  // The planning model: $2.49 retail, $1.03 Lob 6x9 cost.
  assert.deepEqual(margin(249, 103), { marginCents: 146, marginBps: 5863 });
  assert.deepEqual(margin(14940, 60 * 103), { marginCents: 8760, marginBps: 5863 });
  assert.deepEqual(margin(0, 0), { marginCents: 0, marginBps: 0 });
  assert.equal(margin(100, 150).marginCents, -50);
  assert.equal(markupBps(249, 103), 14175);
  assert.equal(markupBps(249, 0), 0);
  assert.equal(retailFromCost(100, 5000), 150);
  assert.equal(retailFromCost(100, 14900), 249);
  assert.equal(retailFromCost(103, 14175), 250); // 249.0025 rounds up, never below the markup
  assert.equal(retailFromCost(101, 3333), 135); // 134.66 rounds up
});

// --- cutoffs ----------------------------------------------------------------

const d = (s: string) => new Date(`${s}T12:00:00Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);

test("addBusinessDays skips weekends", () => {
  assert.equal(iso(addBusinessDays(d("2026-12-07"), 4)), "2026-12-11"); // Mon -> Fri
  assert.equal(iso(addBusinessDays(d("2026-12-07"), 6)), "2026-12-15"); // Mon -> Tue
  assert.equal(iso(addBusinessDays(d("2026-12-11"), 1)), "2026-12-14"); // Fri -> Mon
  assert.equal(iso(addBusinessDays(d("2026-12-12"), 1)), "2026-12-14"); // Sat -> Mon
  assert.equal(iso(addBusinessDays(d("2026-12-07"), 0)), "2026-12-07");
});

test("cutoff env override", () => {
  assert.equal(cutoffDays("mail_to_guests", undefined), 7);
  assert.equal(cutoffDays("ship_to_host", undefined), 5);
  assert.equal(cutoffDays("mail_to_guests", "10"), 10);
  assert.equal(cutoffDays("mail_to_guests", "x"), 7);
  assert.equal(cutoffDays("mail_to_guests", "-1"), 7);
});

test("Lob window: send date + 4-6 business days; ok well ahead", () => {
  const c = checkCutoff(d("2027-01-09"), d("2026-12-14"), "mail_to_guests", 6);
  assert.equal(c.result, "ok");
  assert.equal(iso(c.earliestArrival), "2026-12-18");
  assert.equal(iso(c.latestArrival), "2026-12-22");
  assert.equal(c.daysBeforeEvent, 26);
});

test("block: the latest arrival is on or after the event day", () => {
  // Mon 12-07 + 6 business days = Tue 12-15; event Tue 12-15.
  const c = checkCutoff(d("2026-12-15"), d("2026-12-07"), "mail_to_guests", 6, { cutoffDays: 0 });
  assert.equal(c.result, "block");
  assert.equal(c.reason, "arrives_too_late");
});

test("warn: arrives fewer than 3 days before the event", () => {
  // latest 12-15, event 12-17 = 2 days of notice.
  const c = checkCutoff(d("2026-12-17"), d("2026-12-07"), "mail_to_guests", 6);
  assert.equal(c.result, "warn");
  assert.equal(c.reason, "tight");
  // event 12-18 = exactly 3 days: ok.
  assert.equal(checkCutoff(d("2026-12-18"), d("2026-12-07"), "mail_to_guests", 6).result, "ok");
});

test("block: inside the mode's cutoff, or sending on/after the event", () => {
  assert.equal(checkCutoff(d("2026-12-13"), d("2026-12-07"), "mail_to_guests", 1).reason, "inside_cutoff"); // 6 < 7 days
  assert.equal(checkCutoff(d("2026-12-12"), d("2026-12-07"), "ship_to_host", 1).reason, null); // 5 days, 1-day ship: ok
  assert.equal(checkCutoff(d("2026-12-11"), d("2026-12-07"), "ship_to_host", 1).reason, "inside_cutoff");
  assert.equal(checkCutoff(d("2026-12-07"), d("2026-12-07"), "mail_to_guests").reason, "send_after_event");
  assert.equal(checkCutoff(d("2026-12-01"), d("2026-12-07"), "mail_to_guests").reason, "send_after_event");
});

test("ship-to-host uses the quote's max days, falling back to an estimate", () => {
  const withQuote = checkCutoff(d("2026-12-31"), d("2026-12-07"), "ship_to_host", 3, { providerMinDays: 2 });
  assert.equal(iso(withQuote.earliestArrival), "2026-12-09");
  assert.equal(iso(withQuote.latestArrival), "2026-12-10");
  const fallback = checkCutoff(d("2026-12-31"), d("2026-12-07"), "ship_to_host", null);
  assert.equal(iso(fallback.latestArrival), "2026-12-16"); // 7 business days
  // A min above the max is clamped.
  const clamped = checkCutoff(d("2026-12-31"), d("2026-12-07"), "ship_to_host", 2, { providerMinDays: 5 });
  assert.equal(iso(clamped.earliestArrival), iso(clamped.latestArrival));
});

// --- transitions ------------------------------------------------------------

test("the happy path is allowed step by step", () => {
  const path = ["pending_payment", "paid", "submitting", "submitted", "printed", "shipped", "delivered"] as const;
  for (let i = 0; i + 1 < path.length; i++) assert.equal(canTransition(path[i]!, path[i + 1]!), true, `${path[i]} -> ${path[i + 1]}`);
});

test("money-first: nothing reaches a provider before paid", () => {
  assert.equal(canTransition("pending_payment", "submitting"), false);
  assert.equal(canTransition("pending_payment", "submitted"), false);
  assert.equal(transitionDecision("pending_payment", "submitting"), "reject");
});

test("failures, cancels and refunds", () => {
  assert.equal(canTransition("submitting", "failed"), true);
  assert.equal(canTransition("submitting", "paid"), true); // transient: released for retry
  assert.equal(canTransition("failed", "refund_needed"), true);
  assert.equal(canTransition("paid", "cancelled"), true);
  assert.equal(canTransition("cancelled", "refund_needed"), true);
  assert.equal(canTransition("submitted", "cancelled"), true);
  assert.equal(canTransition("shipped", "cancelled"), false);
  assert.equal(canTransition("shipped", "returned"), true);
  assert.equal(canTransition("returned", "refund_needed"), true);
  assert.equal(canTransition("submitted", "delivered"), true); // postcards skip printed
  assert.equal(canTransition("delivered", "failed"), false);
  assert.equal(canTransition("refund_needed", "paid"), false);
});

test("replays are no-ops: same status, or a stale earlier step", () => {
  for (const s of PRINT_ORDER_STATUSES) assert.equal(transitionDecision(s, s), "noop", s);
  assert.equal(transitionDecision("delivered", "shipped"), "noop");
  assert.equal(transitionDecision("shipped", "printed"), "noop");
  assert.equal(transitionDecision("delivered", "submitted"), "noop");
  assert.equal(canTransition("delivered", "shipped"), false);
  assert.equal(transitionDecision("refund_needed", "submitted"), "reject");
});

test("every provider status maps to an order status", () => {
  for (const s of PROVIDER_STATUSES) assert.ok(PRINT_ORDER_STATUSES.includes(orderStatusFor(s)), s);
  assert.equal(orderStatusFor("mailed"), "shipped");
  assert.equal(orderStatusFor("in_transit"), "shipped");
  assert.equal(orderStatusFor("returned"), "returned");
});
