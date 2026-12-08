import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPrintEmail } from "../emails/print.js";
import {
  contactKey,
  contactOrderItems,
  contactsFromGuests,
  contactView,
  normalizeContact,
  prepareContacts,
  splitContacts,
} from "./contacts.js";
import { printOrderLinks } from "./orderPolicy.js";
import { printOrderLabel, summarizeHoliday } from "./report.js";

const home = { addressLine1: " 1  Main St ", city: "Austin", region: "tx", postalCode: "78701" };

test("normalizeContact: name required, email checked, address all-or-nothing", () => {
  assert.deepEqual(normalizeContact({ name: "  " }), { ok: false, error: "name_required" });
  assert.deepEqual(normalizeContact({ name: "Ann", email: "nope" }), { ok: false, error: "bad_email" });
  assert.deepEqual(normalizeContact({ name: "Ann", addressLine1: "1 Main St" }), { ok: false, error: "address_incomplete" });
  assert.deepEqual(normalizeContact({ name: "Ann", ...home, region: "ZZ" }), { ok: false, error: "invalid_state" });
  assert.deepEqual(normalizeContact({ name: "Ann", ...home, country: "IN" }), { ok: false, error: "unsupported_country" });

  const noAddress = normalizeContact({ name: " Ann  Lee ", email: " Ann@X.com " });
  assert.ok(noAddress.ok);
  assert.equal(noAddress.value.name, "Ann Lee");
  assert.equal(noAddress.value.email, "ann@x.com");
  assert.equal(noAddress.value.addressLine1, null);
  assert.equal(noAddress.value.country, null);

  const full = normalizeContact({ name: "Ann", ...home });
  assert.ok(full.ok);
  assert.equal(full.value.addressLine1, "1 Main St");
  assert.equal(full.value.region, "TX");
  assert.equal(full.value.country, "US");
  // Any saved address starts unverified.
  assert.equal(full.value.addressVerifiedAt, null);
  assert.equal(full.value.addressDeliverable, null);
});

test("prepareContacts: dedupes by case-insensitive name + ZIP, against the book and the batch", () => {
  const r = prepareContacts(
    [
      { name: "Ann", ...home },
      { name: "ANN", ...home }, // same person, same ZIP
      { name: "Ann", ...home, postalCode: "10001", city: "New York", region: "NY" }, // another Ann
      { name: "Bob" },
      { name: "bob" }, // no ZIP both times
      { name: "" },
      { name: "Cy", ...home },
    ],
    [{ name: "cy", postalCode: "78701" }],
  );
  assert.deepEqual(
    r.rows.map((x) => `${x.name}|${x.postalCode}`),
    ["Ann|78701", "Ann|10001", "Bob|null"],
  );
  assert.deepEqual(r.skipped, [
    { index: 1, reason: "duplicate" },
    { index: 4, reason: "duplicate" },
    { index: 5, reason: "name_required" },
    { index: 6, reason: "duplicate" },
  ]);
  assert.equal(contactKey("Ann", null), "ann|");
});

test("contactsFromGuests: only guests with a complete US address, email kept", () => {
  const base = { email: null, addressLine1: null, addressLine2: null, city: null, region: null, postalCode: null, country: null };
  const out = contactsFromGuests([
    { ...base, name: "Has", email: "h@x.com", addressLine1: "1 Main St", city: "Austin", region: "TX", postalCode: "78701", country: "US" },
    { ...base, name: "None" },
    { ...base, name: "Half", addressLine1: "2 Main St" },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].name, "Has");
  assert.equal(out[0].email, "h@x.com");
  assert.equal(out[0].postalCode, "78701");
});

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id.toUpperCase(),
  addressLine1: "1 Main St",
  addressLine2: null,
  city: "Austin",
  region: "TX",
  postalCode: "78701",
  country: "US",
  addressDeliverable: null as boolean | null,
  ...extra,
});

test("splitContacts: ready / missing / undeliverable, narrowed to the picked ids", () => {
  const rows = [row("a"), row("b", { addressLine1: null }), row("c", { addressDeliverable: false }), row("d", { addressDeliverable: true })];
  const all = splitContacts(rows);
  assert.deepEqual(all.ready.map((r) => r.id), ["a", "d"]);
  assert.deepEqual(all.missing.map((r) => r.id), ["b"]);
  assert.deepEqual(all.undeliverable.map((r) => r.id), ["c"]);
  assert.equal(all.ready[1].verified, true);
  const picked = splitContacts(rows, ["d", "b"]);
  assert.deepEqual(picked.ready.map((r) => r.id), ["d"]);
  assert.deepEqual(picked.missing.map((r) => r.id), ["b"]);
});

test("contactOrderItems: one snapshot per contact, contact id set, guest id null", () => {
  const { ready } = splitContacts([row("a"), row("b", { addressLine2: "Apt 2" })]);
  const items = contactOrderItems("order-1", ready);
  assert.equal(items.length, 2);
  assert.deepEqual(items[1], {
    orderId: "order-1",
    contactId: "b",
    guestId: null,
    name: "B",
    line1: "1 Main St",
    line2: "Apt 2",
    city: "Austin",
    region: "TX",
    postalCode: "78701",
    country: "US",
  });
});

test("contactView: owner view, no country without an address", () => {
  const now = new Date();
  const v = contactView({ ...row("a", { addressLine1: null, city: null }), email: null, addressVerifiedAt: null, createdAt: now, updatedAt: now });
  assert.equal(v.hasAddress, false);
  assert.equal(v.country, null);
});

test("printOrderLinks: event orders link to the event, holiday orders to the greeting", () => {
  const o = "https://rsvpvault.3pandalabs.com";
  assert.deepEqual(printOrderLinks({ id: "o1", source: "event", eventId: "e1", greetingId: null }, o), {
    orderUrl: `${o}/dashboard/events/e1?tab=invitation#print`,
    audience: "guests",
  });
  assert.deepEqual(printOrderLinks({ id: "o1", source: "greeting", eventId: null, greetingId: "g1" }, o), {
    orderUrl: `${o}/dashboard/greetings/g1/print?order=o1`,
    audience: "contacts",
  });
  assert.equal(printOrderLinks({ id: "o1", source: "greeting", eventId: null, greetingId: null }, o).orderUrl, `${o}/dashboard/greetings`);
});

test("print emails say contacts for holiday cards", () => {
  const base = {
    to: "h@x.com",
    eventTitle: "Happy New Year",
    mode: "mail_to_guests" as const,
    quantity: 3,
    totalCents: 747,
    sendDate: "2026-12-14",
    orderUrl: "https://x/o",
  };
  assert.match(buildPrintEmail({ ...base, kind: "confirmed", audience: "contacts" }).text, /mailed to your contacts/);
  assert.match(buildPrintEmail({ ...base, kind: "shipped", audience: "contacts" }).text, /each contact's card on your order page/);
  assert.match(buildPrintEmail({ ...base, kind: "confirmed" }).text, /mailed to your guests/);
});

test("summarizeHoliday + printOrderLabel: holiday cards reported on their own", () => {
  const h = summarizeHoliday({ orders: 2, cards: 30, retailCents: 7470, costedRetailCents: 7470, costCents: 3090 }, 29880);
  assert.equal(h.marginCents, 4380);
  assert.equal(h.shareOfRetail, 0.25);
  assert.equal(summarizeHoliday({ orders: 0, cards: 0, retailCents: 0, costedRetailCents: 0, costCents: 0 }, 0).shareOfRetail, null);
  assert.equal(printOrderLabel("greeting", null, "New Year"), "Holiday cards: New Year");
  assert.equal(printOrderLabel("greeting", null, null), "Holiday cards");
  assert.equal(printOrderLabel("event", "Ann's 40th", null), "Ann's 40th");
});
