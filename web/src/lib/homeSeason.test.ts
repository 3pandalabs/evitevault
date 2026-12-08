import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { festiveSet, homeSeason, type HomeSeason } from "./homeSeason";

// Local dates (month is 1-based here for readability).
const on = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);

describe("homeSeason", () => {
  it("is winter from Nov 15 through Jan 7", () => {
    for (const d of [on(2026, 11, 15), on(2026, 12, 1), on(2026, 12, 25), on(2026, 12, 31), on(2027, 1, 1), on(2027, 1, 7)]) {
      expect(homeSeason(d)).toBe("winter");
    }
  });

  it("is everyday just outside the window", () => {
    expect(homeSeason(on(2026, 11, 14))).toBe("everyday");
    expect(homeSeason(on(2027, 1, 8))).toBe("everyday");
    expect(homeSeason(new Date(2027, 0, 8, 0, 0, 1))).toBe("everyday");
    expect(homeSeason(new Date(2026, 10, 14, 23, 59, 59))).toBe("everyday");
  });

  it("is everyday the rest of the year", () => {
    for (const m of [2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      expect(homeSeason(on(2027, m, 15))).toBe("everyday");
    }
  });
});

describe("festiveSet", () => {
  const seasons: HomeSeason[] = ["winter", "everyday"];
  const pub = join(__dirname, "../../public");

  it("winter has the holiday festivals plus all-year ones", () => {
    const labels = festiveSet("winter").cards.map((c) => c.label);
    for (const l of ["Christmas", "Hanukkah", "Kwanzaa", "Happy Holidays", "New Year", "Diwali", "Holi", "Eid"]) {
      expect(labels).toContain(l);
    }
    const allYear = festiveSet("winter").cards.filter((c) => c.allYear).map((c) => c.label);
    expect(allYear).toEqual(["Diwali", "Holi", "Eid"]);
  });

  it("everyday has no winter festivals and no all-year badges", () => {
    const cards = festiveSet("everyday").cards;
    expect(cards.map((c) => c.label)).not.toContain("Christmas");
    expect(cards.some((c) => c.allYear)).toBe(false);
  });

  it("uses only our own local media, and every file exists", () => {
    for (const s of seasons) {
      const set = festiveSet(s);
      const paths = [set.video.src, set.video.poster, ...set.cards.flatMap((c) => (c.img ? [c.img] : []))];
      for (const p of paths) {
        expect(p.startsWith("/video-invites/") || p.startsWith("/festival-cards/") || p.startsWith("/animated-bg/")).toBe(true);
        expect(existsSync(join(pub, p)), p).toBe(true);
      }
      // A card without a still must still have a look.
      for (const c of set.cards) if (!c.img) expect(c.tone).toBeTruthy();
    }
  });

  it("links only to the greeting makers", () => {
    for (const s of seasons) {
      const set = festiveSet(s);
      for (const h of [set.cta.href, set.secondary.href, ...set.cards.map((c) => c.href)]) {
        expect(["/dashboard/quick", "/dashboard/greetings/new"]).toContain(h);
      }
    }
  });

  it("advertises nothing that isn't public", () => {
    const text = JSON.stringify(festiveSet("winter")) + JSON.stringify(festiveSet("everyday"));
    expect(text).not.toMatch(/\$|price|print|mail(ed|ing)|cash|gift card|upgrade|premium/i);
  });
});
