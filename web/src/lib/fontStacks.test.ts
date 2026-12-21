import { describe, expect, it } from "vitest";
import { ALL_FONTS, FONT_STACKS, fontStack, fontStackFor, googleFontsHrefFor, HINDI_FONTS, hindiFontsHref } from "./fontStacks";
import { themeStyle } from "./theme";

describe("Hindi font selection", () => {
  it("every font a host can pick has a Devanagari partner", () => {
    expect(Object.keys(HINDI_FONTS).sort()).toEqual(Object.keys(FONT_STACKS).sort());
  });
  it("English text keeps exactly the stack it had, and asks for no Hindi font", () => {
    for (const f of ALL_FONTS) expect(fontStackFor(f, "Maya & Arjun’s wedding")).toBe(fontStack(f));
    expect(hindiFontsHref(ALL_FONTS, "Maya & Arjun")).toBeNull();
    expect(hindiFontsHref(["inter"], null)).toBeNull();
    expect(googleFontsHrefFor(["playfair"])).not.toContain("Devanagari");
  });
  it("Hindi text gets the partner right after the chosen font", () => {
    expect(fontStackFor("playfair", "शुभ विवाह")).toBe("'Playfair Display', 'Noto Serif Devanagari', ui-serif, Georgia, serif");
    expect(fontStackFor("inter", "Priya की शादी")).toContain("'Inter', 'Noto Sans Devanagari'");
    expect(fontStackFor("poppins", "शुभ")).toBe(fontStack("poppins"));
  });
  it("asks Google once per family", () => {
    expect(hindiFontsHref(["playfair", "lora", "great-vibes"], "शुभ")).toBe(
      "https://fonts.googleapis.com/css2?family=Noto+Serif+Devanagari:wght@400;500;600&family=Amita:wght@400;700&display=swap",
    );
  });
  it("never puts the host's words in the address", () => {
    expect(decodeURIComponent(hindiFontsHref(ALL_FONTS, "गुप्त नाम") ?? "")).not.toMatch(/[ऀ-ॿ]/);
  });
  it("themes the guest page the same way", () => {
    const theme = { palette: {}, fonts: { heading: "playfair", body: "inter" } } as unknown as Parameters<typeof themeStyle>[0];
    const font = (words?: string) => (themeStyle(theme, words) as Record<string, string>)["--ev-font-heading"];
    expect(font("Maya's party")).toBe(fontStack("playfair"));
    expect(font("शुभ विवाह")).toContain("Noto Serif Devanagari");
  });
});
