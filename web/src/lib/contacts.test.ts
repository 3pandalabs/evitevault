import { describe, expect, it } from "vitest";
import { addedSummary, importRowsToContacts, searchContacts } from "./contacts";
import { buildImport } from "./guestImport";

describe("importRowsToContacts", () => {
  it("maps a Google Contacts export with an address, and keeps people without one", () => {
    const csv = [
      "First Name,Last Name,E-mail 1 - Value,Address 1 - Street,Address 1 - City,Address 1 - Region,Address 1 - Postal Code,Address 1 - Country",
      "Meera,Iyer,meera@x.com,1 Main St,Austin,Texas,78701,US",
      "Sam,Lee,,,,,,",
      "Bad,Zip,,2 Main St,Austin,TX,123,US",
    ].join("\n");
    const out = importRowsToContacts(buildImport(csv).rows);
    expect(out).toEqual([
      {
        name: "Meera Iyer",
        email: "meera@x.com",
        addressLine1: "1 Main St",
        addressLine2: null,
        city: "Austin",
        region: "TX",
        postalCode: "78701",
        country: "US",
      },
      { name: "Sam Lee", email: null },
      // A bad address drops the address, never the person.
      { name: "Bad Zip", email: null },
    ]);
  });
});

describe("searchContacts", () => {
  const list = [
    { name: "Meera Iyer", email: "meera@x.com", city: "Austin", region: "TX", postalCode: "78701" },
    { name: "Sam Lee", email: null, city: null, region: null, postalCode: null },
  ];
  it("matches name, email, city, state or ZIP, case-insensitively", () => {
    expect(searchContacts(list, "")).toHaveLength(2);
    expect(searchContacts(list, "austin").map((c) => c.name)).toEqual(["Meera Iyer"]);
    expect(searchContacts(list, "LEE").map((c) => c.name)).toEqual(["Sam Lee"]);
    expect(searchContacts(list, "787").map((c) => c.name)).toEqual(["Meera Iyer"]);
    expect(searchContacts(list, "zzz")).toEqual([]);
  });
});

describe("addedSummary", () => {
  it("says what was added and skipped", () => {
    expect(addedSummary({ added: 1, skipped: 0, overLimit: 0 })).toBe("Added 1 contact.");
    expect(addedSummary({ added: 3, skipped: 2, overLimit: 1 })).toBe(
      "Added 3 contacts, skipped 2 (already in your contacts or incomplete), 1 over the address book limit.",
    );
  });
});
