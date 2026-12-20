import { test } from "node:test";
import assert from "node:assert/strict";
import { asMarket, freeOnlyMarket, marketFromCountry, parseMarket, paymentsVisible } from "./policy.js";

test("only India is free-only", () => {
  assert.equal(freeOnlyMarket("IN"), true);
  assert.equal(freeOnlyMarket("in"), true);
  assert.equal(freeOnlyMarket("US"), false);
  assert.equal(freeOnlyMarket(null), false);
  assert.equal(freeOnlyMarket(undefined), false);
  assert.equal(freeOnlyMarket("GB"), false);
});

test("sign-up country: IN -> IN, everything else -> US", () => {
  assert.equal(marketFromCountry("IN"), "IN");
  assert.equal(marketFromCountry(" in "), "IN");
  assert.equal(marketFromCountry(["IN"]), "IN");
  assert.equal(marketFromCountry("US"), "US");
  assert.equal(marketFromCountry("GB"), "US");
  assert.equal(marketFromCountry("XX"), "US");
  assert.equal(marketFromCountry("T1"), "US");
  assert.equal(marketFromCountry(""), "US");
  assert.equal(marketFromCountry(undefined), "US");
});

test("parseMarket accepts only the supported list", () => {
  assert.equal(parseMarket("US"), "US");
  assert.equal(parseMarket("in"), "IN");
  assert.equal(parseMarket("GB"), null);
  assert.equal(parseMarket("USA"), null);
  assert.equal(parseMarket(1), null);
  assert.equal(asMarket("zz"), "US");
  assert.equal(asMarket(null), "US");
});

test("features.payments: never in India, else only when something paid is visible", () => {
  assert.equal(paymentsVisible("IN", { videoInvites: true, printCards: true }), false);
  assert.equal(paymentsVisible("US", { videoInvites: false, printCards: true }), true);
  assert.equal(paymentsVisible("US", { videoInvites: false, printCards: false }), false);
  assert.equal(paymentsVisible(null, { cashGifts: true }), true);
});
