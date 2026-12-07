import { describe, expect, it } from "vitest";
import { formatAddress, normalizeUsAddress, stateCode } from "./mailingAddress";

const good = { addressLine1: " 1  Main St", city: "Springfield", region: "il", postalCode: "627011234" };

describe("normalizeUsAddress", () => {
  it("tidies a complete address", () => {
    expect(normalizeUsAddress(good)).toEqual({
      ok: true,
      address: { addressLine1: "1 Main St", addressLine2: null, city: "Springfield", region: "IL", postalCode: "62701-1234", country: "US" },
    });
  });

  it("blank is no address; partial or wrong is a problem", () => {
    expect(normalizeUsAddress({})).toEqual({ ok: true, address: null });
    expect(normalizeUsAddress({ city: "X" })).toEqual({ ok: false, error: "address_incomplete" });
    expect(normalizeUsAddress({ ...good, region: "ZZ" })).toEqual({ ok: false, error: "invalid_state" });
    expect(normalizeUsAddress({ ...good, postalCode: "1234" })).toEqual({ ok: false, error: "invalid_zip" });
    expect(normalizeUsAddress({ ...good, country: "India" })).toEqual({ ok: false, error: "unsupported_country" });
  });

  it("accepts full state names and US spellings of the country", () => {
    const r = normalizeUsAddress({ ...good, region: "New York", country: "United States" });
    expect(r.ok && r.address?.region).toBe("NY");
    expect(stateCode("district of columbia")).toBe("DC");
    expect(stateCode("Narnia")).toBeNull();
  });
});

it("formatAddress", () => {
  expect(formatAddress({ ...good, region: "IL", postalCode: "62701" })).toBe("1 Main St, Springfield, IL 62701");
  expect(formatAddress({})).toBe("");
});
