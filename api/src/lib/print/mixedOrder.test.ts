import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decidePrintPaid,
  groupChargeCents,
  mixedCancelPlan,
  mixedHostState,
  mixedModes,
  mixedOrderProblem,
  mixedPartLabel,
  priceMixedOrder,
  rollupPartsStatus,
  splitGuestsByAddress,
  worstCutoff,
} from "./orderPolicy.js";
import { checkCutoff, checkArriveBy, GELATO_CARDS_PER_PACK } from "./policy.js";
import { selectProviders } from "./select.js";
import { buildPrintAdminAlert, buildPrintEmail } from "../emails/print.js";

// Mixed orders (migration 0029): per person "Mail it" / "Digital only", plus
// optional packs to hand out, in ONE checkout.

const unitCents = { mail_to_guests: 249, ship_to_host: 199 };
const price = (postcards: number, packCards: number, testMode = false) =>
  priceMixedOrder({ postcards, packCards, unitCents, testMode, cardsPerPack: GELATO_CARDS_PER_PACK });

test("validation: at least one postcard or one pack; whole, non-negative counts", () => {
  assert.equal(mixedOrderProblem({ postcards: 0, packCards: 0 }), "nothing_to_print");
  assert.equal(mixedOrderProblem({ postcards: -1, packCards: 10 }), "bad_quantity");
  assert.equal(mixedOrderProblem({ postcards: 1.5, packCards: 0 }), "bad_quantity");
  assert.equal(mixedOrderProblem({ postcards: 1, packCards: 0 }), null);
  assert.equal(mixedOrderProblem({ postcards: 0, packCards: 10 }), null);
  assert.deepEqual(mixedModes({ postcards: 3, packCards: 20 }), ["mail_to_guests", "ship_to_host"]);
  assert.deepEqual(mixedModes({ postcards: 0, packCards: 20 }), ["ship_to_host"]);
  assert.deepEqual(mixedModes({ postcards: 3, packCards: 0 }), ["mail_to_guests"]);
});

test("pricing roll-up: postcards x price + packs x pack price = one total", () => {
  const p = price(12, 20);
  assert.ok(p.ok);
  assert.equal(p.retailCents, 12 * 249 + 20 * 199);
  assert.equal(p.chargeCents, p.retailCents);
  assert.deepEqual(
    p.lines.map((l) => [l.mode, l.quantity, l.packs, l.packCents, l.retailCents, l.chargeCents]),
    [
      ["mail_to_guests", 12, null, null, 2988, 2988],
      ["ship_to_host", 20, 2, 1990, 3980, 3980],
    ],
  );
  // The parts' charges add up to what Stripe is asked for.
  assert.equal(groupChargeCents(p.lines), p.chargeCents);
});

test("pricing: one part only is that part alone", () => {
  const mail = price(5, 0);
  assert.ok(mail.ok);
  assert.equal(mail.lines.length, 1);
  assert.equal(mail.chargeCents, 5 * 249);
  const pack = price(0, 10);
  assert.ok(pack.ok);
  assert.equal(pack.lines.length, 1);
  assert.equal(pack.lines[0].packs, 1);
  assert.equal(pack.chargeCents, 1990);
});

test("pricing: packs keep their rules (packs of 10), nothing is refused silently", () => {
  assert.deepEqual(price(3, 15), { ok: false, reason: "not_pack_multiple", mode: "ship_to_host", min: 10, max: 2000, step: 10 });
  assert.deepEqual(price(0, 0), { ok: false, reason: "nothing_to_print" });
  const over = price(2001, 0);
  assert.equal(over.ok, false);
  assert.equal(!over.ok && over.reason, "above_maximum");
});

test("pricing: test mode charges 50 cents for the WHOLE order, booked on the first part", () => {
  const p = price(12, 20, true);
  assert.ok(p.ok);
  assert.equal(p.chargeCents, 50);
  assert.equal(p.retailCents, 2988 + 3980);
  assert.deepEqual(p.lines.map((l) => l.chargeCents), [50, 0]);
  assert.equal(groupChargeCents(p.lines), 50);
  const packOnly = price(0, 10, true);
  assert.ok(packOnly.ok);
  assert.deepEqual(packOnly.lines.map((l) => l.chargeCents), [50]);
});

test("Stripe: the session amount is checked against the order plus its part", () => {
  const total = groupChargeCents([{ chargeCents: 2988 }, { chargeCents: 3980 }]);
  assert.equal(decidePrintPaid({ status: "pending_payment", chargeCents: total }, 6968), "pay");
  assert.equal(decidePrintPaid({ status: "pending_payment", chargeCents: total }, 2988), "amount_mismatch");
  assert.equal(decidePrintPaid({ status: "paid", chargeCents: total }, 6968), "already");
});

test("status roll-up: unpaid while any part is; slowest live part sets the pace", () => {
  assert.equal(rollupPartsStatus([]), null);
  assert.equal(rollupPartsStatus(["shipped"]), "shipped");
  assert.equal(rollupPartsStatus(["pending_payment", "pending_payment"]), "pending_payment");
  assert.equal(rollupPartsStatus(["submitted", "paid"]), "paid"); // Gelato waits for its send date
  assert.equal(rollupPartsStatus(["delivered", "shipped"]), "shipped");
  assert.equal(rollupPartsStatus(["delivered", "delivered"]), "delivered");
  assert.equal(rollupPartsStatus(["submitting", "submitted"]), "submitting");
});

test("status roll-up: a part that dropped out only decides when nothing is live", () => {
  assert.equal(rollupPartsStatus(["shipped", "failed"]), "shipped");
  assert.equal(rollupPartsStatus(["cancelled", "submitted"]), "submitted");
  assert.equal(rollupPartsStatus(["cancelled", "cancelled"]), "cancelled");
  assert.equal(rollupPartsStatus(["failed", "cancelled"]), "failed");
  assert.equal(rollupPartsStatus(["returned", "cancelled"]), "returned");
  assert.equal(rollupPartsStatus(["refund_needed", "cancelled"]), "refund_needed");
});

test("host state: any part needing a refund shows it", () => {
  assert.equal(
    mixedHostState([
      { status: "shipped", refundNeeded: false },
      { status: "delivered", refundNeeded: false },
    ]),
    "on_the_way",
  );
  assert.equal(
    mixedHostState([
      { status: "cancelled", refundNeeded: true },
      { status: "cancelled", refundNeeded: false },
    ]),
    "cancelled_refund_pending",
  );
  assert.equal(
    mixedHostState([
      { status: "failed", refundNeeded: true },
      { status: "cancelled", refundNeeded: true },
    ]),
    "problem",
  );
  assert.equal(mixedHostState([]), null);
});

test("cancel: each part by the existing rules", () => {
  assert.equal(mixedCancelPlan(["pending_payment", "pending_payment"]), "go");
  assert.equal(mixedCancelPlan(["submitted", "paid"]), "go"); // postcards before the send date, pack not sent yet
  assert.equal(mixedCancelPlan(["shipped", "paid"]), "go"); // only the pack can still go
  assert.equal(mixedCancelPlan(["submitting", "paid"]), "busy"); // touch nothing while a part is being sent
  assert.equal(mixedCancelPlan(["shipped", "printed"]), "no");
  assert.equal(mixedCancelPlan(["delivered", "cancelled"]), "no");
});

test("cutoff: the worst part decides; each part keeps its own rules", () => {
  assert.equal(worstCutoff([]), null);
  assert.deepEqual(worstCutoff([{ result: "ok" as const, m: 1 }, { result: "warn" as const, m: 2 }]), { result: "warn", m: 2 });
  assert.deepEqual(worstCutoff([{ result: "block" as const, m: 1 }, { result: "warn" as const, m: 2 }]), { result: "block", m: 1 });
  // Same event, same send date: each part is checked by its own mode's rules,
  // and the order is blocked if EITHER part can't make it.
  const send = new Date("2026-03-02T12:00:00Z");
  const both = (eventDay: string) => {
    const event = new Date(`${eventDay}T18:00:00Z`);
    return worstCutoff([
      { ...checkCutoff(event, send, "mail_to_guests", null, { cutoffDays: 7 }), mode: "mail_to_guests" },
      { ...checkCutoff(event, send, "ship_to_host", null, { cutoffDays: 5 }), mode: "ship_to_host" },
    ]);
  };
  assert.deepEqual([both("2026-03-11")?.result, both("2026-03-11")?.mode], ["block", "ship_to_host"]); // postcards would only warn
  assert.deepEqual([both("2026-03-13")?.result, both("2026-03-13")?.mode], ["warn", "ship_to_host"]); // postcards fine
  assert.equal(both("2026-03-20")?.result, "ok");
  // Holiday cards: Lob's closed days still apply to the postcard part.
  const late = checkArriveBy(new Date("2026-12-23T12:00:00Z"), "mail_to_guests", new Date("2026-12-26T00:00:00Z"), null, null);
  assert.equal(worstCutoff([{ ...late, mode: "mail_to_guests" }, { result: "ok" as const, mode: "ship_to_host" }])?.result, "block");
});

test("selectProviders: every part needs its provider; the first missing one decides", () => {
  const viewer = { realAdmin: true, adminTestHost: false };
  const allOn = { PRINT_US: "admins", PRINT_PROVIDER_LOB: "on", PRINT_PROVIDER_GELATO: "on" };
  assert.deepEqual(selectProviders({ country: "US", modes: ["mail_to_guests", "ship_to_host"], viewer, env: allOn }), {
    ok: true,
    providers: { mail_to_guests: "lob", ship_to_host: "gelato" },
  });
  assert.deepEqual(
    selectProviders({ country: "US", modes: ["mail_to_guests", "ship_to_host"], viewer, env: { ...allOn, PRINT_PROVIDER_GELATO: "off" } }),
    { ok: false, mode: "ship_to_host", reason: "provider_off" },
  );
  // Still gated by PRINT_US exactly as one mode: admins only.
  assert.deepEqual(
    selectProviders({ country: "US", modes: ["mail_to_guests"], viewer: { realAdmin: false, adminTestHost: false }, env: allOn }),
    { ok: false, mode: "mail_to_guests", reason: "feature_off" },
  );
  assert.equal(selectProviders({ country: "US", modes: [], viewer, env: allOn }).ok, false);
});

test("people who can't be mailed come with what is stored, for the inline address form", () => {
  const split = splitGuestsByAddress([
    { id: "a", name: "Ann", addressLine1: "1 Main St", addressLine2: null, city: "Albany", region: "NY", postalCode: "12207", country: "US", addressDeliverable: null },
    { id: "b", name: "Bo", addressLine1: "2 Elm St", addressLine2: null, city: "Troy", region: "NY", postalCode: null, country: "US", addressDeliverable: null },
    { id: "c", name: "Cy", addressLine1: "3 Oak St", addressLine2: null, city: "Rye", region: "NY", postalCode: "10580", country: "US", addressDeliverable: false },
  ]);
  assert.deepEqual(split.ready.map((r) => r.id), ["a"]);
  assert.deepEqual(split.missing, [
    { id: "b", name: "Bo", address: { addressLine1: "2 Elm St", addressLine2: null, city: "Troy", region: "NY", postalCode: null } },
  ]);
  assert.equal(split.undeliverable[0].address.postalCode, "10580");
});

test("ops alert and host emails name the part of a mixed order", () => {
  assert.match(mixedPartLabel({ id: "p", deliveryMode: "ship_to_host", parentOrderId: "o" }, null)!, /hand out.*mixed order o/);
  assert.match(mixedPartLabel({ id: "o", deliveryMode: "mail_to_guests", parentOrderId: null }, "p")!, /Postcards \(Lob\) of mixed order o.*p/);
  assert.equal(mixedPartLabel({ id: "o", deliveryMode: "mail_to_guests", parentOrderId: null }, null), null);
  const alert = buildPrintAdminAlert("ops@example.com", {
    orderId: "p",
    provider: "gelato",
    mode: "ship_to_host",
    quantity: 20,
    chargeCents: 3980,
    testMode: false,
    paymentIntent: "pi_1",
    error: "HTTP 500",
    part: mixedPartLabel({ id: "p", deliveryMode: "ship_to_host", parentOrderId: "o" }, null),
  });
  assert.match(alert.text, /Part: Cards to hand out/);
  assert.match(alert.text, /Charged for this part: \$39\.80/);
  const base = {
    to: "h@example.com",
    eventTitle: "Party",
    mode: "mail_to_guests" as const,
    quantity: 12,
    totalCents: 6968,
    sendDate: "2026-03-02",
    orderUrl: "https://x/o",
  };
  const confirmed = buildPrintEmail({ ...base, kind: "confirmed", alsoShipCards: 20 });
  assert.match(confirmed.text, /12 printed postcards mailed to your guests and 20 printed cards shipped to you to hand out/);
  assert.match(confirmed.text, /\$69\.68/);
  assert.match(confirmed.text, /cards to hand out go to the printer/);
  const pack = buildPrintEmail({ ...base, mode: "ship_to_host", quantity: 20, kind: "submitted", handOut: true });
  assert.match(pack.text, /20 printed cards shipped to you to hand out/);
});
