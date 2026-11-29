import { describe, expect, it } from "vitest";
import { resolveEventTab } from "./eventTabs";

const q = (s: string) => new URLSearchParams(s);

describe("resolveEventTab", () => {
  it("opens the new tabs by name", () => {
    for (const t of ["overview", "invitation", "guests", "extras", "settings"]) {
      expect(resolveEventTab(q(`tab=${t}`))).toBe(t);
    }
  });

  it("maps every pre-redesign tab to where its content lives now", () => {
    expect(resolveEventTab(q("tab=design"))).toBe("invitation");
    expect(resolveEventTab(q("tab=rsvps"))).toBe("guests");
    expect(resolveEventTab(q("tab=plan"))).toBe("extras");
    expect(resolveEventTab(q("tab=after"))).toBe("extras");
    expect(resolveEventTab(q("tab=gifts"))).toBe("extras");
  });

  it("follows the Stripe return params", () => {
    expect(resolveEventTab(q("gifts=done"))).toBe("extras");
    expect(resolveEventTab(q("video=paid"))).toBe("invitation");
  });

  it("falls back to Overview", () => {
    expect(resolveEventTab(q(""))).toBe("overview");
    expect(resolveEventTab(q("tab=nope"))).toBe("overview");
    expect(resolveEventTab(q("tab=constructor"))).toBe("overview");
    expect(resolveEventTab(null)).toBe("overview");
  });
});
