import { describe, expect, it } from "vitest";
import { BUSINESS_CARD_STYLE, businessCardLines, shippingDaysText, shipToComplete } from "./businessCard";

const card = {
  name: " Prachi  Bhatnagar ",
  title: "Co-founder",
  company: "3PandaLabs",
  email: "3Pandas@3pandalabs.com",
  phone: "",
  website: "https://3pandalabs.com/",
  addressLine: "",
  template: "classic" as const,
};

describe("business card preview", () => {
  it("lays out the same lines as the API: blanks off, website cleaned", () => {
    expect(businessCardLines(card)).toEqual({
      front: { name: "Prachi Bhatnagar", title: "Co-founder", company: "3PandaLabs", contacts: ["3pandas@3pandalabs.com", "3pandalabs.com"] },
      back: { company: "3PandaLabs", website: "3pandalabs.com" },
    });
  });

  it("has a style for every template", () => {
    for (const t of ["classic", "bold", "minimal"] as const) {
      expect(BUSINESS_CARD_STYLE[t].front.bg).toMatch(/^#[0-9a-f]{6}$/);
      expect(BUSINESS_CARD_STYLE[t].back.bg).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("shipping days and address completeness", () => {
    expect(shippingDaysText(6, 7)).toBe("6 to 7 business days");
    expect(shippingDaysText(1, 1)).toBe("1 business day");
    const a = { name: "Prachi", addressLine1: "1 Main St", city: "New York", region: "NY", postalCode: "10001" };
    expect(shipToComplete(a)).toBe(true);
    expect(shipToComplete({ ...a, region: "New York" })).toBe(false);
    expect(shipToComplete({ ...a, postalCode: "1000" })).toBe(false);
    expect(shipToComplete({ ...a, city: " " })).toBe(false);
  });
});
