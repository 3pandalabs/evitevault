import { describe, expect, it } from "vitest";
import { eventTabHref, resolveEventTab } from "./eventTabs";

const q = (s: string) => new URLSearchParams(s);

describe("resolveEventTab", () => {
  it("opens the three tabs by name", () => {
    for (const t of ["replies", "invite", "extras"]) {
      expect(resolveEventTab(q(`tab=${t}`))).toBe(t);
    }
  });

  it("maps the five-tab page's names (2026-11-28) to where their content lives now", () => {
    expect(resolveEventTab(q("tab=overview"))).toBe("replies");
    expect(resolveEventTab(q("tab=guests"))).toBe("replies");
    expect(resolveEventTab(q("tab=invitation"))).toBe("invite");
    expect(resolveEventTab(q("tab=settings"))).toBe("extras");
    expect(resolveEventTab(q("tab=extras"))).toBe("extras");
  });

  it("maps every eight-tab name too", () => {
    expect(resolveEventTab(q("tab=design"))).toBe("invite");
    expect(resolveEventTab(q("tab=rsvps"))).toBe("replies");
    expect(resolveEventTab(q("tab=plan"))).toBe("extras");
    expect(resolveEventTab(q("tab=after"))).toBe("extras");
    expect(resolveEventTab(q("tab=gifts"))).toBe("extras");
  });

  it("follows the Stripe return params", () => {
    expect(resolveEventTab(q("gifts=done"))).toBe("extras");
    expect(resolveEventTab(q("video=paid"))).toBe("invite");
    // An explicit tab wins over a Stripe param.
    expect(resolveEventTab(q("tab=guests&video=paid"))).toBe("replies");
  });

  it("falls back to Replies", () => {
    expect(resolveEventTab(q(""))).toBe("replies");
    expect(resolveEventTab(q("tab=nope"))).toBe("replies");
    expect(resolveEventTab(q("tab=constructor"))).toBe("replies");
    expect(resolveEventTab(q("tab=__proto__"))).toBe("replies");
    expect(resolveEventTab(null)).toBe("replies");
  });
});

describe("eventTabHref", () => {
  it("leaves Replies (the default) without a ?tab=", () => {
    expect(eventTabHref("e1")).toBe("/dashboard/events/e1");
    expect(eventTabHref("e1", "replies")).toBe("/dashboard/events/e1");
  });
  it("names the other tabs, keeping a hash", () => {
    expect(eventTabHref("e1", "invite", "#print")).toBe("/dashboard/events/e1?tab=invite#print");
    expect(eventTabHref("e1", "extras")).toBe("/dashboard/events/e1?tab=extras");
  });
});
