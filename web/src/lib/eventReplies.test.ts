import { describe, expect, it } from "vitest";
import { buildNudgeMessage, filterReplies, nudgeTargets, replyCounts, sortForReplies, type ReplyGuest } from "./eventReplies";

const g = (name: string, rsvpStatus: ReplyGuest["rsvpStatus"], extra: Partial<ReplyGuest> = {}): ReplyGuest => ({
  name,
  email: null,
  phone: null,
  rsvpStatus,
  plusOnes: 0,
  ...extra,
});

const list: ReplyGuest[] = [
  g("Meera Iyer", "attending", { plusOnes: 2, email: "meera@example.com" }),
  g("Sanjay Rao", "attending"),
  g("José Ortiz", "maybe", { phone: "+1 (415) 555-0134" }),
  g("Asha Patel", "declined"),
  g("Ravi Kumar", "pending", { phone: "+91 98765 43210" }),
  g("Lena Fox", "pending"),
  g("Tom Wait", "waitlisted", { plusOnes: 1 }),
];

describe("replyCounts", () => {
  it("counts each answer and the headcount with plus-ones", () => {
    expect(replyCounts(list)).toEqual({ coming: 2, maybe: 1, cant: 1, noReply: 2, waitlisted: 1, headcount: 4, total: 7 });
  });
  it("never counts waitlisted plus-ones, and survives an empty list", () => {
    expect(replyCounts([g("A", "waitlisted", { plusOnes: 3 })]).headcount).toBe(0);
    expect(replyCounts([])).toEqual({ coming: 0, maybe: 0, cant: 0, noReply: 0, waitlisted: 0, headcount: 0, total: 0 });
  });
  it("ignores a negative plus-one count", () => {
    expect(replyCounts([g("A", "attending", { plusOnes: -1 })]).headcount).toBe(1);
  });
});

describe("filterReplies", () => {
  it("filters by answer", () => {
    expect(filterReplies(list, "attending", "").map((x) => x.name)).toEqual(["Meera Iyer", "Sanjay Rao"]);
    expect(filterReplies(list, "pending", "")).toHaveLength(2);
    expect(filterReplies(list, "all", "")).toHaveLength(7);
  });
  it("searches name, email and phone digits, ignoring case and accents", () => {
    expect(filterReplies(list, "all", "jose").map((x) => x.name)).toEqual(["José Ortiz"]);
    expect(filterReplies(list, "all", "MEERA@").map((x) => x.name)).toEqual(["Meera Iyer"]);
    expect(filterReplies(list, "all", "98765").map((x) => x.name)).toEqual(["Ravi Kumar"]);
    expect(filterReplies(list, "all", "  ")).toHaveLength(7);
  });
  it("combines the chip and the search", () => {
    expect(filterReplies(list, "declined", "meera")).toEqual([]);
    expect(filterReplies(list, "pending", "lena").map((x) => x.name)).toEqual(["Lena Fox"]);
  });
  it("does not match phones on one or two digits", () => {
    expect(filterReplies(list, "all", "4")).toEqual([]);
  });
});

describe("nudgeTargets", () => {
  it("is only the guests who haven't answered", () => {
    expect(nudgeTargets(list).map((x) => x.name)).toEqual(["Ravi Kumar", "Lena Fox"]);
  });
});

describe("buildNudgeMessage", () => {
  it("greets by name and carries the guest's link", () => {
    const m = buildNudgeMessage({ title: "Asha's 30th", url: "https://x/e/s?t=1", guestName: "Ravi" });
    expect(m.startsWith("Hi Ravi! ")).toBe(true);
    expect(m).toContain("Asha's 30th");
    expect(m.endsWith("https://x/e/s?t=1")).toBe(true);
  });
  it("works without a name", () => {
    expect(buildNudgeMessage({ title: "T", url: "u" }).startsWith("Hi! ")).toBe(true);
  });
});

describe("sortForReplies", () => {
  it("puts the latest replies first and keeps the rest in list order", () => {
    const rows = [
      { n: "a", respondedAt: null },
      { n: "b", respondedAt: "2026-12-01T10:00:00Z" },
      { n: "c", respondedAt: null },
      { n: "d", respondedAt: "2026-12-03T10:00:00Z" },
      { n: "e", respondedAt: "2026-12-02T10:00:00Z" },
    ];
    expect(sortForReplies(rows).map((r) => r.n)).toEqual(["d", "e", "b", "a", "c"]);
  });
  it("does not change the input", () => {
    const rows = [{ respondedAt: null }, { respondedAt: "2026-12-01T10:00:00Z" }];
    sortForReplies(rows);
    expect(rows[0].respondedAt).toBeNull();
  });
});
