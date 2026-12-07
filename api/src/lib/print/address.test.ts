import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addressFieldsSchema,
  fromBody,
  guestAddressColumns,
  isBlankAddress,
  isCompleteAddress,
  mentionsAddress,
  normalizeUsAddress,
} from "./address.js";
import { z } from "zod";

const good = { line1: " 1  Main St ", line2: "", city: "Springfield ", region: "il", postalCode: "62701" };

test("normalizeUsAddress tidies a good address and defaults to US", () => {
  const r = normalizeUsAddress(good);
  assert.deepEqual(r, {
    ok: true,
    address: { line1: "1 Main St", line2: null, city: "Springfield", region: "IL", postalCode: "62701", country: "US" },
  });
});

test("9-digit ZIP is written with a dash, with or without one on the way in", () => {
  for (const zip of ["627011234", "62701-1234", " 62701-1234 "]) {
    const r = normalizeUsAddress({ ...good, postalCode: zip });
    assert.ok(r.ok && r.address);
    if (r.ok && r.address) assert.equal(r.address.postalCode, "62701-1234");
  }
});

test("blank address means no address", () => {
  assert.deepEqual(normalizeUsAddress({}), { ok: true, address: null });
  assert.deepEqual(normalizeUsAddress({ line1: "  ", city: null, country: "US" }), { ok: true, address: null });
  assert.equal(isBlankAddress({ line2: " " }), true);
  assert.equal(isBlankAddress({ city: "X" }), false);
});

test("partial or malformed addresses are refused with a specific error", () => {
  assert.deepEqual(normalizeUsAddress({ ...good, city: "" }), { ok: false, error: "address_incomplete" });
  assert.deepEqual(normalizeUsAddress({ line1: "1 Main St" }), { ok: false, error: "address_incomplete" });
  assert.deepEqual(normalizeUsAddress({ ...good, region: "XX" }), { ok: false, error: "invalid_state" });
  assert.deepEqual(normalizeUsAddress({ ...good, region: "Illinois" }), { ok: false, error: "invalid_state" });
  assert.deepEqual(normalizeUsAddress({ ...good, postalCode: "6270" }), { ok: false, error: "invalid_zip" });
  assert.deepEqual(normalizeUsAddress({ ...good, postalCode: "62701-12" }), { ok: false, error: "invalid_zip" });
  assert.deepEqual(normalizeUsAddress({ ...good, country: "IN" }), { ok: false, error: "unsupported_country" });
});

test("country US or USA, any case, is accepted", () => {
  for (const c of ["US", "us", "USA", null, ""]) {
    const r = normalizeUsAddress({ ...good, country: c });
    assert.ok(r.ok && r.address?.country === "US", String(c));
  }
});

test("DC, territories and military states are valid", () => {
  for (const s of ["DC", "PR", "AE"]) assert.equal(isCompleteAddress({ ...good, region: s }), true);
});

test("isCompleteAddress", () => {
  assert.equal(isCompleteAddress(good), true);
  assert.equal(isCompleteAddress(null), false);
  assert.equal(isCompleteAddress({}), false);
  assert.equal(isCompleteAddress({ ...good, postalCode: null }), false);
});

test("guestAddressColumns clears the verification on any change", () => {
  const r = normalizeUsAddress(good);
  assert.ok(r.ok);
  if (!r.ok) return;
  const cols = guestAddressColumns(r.address);
  assert.equal(cols.region, "IL");
  assert.equal(cols.addressVerifiedAt, null);
  assert.equal(cols.addressDeliverable, null);
  assert.deepEqual(guestAddressColumns(null), {
    addressLine1: null,
    addressLine2: null,
    city: null,
    region: null,
    postalCode: null,
    country: null,
    addressVerifiedAt: null,
    addressDeliverable: null,
  });
});

test("request helpers", () => {
  assert.equal(mentionsAddress({}), false);
  assert.equal(mentionsAddress({ city: null }), true);
  assert.deepEqual(fromBody({ addressLine1: "a", postalCode: "12345" }), {
    line1: "a",
    line2: undefined,
    city: undefined,
    region: undefined,
    postalCode: "12345",
    country: undefined,
  });
});

test("schema: 2-letter state, 5 or 9 digit ZIP, US only", () => {
  const s = z.object(addressFieldsSchema);
  assert.equal(s.safeParse({ region: "NY", postalCode: "10001" }).success, true);
  assert.equal(s.safeParse({ region: "", postalCode: "" }).success, true);
  assert.equal(s.safeParse({ postalCode: "10001-1234" }).success, true);
  assert.equal(s.safeParse({ region: "NYC" }).success, false);
  assert.equal(s.safeParse({ postalCode: "1000" }).success, false);
  assert.equal(s.safeParse({ country: "IN" }).success, false);
});
