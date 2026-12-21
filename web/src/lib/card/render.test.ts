import { describe, expect, it } from "vitest";
import { buildBlocks, layoutTextStack, lineMetrics, minTextFit, textMultipliers, wrapText, type CardFonts, type CardInput } from "./render";
import { DEFAULT_CARD, type CardContent } from "./spec";

// A stand-in 2D context: every glyph is 0.55em wide. Real fonts differ, but
// the layout only needs widths that grow with the font size and the text, and
// a deterministic one makes the fit assertions exact.
function fakeCtx(): CanvasRenderingContext2D {
  const ctx = {
    font: "400 10px serif",
    save() {},
    restore() {},
    measureText(text: string) {
      const px = Number(/(\d+(?:\.\d+)?)px/.exec(ctx.font)?.[1] ?? 10);
      return { width: text.length * px * 0.55 };
    },
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

const W = 1080;
const H = 1350;

const CONTENT: CardContent = {
  title: "Maya turns seven",
  hostName: "The Patel family",
  dateLine: "Saturday, March 14, 2027",
  timeLine: "4:00 PM – 7:00 PM EDT",
  locationName: "Riverside Park Pavilion, 475 Riverside Dr, New York",
  message: "Bring a swimsuit and your appetite! Cake at five.",
  url: "https://rsvpvault.3pandalabs.com/e/x",
};

function input(fonts: Partial<CardFonts> = {}, content: CardContent = CONTENT): CardInput {
  return {
    design: DEFAULT_CARD,
    palette: { bg: "#fff", surface: "#fff", text: "#111", muted: "#666", accent: "#b45309", accentText: "#fff" },
    fonts: { heading: "playfair", body: "inter", ...fonts },
    content,
    assets: { photo: null, art: null, qr: null },
  };
}

type TextBlock = { kind: "text"; lines: string[]; size: number; lineHeight: number };
const texts = (r: ReturnType<typeof layoutTextStack>) =>
  r.blocks.filter((b): b is (typeof r.blocks)[number] & TextBlock => b.kind === "text");
const titleOf = (r: ReturnType<typeof layoutTextStack>) => texts(r)[1];
const lastBodyOf = (r: ReturnType<typeof layoutTextStack>) => texts(r)[texts(r).length - 1];

// Roomy: the whole lower card. Tight: the sample event fits at 100% with a
// little to spare (it measures ~504 units), but not at 150% (~700–940).
const ROOMY = { top: 100, bottom: 1300, W, H };
const TIGHT = { top: 600, bottom: 1120, W, H };

describe("textMultipliers / minTextFit", () => {
  it("is the old single scale when the host never set a size", () => {
    expect(textMultipliers({}, 1)).toEqual({ heading: 1, body: 1, gap: 1 });
    expect(textMultipliers({}, 0.5)).toEqual({ heading: 0.7, body: 0.7, gap: 0.7 });
    expect(minTextFit({})).toBeCloseTo(0.7);
  });

  it("applies the host's scale and floors it at 70% of the design size when bigger", () => {
    expect(textMultipliers({ headingScale: 1.5 }, 1).heading).toBeCloseTo(1.5);
    expect(textMultipliers({ headingScale: 1.5 }, 0.1).heading).toBeCloseTo(0.7);
    expect(textMultipliers({ bodyScale: 0.8 }, 0.1).body).toBeCloseTo(0.56);
    expect(minTextFit({ headingScale: 1.5 })).toBeCloseTo(0.7 / 1.5);
  });

  it("clamps junk and out-of-range stored values", () => {
    expect(textMultipliers({ headingScale: 9, bodyScale: Number.NaN }, 1)).toEqual({ heading: 1.5, body: 1, gap: 1 });
  });
});

describe("layoutTextStack with text sizes", () => {
  it("the sample event fits the tight box unshrunk at 100%", () => {
    const r = layoutTextStack(fakeCtx(), input(), TIGHT, false);
    expect(r.fit).toBe(1);
    expect(r.includeMessage).toBe(true);
  });

  it("renders identically when the sizes are absent or 100%", () => {
    const a = layoutTextStack(fakeCtx(), input(), TIGHT, false);
    const b = layoutTextStack(fakeCtx(), input({ headingScale: 1, bodyScale: 1 }), TIGHT, false);
    expect(b.blocks).toEqual(a.blocks);
  });

  it("draws the title and body at the chosen size when there is room, line height scaling with it", () => {
    const base = layoutTextStack(fakeCtx(), input(), ROOMY, false);
    const big = layoutTextStack(fakeCtx(), input({ headingScale: 1.5, bodyScale: 1.25 }), ROOMY, false);
    expect(base.fit).toBe(1);
    expect(big.fit).toBe(1);
    expect(titleOf(big).size).toBeCloseTo(titleOf(base).size * 1.5);
    expect(lastBodyOf(big).size).toBeCloseTo(lastBodyOf(base).size * 1.25);
    // Line height is a multiple of the size, so the drawn line box grows too.
    expect(titleOf(big).size * titleOf(big).lineHeight).toBeCloseTo(
      titleOf(base).size * titleOf(base).lineHeight * 1.5,
    );
  });

  it("a smaller size draws smaller", () => {
    const base = layoutTextStack(fakeCtx(), input(), ROOMY, false);
    const small = layoutTextStack(fakeCtx(), input({ bodyScale: 0.7 }), ROOMY, false);
    expect(lastBodyOf(small).size).toBeCloseTo(lastBodyOf(base).size * 0.7);
  });

  it("wraps bigger body text onto more lines instead of truncating it", () => {
    const base = layoutTextStack(fakeCtx(), input(), ROOMY, false);
    const big = layoutTextStack(fakeCtx(), input({ bodyScale: 1.5 }), ROOMY, false);
    const place = (r: ReturnType<typeof layoutTextStack>) =>
      texts(r).find((b) => b.lines.join(" ").includes("Riverside"))!;
    expect(place(big).lines.length).toBeGreaterThan(place(base).lines.length);
    expect(place(big).lines.some((l) => l.endsWith("…"))).toBe(false);
  });

  it("shrinks only as far as needed to fit a full card at 150%", () => {
    for (const fonts of [{ headingScale: 1.5 }, { bodyScale: 1.5 }, { headingScale: 1.5, bodyScale: 1.5 }]) {
      const r = layoutTextStack(fakeCtx(), input(fonts), TIGHT, false);
      // Fits: nothing would need the safety clip.
      expect(r.total).toBeLessThanOrEqual(r.available);
      expect(r.fit).toBeLessThan(1);
      expect(r.includeMessage).toBe(true);
      // And not shrunk more than needed: 2% bigger type would overflow.
      const bigger = buildBlocks(fakeCtx(), input(fonts), TIGHT, r.fit * 1.02, true, false);
      const height = bigger.reduce((sum, b) => sum + (b.kind === "rule" ? 2 : b.lines.length * b.size * b.lineHeight) + b.gap, 0);
      expect(height).toBeGreaterThan(r.available);
    }
  });

  it("never goes below the floor: a 150% title on a tight card is at least the design's 70%", () => {
    const base = layoutTextStack(fakeCtx(), input(), ROOMY, false);
    const r = layoutTextStack(fakeCtx(), input({ headingScale: 1.5, bodyScale: 1.5 }), TIGHT, false);
    // The title block itself also shrinks to fit its line budget; compare
    // against the design's own minimum title size (0.03 of H) at the floor.
    expect(titleOf(r).size).toBeGreaterThanOrEqual(H * 0.03 * 0.7 - 1e-9);
    expect(lastBodyOf(r).size).toBeGreaterThanOrEqual(lastBodyOf(base).size * 0.7 - 1e-9);
  });
});

describe("Hindi on the card", () => {
  const HINDI: CardContent = { ...CONTENT, title: "शुभ विवाह", hostName: "शर्मा परिवार", locationName: "Rose Garden", message: "आप सादर आमंत्रित हैं" };

  it("draws English lines exactly as before and Hindi ones with room, no spacing and a Hindi font", () => {
    type B = TextBlock & { font: string; tracking: number };
    const blocks = (c: CardContent) => buildBlocks(fakeCtx(), input({}, c), { W, H }, 1, true, false).filter((b) => b.kind === "text") as unknown as B[];
    const english = blocks(CONTENT);
    const hindi = blocks(HINDI);
    expect(english.every((b) => !b.font.includes("Devanagari"))).toBe(true);
    expect(english[1].lineHeight).toBe(1.15);
    const title = hindi.find((b) => b.lines[0].includes("विवाह"))!;
    expect(title.font).toContain("'Playfair Display', 'Noto Serif Devanagari'");
    expect(title.lineHeight).toBe(1.5);
    expect(title.tracking).toBe(0);
    // The place and date are still English: same font, height and spacing as ever.
    const place = hindi.find((b) => b.lines[0] === "Rose Garden")!;
    expect(place.font).toBe(english.find((b) => b.lines[0].startsWith("Riverside"))!.font);
    expect(place.lineHeight).toBe(1.35);
    expect(lineMetrics("सादर आमंत्रण", 0.22, 1.2)).toEqual({ tracking: 0, lineHeight: 1.5 });
    expect(lineMetrics("You're invited", 0.22, 1.2)).toEqual({ tracking: 0.22, lineHeight: 1.2 });
  });

  // The fake context makes every code unit 5.5 wide.
  const starts = /^[\u093a-\u094f\u0900-\u0903\u200d]/;
  it("never breaks a long word or cuts a line inside a letter", () => {
    for (let width = 12; width < 90; width += 5) {
      const broken = wrapText(fakeCtx(), "श्रीमतीक्षत्रियकुंभ", width, 50);
      expect(broken.join("")).toBe("श्रीमतीक्षत्रियकुंभ");
      for (const line of broken) {
        expect(line).not.toMatch(starts);
        expect(line.endsWith("\u094d"), line).toBe(false);
      }
      const [cut] = wrapText(fakeCtx(), "क्षत्रिय श्रीमती विवाह", width, 1);
      expect(cut.endsWith("…")).toBe(true);
      expect(cut.at(-2)).not.toBe("\u094d");
    }
  });
  it("cuts an emoji family whole, and English as it always did", () => {
    expect(wrapText(fakeCtx(), "abcdefghij", 22, 5)).toEqual(["abcd", "efgh", "ij"]);
    expect(wrapText(fakeCtx(), "hello world again", 44, 1)).toEqual(["hello…"]);
    expect(wrapText(fakeCtx(), "👨‍👩‍👧👨‍👩‍👧", 50, 5)).toEqual(["👨‍👩‍👧", "👨‍👩‍👧"]);
  });
});
