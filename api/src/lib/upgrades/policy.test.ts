import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decideUpgradePaid,
  entitlementWindow,
  freeGuestCap,
  guestCapExceeded,
  hasEntitlement,
  pandaDailyCap,
  routeUpgradeEvent,
  safeReturnPath,
  upgradePriceCents,
  type EntitlementLike,
} from "./policy.js";

const now = new Date("2026-12-06T12:00:00Z");
const day = 24 * 60 * 60 * 1000;
const at = (offsetDays: number) => new Date(now.getTime() + offsetDays * day);
const E1 = "11111111-1111-1111-1111-111111111111";
const E2 = "22222222-2222-2222-2222-222222222222";

function row(over: Partial<EntitlementLike>): EntitlementLike {
  return { kind: "event_upgrade", eventId: E1, status: "active", startsAt: at(-1), endsAt: null, ...over };
}

test("event_upgrade covers only its own event", () => {
  const rows = [row({})];
  assert.equal(hasEntitlement(rows, "event_upgrade", E1, now), true);
  assert.equal(hasEntitlement(rows, "event_upgrade", E2, now), false);
  assert.equal(hasEntitlement(rows, "event_upgrade", null, now), false);
});

test("yearly covers every event_upgrade while it runs, not after", () => {
  const rows = [row({ kind: "yearly", eventId: null, endsAt: at(300) })];
  assert.equal(hasEntitlement(rows, "event_upgrade", E1, now), true);
  assert.equal(hasEntitlement(rows, "event_upgrade", E2, now), true);
  assert.equal(hasEntitlement(rows, "yearly", null, now), true);
  assert.equal(hasEntitlement(rows, "event_upgrade", E1, at(301)), false);
  // Yearly is an event upgrade, not a Festival pack.
  assert.equal(hasEntitlement(rows, "festival_pack", null, now), false);
});

test("festival pack lasts 60 days", () => {
  const w = entitlementWindow([], "festival_pack", now);
  assert.equal(w.startsAt.getTime(), now.getTime());
  assert.equal(w.endsAt!.getTime(), at(60).getTime());
  const rows = [row({ kind: "festival_pack", eventId: null, startsAt: w.startsAt, endsAt: w.endsAt })];
  assert.equal(hasEntitlement(rows, "festival_pack", null, at(59.9)), true);
  assert.equal(hasEntitlement(rows, "festival_pack", null, at(60)), false);
  assert.equal(hasEntitlement(rows, "event_upgrade", E1, now), false);
});

test("pending, refunded and not-yet-started rows never count", () => {
  assert.equal(hasEntitlement([row({ status: "pending" })], "event_upgrade", E1, now), false);
  assert.equal(hasEntitlement([row({ status: "refunded" })], "event_upgrade", E1, now), false);
  assert.equal(hasEntitlement([row({ startsAt: at(1) })], "event_upgrade", E1, now), false);
});

test("a second pack starts where the running one ends; event upgrade never ends", () => {
  const running = row({ kind: "festival_pack", eventId: null, startsAt: at(-10), endsAt: at(50) });
  const w = entitlementWindow([running], "festival_pack", now);
  assert.equal(w.startsAt.getTime(), at(50).getTime());
  assert.equal(w.endsAt!.getTime(), at(110).getTime());
  assert.equal(entitlementWindow([], "yearly", now).endsAt!.getTime(), at(365).getTime());
  assert.equal(entitlementWindow([], "event_upgrade", now).endsAt, null);
});

test("guest cap: blocks going over, grandfathers existing, upgraded is unlimited", () => {
  assert.equal(guestCapExceeded({ existing: 20, adding: 5, cap: 25, upgraded: false }), false);
  assert.equal(guestCapExceeded({ existing: 20, adding: 6, cap: 25, upgraded: false }), true);
  assert.equal(guestCapExceeded({ existing: 40, adding: 0, cap: 25, upgraded: false }), false);
  assert.equal(guestCapExceeded({ existing: 40, adding: 1, cap: 25, upgraded: false }), true);
  assert.equal(guestCapExceeded({ existing: 400, adding: 100, cap: 25, upgraded: true }), false);
});

test("env parsing for prices and the cap", () => {
  assert.equal(upgradePriceCents("festival_pack", undefined), 499);
  assert.equal(upgradePriceCents("event_upgrade", ""), 999);
  assert.equal(upgradePriceCents("yearly", "2900"), 2900);
  assert.equal(upgradePriceCents("yearly", "3500"), 3500);
  assert.equal(upgradePriceCents("yearly", "0"), 2900);
  assert.equal(upgradePriceCents("yearly", "abc"), 2900);
  assert.equal(freeGuestCap(undefined), 25);
  assert.equal(freeGuestCap("50"), 50);
  assert.equal(freeGuestCap("-1"), 25);
  assert.equal(pandaDailyCap(false), 10);
  assert.equal(pandaDailyCap(true), 100);
});

test("webhook routing: only paid rsvpvault upgrade sessions activate", () => {
  const session = (type: string, meta: Record<string, string>, payment_status = "paid") => ({
    type,
    data: { object: { id: "cs_1", payment_status, payment_intent: "pi_1", amount_total: 999, metadata: meta } },
  });
  const ours = { app: "rsvpvault", kind: "upgrade", upgrade_kind: "event_upgrade", entitlement_id: "ent_1" };
  assert.deepEqual(routeUpgradeEvent(session("checkout.session.completed", ours)), {
    kind: "upgrade_paid",
    entitlementId: "ent_1",
    sessionId: "cs_1",
    paymentIntent: "pi_1",
    amountTotal: 999,
  });
  assert.equal(routeUpgradeEvent(session("checkout.session.completed", ours, "unpaid")).kind, "none");
  assert.equal(routeUpgradeEvent(session("checkout.session.expired", ours)).kind, "upgrade_expired");
  assert.equal(routeUpgradeEvent(session("checkout.session.completed", { ...ours, app: "advault" })).kind, "none");
  assert.equal(routeUpgradeEvent(session("checkout.session.completed", { ...ours, kind: "video_invite" })).kind, "none");
});

test("pending -> active only once, and only for the right amount", () => {
  assert.equal(decideUpgradePaid({ status: "pending", amountCents: 999 }, 999), "activate");
  assert.equal(decideUpgradePaid({ status: "pending", amountCents: 50 }, null), "activate");
  assert.equal(decideUpgradePaid({ status: "active", amountCents: 999 }, 999), "already");
  assert.equal(decideUpgradePaid({ status: "pending", amountCents: 999 }, 50), "amount_mismatch");
});

test("return path after Checkout stays on the dashboard", () => {
  assert.equal(safeReturnPath("/dashboard/quick", "/dashboard"), "/dashboard/quick");
  assert.equal(safeReturnPath("/dashboard/panda-video", "/dashboard"), "/dashboard/panda-video");
  assert.equal(safeReturnPath("https://evil.example", "/dashboard"), "/dashboard");
  assert.equal(safeReturnPath("//evil.example/dashboard", "/dashboard"), "/dashboard");
  assert.equal(safeReturnPath("/dashboard//evil", "/dashboard"), "/dashboard");
  assert.equal(safeReturnPath(null, "/dashboard"), "/dashboard");
});
