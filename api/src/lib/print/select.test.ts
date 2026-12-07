import { test } from "node:test";
import assert from "node:assert/strict";
import { printVisibleTo, providerEnabled, selectProvider } from "./select.js";

const host = { realAdmin: false, adminTestHost: false };
const admin = { realAdmin: true, adminTestHost: false };
const testHost = { realAdmin: false, adminTestHost: true };
const allOn = { PRINT_US: "on", PRINT_PROVIDER_LOB: "on", PRINT_PROVIDER_GELATO: "on" };

test("US mail_to_guests -> lob, ship_to_host -> gelato", () => {
  assert.deepEqual(selectProvider({ country: "US", deliveryMode: "mail_to_guests", viewer: host, env: allOn }), { ok: true, provider: "lob" });
  assert.deepEqual(selectProvider({ country: "us", deliveryMode: "ship_to_host", viewer: host, env: allOn }), { ok: true, provider: "gelato" });
});

test("other countries are unsupported (India out for now)", () => {
  for (const country of ["IN", "GB", "CA", ""]) {
    assert.deepEqual(selectProvider({ country, deliveryMode: "mail_to_guests", viewer: admin, env: allOn }), {
      ok: false,
      reason: "unsupported_country",
    });
  }
});

test("PRINT_US off (default) / admins / on", () => {
  const base = { country: "US", deliveryMode: "mail_to_guests" as const };
  const offEnv = { PRINT_PROVIDER_LOB: "on" };
  assert.deepEqual(selectProvider({ ...base, viewer: admin, env: offEnv }), { ok: false, reason: "feature_off" });
  assert.deepEqual(selectProvider({ ...base, viewer: admin, env: { ...offEnv, PRINT_US: "yes" } }), { ok: false, reason: "feature_off" });
  const admins = { ...offEnv, PRINT_US: "admins" };
  assert.deepEqual(selectProvider({ ...base, viewer: host, env: admins }), { ok: false, reason: "feature_off" });
  assert.equal(selectProvider({ ...base, viewer: admin, env: admins }).ok, true);
  assert.equal(selectProvider({ ...base, viewer: testHost, env: admins }).ok, true);
  assert.equal(selectProvider({ ...base, viewer: host, env: { ...offEnv, PRINT_US: " ON " } }).ok, true);
});

test("a provider switched off (or unset) is refused even with PRINT_US on", () => {
  assert.deepEqual(selectProvider({ country: "US", deliveryMode: "mail_to_guests", viewer: host, env: { PRINT_US: "on", PRINT_PROVIDER_GELATO: "on" } }), {
    ok: false,
    reason: "provider_off",
  });
  assert.deepEqual(
    selectProvider({ country: "US", deliveryMode: "ship_to_host", viewer: host, env: { ...allOn, PRINT_PROVIDER_GELATO: "off" } }),
    { ok: false, reason: "provider_off" },
  );
  assert.equal(providerEnabled("lob", { PRINT_PROVIDER_LOB: "on" }), true);
  assert.equal(providerEnabled("lob", {}), false);
});

test("printVisibleTo follows the country flag", () => {
  assert.equal(printVisibleTo("US", host, { PRINT_US: "on" }), true);
  assert.equal(printVisibleTo("US", host, {}), false);
  assert.equal(printVisibleTo("IN", admin, { PRINT_US: "on" }), false);
});
