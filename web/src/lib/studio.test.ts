import { describe, expect, it } from "vitest";
import { countdown, hashIndex, heroLine, initials } from "./studio";

const NY = "America/New_York";
// 2026-11-28 12:00 in New York (17:00 UTC).
const NOW = Date.UTC(2026, 10, 28, 17, 0);
const at = (iso: string) => ({ startsAt: iso, endsAt: null, timezone: NY });

describe("countdown", () => {
  it("says tonight for an evening party today", () => {
    expect(countdown(at("2026-11-29T01:00:00Z"), NOW)).toEqual({ text: "Tonight!", tone: "now" }); // 8pm NY
  });
  it("says today for an afternoon party today", () => {
    expect(countdown(at("2026-11-28T19:00:00Z"), NOW).text).toBe("Today!"); // 2pm NY
  });
  it("says tomorrow by the event's calendar, not UTC", () => {
    expect(countdown(at("2026-11-29T15:00:00Z"), NOW)).toEqual({ text: "Tomorrow!", tone: "soon" });
  });
  it("counts days, then weeks, then months", () => {
    expect(countdown(at("2026-12-07T15:00:00Z"), NOW).text).toBe("In 9 days");
    expect(countdown(at("2026-12-30T15:00:00Z"), NOW).text).toBe("In 5 weeks");
    expect(countdown(at("2027-04-01T15:00:00Z"), NOW).text).toBe("In 4 months");
  });
  it("knows when it is on and when it is over", () => {
    expect(countdown(at("2026-11-28T16:00:00Z"), NOW).text).toBe("Happening now!");
    expect(countdown(at("2026-11-20T16:00:00Z"), NOW).tone).toBe("past");
  });
  it("survives an unknown time zone", () => {
    expect(countdown({ ...at("2026-12-07T15:00:00Z"), timezone: "Nowhere/Land" }, NOW).text).toMatch(/In \d+ days/);
  });
});

describe("initials", () => {
  it("takes first and last", () => {
    expect(initials("Meera Iyer")).toBe("MI");
    expect(initials("  priya ")).toBe("P");
    expect(initials("A Very Long Name")).toBe("AN");
    expect(initials("")).toBe("?");
  });
});

describe("hashIndex", () => {
  it("is stable and in range", () => {
    expect(hashIndex("e1", 4)).toBe(hashIndex("e1", 4));
    for (const s of ["a", "bb", "event-xyz", ""]) expect(hashIndex(s, 4)).toBeLessThan(4);
  });
});

describe("heroLine", () => {
  const ev = (over: Partial<Parameters<typeof heroLine>[0]["upcoming"][number]> = {}) => ({
    id: "e1",
    title: "Leo's Party",
    startsAt: "2026-12-07T15:00:00Z",
    endsAt: null,
    timezone: NY,
    pending: 6,
    newResponses: 0,
    ...over,
  });
  it("leads with new replies", () => {
    const h = heroLine({ upcoming: [ev({ newResponses: 2 })], drafts: [], pastCount: 0, greetingsCount: 0 }, NOW);
    expect(h.line).toContain("2 new replies");
    expect(h.eventId).toBe("e1");
  });
  it("then the next party", () => {
    const h = heroLine({ upcoming: [ev()], drafts: [], pastCount: 0, greetingsCount: 0 }, NOW);
    expect(h.line).toBe("Next up: Leo's Party, in 9 days. 6 guests are still to reply.");
  });
  it("then a draft, then a nudge", () => {
    expect(heroLine({ upcoming: [], drafts: [ev()], pastCount: 0, greetingsCount: 0 }, NOW).line).toContain("still a draft");
    expect(heroLine({ upcoming: [], drafts: [], pastCount: 2, greetingsCount: 0 }, NOW).eventId).toBeUndefined();
    expect(heroLine({ upcoming: [], drafts: [], pastCount: 0, greetingsCount: 0 }, NOW).line).toContain("studio is ready");
  });
});
