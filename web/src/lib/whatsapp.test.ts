import { describe, expect, it } from "vitest";
import { whatsappNumber, whatsappUrl } from "./whatsapp";

describe("whatsappNumber", () => {
  it("keeps numbers that already carry a country code", () => {
    expect(whatsappNumber("+1 (212) 555-0100")).toBe("12125550100");
    expect(whatsappNumber("+91 98765 43210")).toBe("919876543210");
    expect(whatsappNumber("+91 98765 43210", "US")).toBe("919876543210");
  });
  it("US: a bare 10-digit number still opens the contact picker", () => {
    expect(whatsappNumber("212-555-0100")).toBeNull();
    expect(whatsappNumber("9175550100")).toBeNull();
    expect(whatsappNumber("9175550100", "US")).toBeNull();
  });
  it("India host: a bare 10-digit mobile (6-9) gets 91", () => {
    expect(whatsappNumber("98765 43210", "IN")).toBe("919876543210");
    expect(whatsappNumber("6123456789", "IN")).toBe("916123456789");
  });
  it("India host: a 10-digit number not starting 6-9 is not a mobile", () => {
    expect(whatsappNumber("2212345678", "IN")).toBeNull();
    expect(whatsappNumber("98765", "IN")).toBeNull();
  });
  it("clearly Indian (0 + mobile) gets 91 whatever the market", () => {
    expect(whatsappNumber("098765 43210")).toBe("919876543210");
    expect(whatsappNumber("09876543210", "US")).toBe("919876543210");
  });
  it("empty input", () => {
    expect(whatsappNumber(null)).toBeNull();
    expect(whatsappNumber("")).toBeNull();
  });
  it("builds the wa.me link", () => {
    expect(whatsappUrl("hi there", "9876543210", "IN")).toBe("https://wa.me/919876543210?text=hi%20there");
    expect(whatsappUrl("hi", "9876543210")).toBe("https://wa.me/?text=hi");
  });
});
