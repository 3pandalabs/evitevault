import { describe, expect, it } from "vitest";
import { DRAFT_KEEP_MS, finishPath, isTryKind, parseGreetingDraft, parseQuickDraft, tryPath } from "./tryDraft";

const NOW = 1_800_000_000_000;

describe("try-before-signup drafts", () => {
  it("reads a fresh greeting draft and refuses junk", () => {
    const draft = { v: 1, input: { title: "Happy holidays", templateId: "t1" }, hasPhoto: true, savedAt: NOW - 1000 };
    expect(parseGreetingDraft(JSON.stringify(draft), NOW)).toEqual(draft);
    expect(parseGreetingDraft(null, NOW)).toBeNull();
    expect(parseGreetingDraft("not json", NOW)).toBeNull();
    expect(parseGreetingDraft("[1,2]", NOW)).toBeNull();
    expect(parseGreetingDraft(JSON.stringify({ ...draft, v: 2 }), NOW)).toBeNull();
    expect(parseGreetingDraft(JSON.stringify({ ...draft, input: { title: 5 } }), NOW)).toBeNull();
    expect(parseGreetingDraft(JSON.stringify({ ...draft, hasPhoto: "yes" }), NOW)?.hasPhoto).toBe(false);
  });

  it("drops a draft older than the keep window", () => {
    const old = { v: 1, input: { title: "x" }, hasPhoto: false, savedAt: NOW - DRAFT_KEEP_MS - 1 };
    expect(parseGreetingDraft(JSON.stringify(old), NOW)).toBeNull();
    const future = { ...old, savedAt: NOW + 10 * 60_000 };
    expect(parseGreetingDraft(JSON.stringify(future), NOW)).toBeNull();
  });

  it("reads a quick share draft with defaults for missing text", () => {
    const d = parseQuickDraft(JSON.stringify({ v: 1, category: "festival", ideaId: "diwali", savedAt: NOW }), NOW);
    expect(d).toEqual({
      v: 1,
      category: "festival",
      ideaId: "diwali",
      title: "",
      message: "",
      fromName: "",
      custom: false,
      hindi: false,
      savedAt: NOW,
    });
    expect(parseQuickDraft(JSON.stringify({ v: 1, savedAt: NOW }), NOW)).toBeNull();
  });

  it("knows its kinds and paths", () => {
    expect(isTryKind("greeting")).toBe(true);
    expect(isTryKind("holiday")).toBe(true);
    expect(isTryKind("quick")).toBe(true);
    expect(isTryKind("admin")).toBe(false);
    expect(isTryKind(null)).toBe(false);
    expect(finishPath("holiday")).toBe("/dashboard/finish-draft?kind=holiday");
    expect(tryPath("holiday")).toBe("/try/greeting?holiday=1");
    expect(tryPath("quick")).toBe("/try/quick");
  });
});
