import { describe, expect, it, vi } from "vitest";
import {
  emailableGuests,
  emailResultMessage,
  guestCountLine,
  guestInviteUrl,
  guestsStepNote,
  LIVE_NOTE,
  liveBeforeShare,
  needsPublish,
  phoneGuests,
} from "./sendFlow";

const g = (over: Partial<{ email: string | null; phone: string | null; invitedAt: string | null }>) => ({
  id: "1",
  name: "Maya",
  email: null,
  phone: null,
  invitedAt: null,
  inviteToken: "tok",
  ...over,
});

describe("send step state", () => {
  it("emails only guests with an address who were never invited", () => {
    const list = [g({ email: "a@x.com" }), g({ email: "b@x.com", invitedAt: "2026-12-20" }), g({ phone: "+14155550100" })];
    expect(emailableGuests(list)).toHaveLength(1);
  });

  it("per-guest WhatsApp only for real phone numbers", () => {
    expect(phoneGuests([g({ phone: "+1 415 555 0100" }), g({ phone: "12" }), g({})])).toHaveLength(1);
  });

  it("guest links carry the invite token", () => {
    expect(guestInviteUrl("https://r.example/e/abc", "t-1")).toBe("https://r.example/e/abc?t=t-1");
  });

  it("the first send action publishes a draft; a live event never republishes", () => {
    expect(needsPublish("draft")).toBe(true);
    expect(needsPublish("published")).toBe(false);
    expect(LIVE_NOTE).toContain("Anyone with the link can RSVP");
  });

  it("says what happened to the emails", () => {
    expect(emailResultMessage({ recipients: 5, delivered: 5, failed: 0, emailConfigured: true })).toBe("Sent 5.");
    expect(emailResultMessage({ recipients: 10, delivered: 6, failed: 4, emailConfigured: true, quotaExhausted: true })).toBe(
      "Sent 6. 4 will go out later today.",
    );
    expect(emailResultMessage({ recipients: 3, delivered: 2, failed: 1, emailConfigured: true })).toContain("didn't go out");
    expect(emailResultMessage({ recipients: 3, delivered: 0, failed: 0, emailConfigured: true, testNotSent: 3 })).toBe(
      "Sent 0. Test mode: 3 not sent.",
    );
    expect(emailResultMessage({ recipients: 3, delivered: 0, failed: 0, emailConfigured: false })).toContain("isn't set up");
    expect(emailResultMessage({ recipients: 0, delivered: 0, failed: 0, emailConfigured: true })).toContain("already has");
  });

  it("copy for the guests step and the count line", () => {
    expect(guestsStepNote(false)).toContain("Nobody is contacted");
    expect(guestsStepNote(true)).toContain("New guests get the invite when you press Send");
    expect(guestCountLine(0)).toContain("share one link");
    expect(guestCountLine(1)).toBe("1 guest on your list");
  });
});

describe("liveBeforeShare (the publish race)", () => {
  it("shares at once with no hook or a synchronous one", async () => {
    expect(await liveBeforeShare(undefined)).toBe(true);
    expect(await liveBeforeShare(() => {})).toBe(true);
  });

  it("waits for the publish, and refuses when it failed", async () => {
    expect(await liveBeforeShare(() => Promise.resolve(true))).toBe(true);
    expect(await liveBeforeShare(() => Promise.resolve(false))).toBe(false);
    expect(await liveBeforeShare(() => Promise.reject(new Error("x")))).toBe(false);
  });

  it("gives up waiting after the timeout and shares anyway", async () => {
    vi.useFakeTimers();
    try {
      const p = liveBeforeShare(() => new Promise(() => {}), 3000);
      await vi.advanceTimersByTimeAsync(3000);
      expect(await p).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not resolve before the publish does (inside the timeout)", async () => {
    vi.useFakeTimers();
    try {
      let done = false;
      let finish: (v: boolean) => void = () => {};
      const p = liveBeforeShare(() => new Promise<boolean>((r) => (finish = r)), 3000).then((v) => {
        done = true;
        return v;
      });
      await vi.advanceTimersByTimeAsync(1000);
      expect(done).toBe(false);
      finish(true);
      expect(await p).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
