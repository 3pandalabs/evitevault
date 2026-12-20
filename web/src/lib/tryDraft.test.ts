import { describe, expect, it } from "vitest";
import {
  DRAFT_KEEP_MS,
  finishPath,
  isTryKind,
  parseDraftOwnCard,
  parseGreetingDraft,
  parseInviteDraft,
  parseQuickDraft,
  tryPath,
} from "./tryDraft";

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

  it("reads an invitation draft and refuses one without a usable event", () => {
    const event = { title: "Diwali party", startsAt: "2026-11-08T19:00:00.000Z", timezone: "America/New_York" };
    const details = { v: 1, event, design: null, step: "details", hasPhoto: false, savedAt: NOW };
    expect(parseInviteDraft(JSON.stringify(details), NOW)).toEqual(details);

    const designed = {
      ...details,
      step: "design",
      hasPhoto: true,
      design: { themeOverrides: { art: "diyas", card: { frame: "arch" } }, description: "Come hungry" },
    };
    expect(parseInviteDraft(JSON.stringify(designed), NOW)).toEqual(designed);
    expect(parseInviteDraft(JSON.stringify({ ...designed, step: "pay" }), NOW)?.step).toBe("details");
    // The /new steps: the guest list and Send are kept, a blank list is not.
    const sending = { ...designed, step: "send", guests: "Maya, maya@example.com" };
    expect(parseInviteDraft(JSON.stringify(sending), NOW)).toEqual(sending);
    expect(parseInviteDraft(JSON.stringify({ ...designed, guests: "  " }), NOW)).not.toHaveProperty("guests");
    expect(parseInviteDraft(JSON.stringify({ ...designed, design: { description: "x" } }), NOW)?.design).toBeNull();

    expect(parseInviteDraft(JSON.stringify({ ...details, event: { ...event, startsAt: "soon" } }), NOW)).toBeNull();
    expect(parseInviteDraft(JSON.stringify({ ...details, event: { title: "x" } }), NOW)).toBeNull();
    expect(parseInviteDraft(JSON.stringify({ ...details, event: null }), NOW)).toBeNull();
  });

  it("keeps an uploaded own card's settings, filling gaps with the defaults", () => {
    const event = { title: "Diwali party", startsAt: "2026-11-08T19:00:00.000Z", timezone: "America/New_York" };
    const base = { v: 1, event, design: null, step: "design", hasPhoto: false, savedAt: NOW };
    const ownCard = { width: 1080, height: 1350, layout: "badge", corner: "top-left", showDate: true, showTime: false, showPlace: true, use: true };
    expect(parseInviteDraft(JSON.stringify({ ...base, ownCard }), NOW)?.ownCard).toEqual(ownCard);
    expect(parseInviteDraft(JSON.stringify({ ...base, ownCard: { width: 800, height: 600, layout: "huge" } }), NOW)?.ownCard).toEqual({
      width: 800,
      height: 600,
      layout: "strip",
      corner: "bottom-right",
      showDate: true,
      showTime: true,
      showPlace: true,
      use: false,
    });
    expect(parseInviteDraft(JSON.stringify({ ...base, ownCard: { width: 0, height: 600 } }), NOW)).not.toHaveProperty("ownCard");
    expect(parseDraftOwnCard("x")).toBeUndefined();
  });

  it("knows its kinds and paths", () => {
    expect(isTryKind("invite")).toBe(true);
    expect(tryPath("invite")).toBe("/new/details");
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
