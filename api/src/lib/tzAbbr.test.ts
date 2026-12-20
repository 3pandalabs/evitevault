import { test } from "node:test";
import assert from "node:assert/strict";
import { timeZoneAbbr } from "./tzAbbr.js";

const winter = new Date("2027-01-15T18:00:00Z");
const summer = new Date("2027-07-15T18:00:00Z");

test("IST for India, EST/EDT for New York, BST for London summer", () => {
  assert.equal(timeZoneAbbr(winter, "Asia/Kolkata"), "IST");
  assert.equal(timeZoneAbbr(winter, "America/New_York"), "EST");
  assert.equal(timeZoneAbbr(summer, "America/New_York"), "EDT");
  assert.equal(timeZoneAbbr(summer, "Europe/London"), "BST");
  assert.equal(timeZoneAbbr(winter, "Australia/Sydney"), "AEDT");
});
