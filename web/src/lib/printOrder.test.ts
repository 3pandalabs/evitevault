import { describe, expect, it } from "vitest";
import {
  defaultMailChoice,
  deliveryWindowText,
  DONT_MAIL_NOTE,
  greetingPrintBadgeText,
  dollars,
  greetingPrintBlock,
  inlineAddressProblem,
  mailedPeople,
  priceSummaryLines,
  printArtSize,
  printCardParts,
  shortDay,
  snapCardCount,
} from "./printOrder";
import type { Template } from "./api/host";
import { resolveCardDesign } from "./card/spec";

const template = {
  id: "t1",
  key: "k",
  name: "Garden",
  description: null,
  category: "party",
  animated: false,
  theme: {
    palette: { bg: "#fff", surface: "#fff", text: "#111", muted: "#666", accent: "#123456", accentText: "#fff" },
    fonts: { heading: "lora", body: "inter" },
    layout: "classic",
    art: "garden",
  },
} as Template;

const event = {
  slug: "abc",
  title: "Ana's 30th",
  startsAt: "2027-01-09T19:00:00Z",
  endsAt: null,
  timezone: "America/New_York",
  locationName: "The Loft",
  description: "  Dinner and dancing ",
  hostDisplayName: "Ana",
  themeOverrides: { palette: { accent: "#ff0000" }, art: "confetti" },
};

describe("printCardParts", () => {
  it("resolves the card like the designer: overrides over the template", () => {
    const p = printCardParts(event, template, "https://rsvpvault.3pandalabs.com");
    expect(p.palette.accent).toBe("#ff0000");
    expect(p.palette.text).toBe("#ff0000");
    expect(p.art).toBe("confetti");
    expect(p.fonts).toEqual({ heading: "lora", body: "inter" });
    expect(p.content.message).toBe("Dinner and dancing");
    expect(p.content.url).toBe("https://rsvpvault.3pandalabs.com/e/abc");
    expect(p.qrUrl).toBe(p.content.url);
  });
  it("falls back when there is no template", () => {
    const p = printCardParts({ ...event, themeOverrides: null }, null, "https://x");
    expect(p.art).toBe("plain");
    expect(p.fonts.heading).toBe("playfair");
  });
});

describe("printArtSize", () => {
  it("scales the screen raster up to the print width", () => {
    const design = resolveCardDesign(undefined, { ratio: "4:5" });
    expect(printArtSize({ width: 1080, height: 400 }, design, "print-6x9")).toEqual({ width: 1875, height: 694 });
  });
});

describe("formatting", () => {
  it("money and days", () => {
    expect(dollars(2490)).toBe("$24.90");
    expect(shortDay("2026-12-14")).toBe("Dec 14");
    expect(deliveryWindowText("2026-12-14", "2026-12-16")).toBe("Arrives Dec 14 to Dec 16");
    expect(deliveryWindowText("2026-12-14", "2026-12-14")).toBe("Arrives around Dec 14");
  });
});

describe("snapCardCount", () => {
  it("keeps ship-to-host in packs of 10, at least 10, at most 2000", () => {
    expect(snapCardCount(10, 10, 10)).toBe(10);
    expect(snapCardCount(20, 10, 10)).toBe(20);
    expect(snapCardCount(14, 10, 10)).toBe(10);
    expect(snapCardCount(15, 10, 10)).toBe(20);
    expect(snapCardCount(3, 10, 10)).toBe(10);
    expect(snapCardCount(0, 10, 10)).toBe(10);
    expect(snapCardCount(NaN, 10, 10)).toBe(10);
    expect(snapCardCount(5000, 10, 10)).toBe(2000);
  });
  it("step 1 leaves whole numbers alone", () => {
    expect(snapCardCount(7, 1, 1)).toBe(7);
  });
});

describe("greetingPrintBlock", () => {
  it("allows still cards and blocks a video background", () => {
    expect(greetingPrintBlock(null)).toBeNull();
    expect(greetingPrintBlock({})).toBeNull();
    expect(greetingPrintBlock({ animatedBg: null })).toBeNull();
    expect(greetingPrintBlock({ animatedBg: { category: "nope", slug: "nope" } })).toBeNull();
    expect(greetingPrintBlock({ animatedBg: { category: "baby", slug: "balloon" } })).toMatch(/moving background/);
  });
});

describe("mixed orders: a choice per person + cards to hand out", () => {
  const ready = [
    { id: "a", name: "Ann" },
    { id: "b", name: "Bo" },
    { id: "c", name: "Cy" },
  ];

  it("defaults everyone with a mailable address to Mail it, unless mailing is off", () => {
    expect([...defaultMailChoice(["a", "b"], true)]).toEqual(["a", "b"]);
    expect(defaultMailChoice(["a", "b"], false).size).toBe(0);
  });

  it("mails only ready people set to Mail it, in list order", () => {
    expect(mailedPeople(ready, new Set(["c", "a", "gone"])).map((p) => p.id)).toEqual(["a", "c"]);
    expect(mailedPeople(ready, new Set())).toEqual([]);
  });

  it("prices each part on its own line", () => {
    expect(
      priceSummaryLines({
        lines: [
          { mode: "mail_to_guests", quantity: 12, packs: null, unitCents: 249, packCents: null, retailCents: 2988 },
          { mode: "ship_to_host", quantity: 20, packs: 2, unitCents: 199, packCents: 1990, retailCents: 3980 },
        ],
      }),
    ).toEqual([
      { label: "12 postcards × $2.49", amount: "$29.88" },
      { label: "2 packs of 10 × $19.90", amount: "$39.80" },
    ]);
    expect(
      priceSummaryLines({ lines: [{ mode: "mail_to_guests", quantity: 1, packs: null, unitCents: 249, packCents: null, retailCents: 249 }] }),
    ).toEqual([{ label: "1 postcard × $2.49", amount: "$2.49" }]);
    expect(priceSummaryLines({})).toEqual([]);
  });

  it("an inline address must be complete (blank is not enough here)", () => {
    expect(inlineAddressProblem({ addressLine1: "", city: "", region: "", postalCode: "" })).toBe("address_incomplete");
    expect(inlineAddressProblem({ addressLine1: "1 Main St", city: "Albany", region: "NY", postalCode: "" })).toBe("address_incomplete");
    expect(inlineAddressProblem({ addressLine1: "1 Main St", city: "Albany", region: "Nowhere", postalCode: "12207" })).toBe("invalid_state");
    expect(inlineAddressProblem({ addressLine1: "1 Main St", city: "Albany", region: "NY", postalCode: "1220" })).toBe("invalid_zip");
    expect(inlineAddressProblem({ addressLine1: "1 Main St", city: "Albany", region: "new york", postalCode: "12207" })).toBeNull();
  });

  it("says don't mail means no postcard, and digital is still up to the host", () => {
    for (const note of [DONT_MAIL_NOTE.guests, DONT_MAIL_NOTE.contacts]) {
      expect(note).toMatch(/no postcard/);
      expect(note).toMatch(/never sends anything digital/);
      expect(note).toMatch(/if you want/);
    }
  });
});

describe("greetingPrintBadgeText", () => {
  it("says what was ordered and where it is", () => {
    expect(greetingPrintBadgeText({ state: "at_printer", postcards: 1, packCards: 0, orders: 1 })).toBe("1 postcard · At the printer");
    expect(greetingPrintBadgeText({ state: "on_the_way", postcards: 0, packCards: 10, orders: 1 })).toBe("10 cards to you · On the way");
    expect(greetingPrintBadgeText({ state: "preparing", postcards: 2, packCards: 10, orders: 2 })).toBe("2 postcards + 10 cards to you · Preparing (2 orders)");
  });
});
