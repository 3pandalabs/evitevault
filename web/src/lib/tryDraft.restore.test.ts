import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DRAFT_KEEP_MS,
  isExpiredDraft,
  mergeInviteDraft,
  parseInviteDraft,
  readDraftRaw,
  restoredDraftSavedAt,
  startOverDraft,
  writeDraft,
  type InviteDraft,
} from "./tryDraft";

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const event = { title: "Wedding", startsAt: "2027-02-14T13:00:00.000Z", timezone: "Asia/Kolkata" };

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    has: (k: string) => m.has(k),
  };
}

let local: ReturnType<typeof memoryStorage>;
let session: ReturnType<typeof memoryStorage>;

beforeEach(() => {
  local = memoryStorage();
  session = memoryStorage();
  // Node test env: no window, no IndexedDB (photo calls resolve to nothing).
  vi.stubGlobal("window", { localStorage: local, sessionStorage: session });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("invitation draft remembers the occasion", () => {
  const base = { v: 1, event, design: null, step: "design", hasPhoto: false, savedAt: NOW };

  it("restores a saved occasion", () => {
    expect(parseInviteDraft(JSON.stringify({ ...base, occasion: "wedding" }), NOW)?.occasion).toBe("wedding");
  });

  it("reads an old draft without one (no occasion, everything else intact)", () => {
    const d = parseInviteDraft(JSON.stringify(base), NOW);
    expect(d).not.toBeNull();
    expect(d).not.toHaveProperty("occasion");
    expect(d?.event.title).toBe("Wedding");
  });

  it("drops a malformed occasion rather than the draft", () => {
    const d = parseInviteDraft(JSON.stringify({ ...base, occasion: "<b>x</b>" }), NOW);
    expect(d?.event.title).toBe("Wedding");
    expect(d).not.toHaveProperty("occasion");
  });

  it("keeps the occasion when a later step saves without it", () => {
    const first = mergeInviteDraft(null, { event, occasion: "wedding", step: "design" }, NOW)!;
    expect(first.occasion).toBe("wedding");
    const later = mergeInviteDraft(first, { step: "guests", guests: "Asha 555 0100" }, NOW + 1);
    expect(later).toMatchObject({ occasion: "wedding", step: "guests", guests: "Asha 555 0100" });
    // A new pick on Details replaces it.
    expect(mergeInviteDraft(later, { event, occasion: "birthday" }, NOW + 2)?.occasion).toBe("birthday");
    // An old draft (no occasion) stays without one.
    const old = parseInviteDraft(JSON.stringify(base), NOW)!;
    expect(mergeInviteDraft(old, { step: "guests" }, NOW)).not.toHaveProperty("occasion");
    expect(mergeInviteDraft(null, { step: "guests" }, NOW)).toBeNull();
  });

  it("round-trips through storage", () => {
    const d = mergeInviteDraft(null, { event, occasion: "festival" }, Date.now())!;
    writeDraft("invite", d);
    expect(parseInviteDraft(readDraftRaw("invite"))?.occasion).toBe("festival");
  });
});

describe("try drafts expire", () => {
  it("keeps drafts about two weeks", () => {
    expect(DRAFT_KEEP_MS).toBe(14 * DAY);
  });

  it("knows an expired draft", () => {
    const at = (savedAt: number) => JSON.stringify({ v: 1, savedAt });
    expect(isExpiredDraft(at(NOW - 13 * DAY), NOW)).toBe(false);
    expect(isExpiredDraft(at(NOW - 15 * DAY), NOW)).toBe(true);
    expect(isExpiredDraft(at(NOW + DAY), NOW)).toBe(true);
    expect(isExpiredDraft("junk", NOW)).toBe(false);
    expect(isExpiredDraft(null, NOW)).toBe(false);
  });

  it("deletes an old draft when it is read", () => {
    local.setItem("rv-try-draft:greeting", JSON.stringify({ v: 1, input: { title: "Old" }, hasPhoto: false, savedAt: NOW - 20 * DAY }));
    expect(readDraftRaw("greeting", NOW)).toBeNull();
    expect(local.has("rv-try-draft:greeting")).toBe(false);
  });

  it("leaves a fresh draft alone", () => {
    const raw = JSON.stringify({ v: 1, input: { title: "New" }, hasPhoto: false, savedAt: NOW - DAY });
    local.setItem("rv-try-draft:greeting", raw);
    expect(readDraftRaw("greeting", NOW)).toBe(raw);
  });
});

describe("Continuing your saved draft / Start over", () => {
  const saved: InviteDraft = { v: 1, event, occasion: "wedding", design: null, step: "details", hasPhoto: false, savedAt: NOW - DAY };

  it("announces a draft left by an earlier visit, once per tab", () => {
    local.setItem("rv-try-draft:invite", JSON.stringify(saved));
    expect(restoredDraftSavedAt("invite", NOW)).toBe(NOW - DAY);
    // Writing it (the next step) marks it as this visit's.
    writeDraft("invite", { ...saved, savedAt: NOW });
    expect(restoredDraftSavedAt("invite", NOW)).toBeNull();
  });

  it("says nothing without a draft, or for an expired one", () => {
    expect(restoredDraftSavedAt("quick", NOW)).toBeNull();
    local.setItem("rv-try-draft:quick", JSON.stringify({ v: 1, category: "festival", savedAt: NOW - 30 * DAY }));
    expect(restoredDraftSavedAt("quick", NOW)).toBeNull();
    expect(local.has("rv-try-draft:quick")).toBe(false);
  });

  it("Start over clears the draft and the notice", async () => {
    local.setItem("rv-try-draft:invite", JSON.stringify(saved));
    local.setItem("rv-try-draft:quick", JSON.stringify({ v: 1, category: "festival", savedAt: NOW }));
    await startOverDraft("invite");
    expect(local.has("rv-try-draft:invite")).toBe(false);
    expect(readDraftRaw("invite")).toBeNull();
    expect(restoredDraftSavedAt("invite", NOW)).toBeNull();
    // Other kinds' drafts are untouched.
    expect(local.has("rv-try-draft:quick")).toBe(true);
  });

  it("never touches the Hindi switch", async () => {
    local.setItem("rsvpvault-hindi-typing", "off");
    local.setItem("rv-try-draft:greeting", JSON.stringify({ v: 1, input: { title: "शुभ विवाह" }, hasPhoto: false, savedAt: NOW }));
    await startOverDraft("greeting");
    expect(local.getItem("rsvpvault-hindi-typing")).toBe("off");
  });
});
