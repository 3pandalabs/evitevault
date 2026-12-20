import { describe, expect, it } from "vitest";
import {
  nextStep,
  parseEventId,
  parseFinishThen,
  parseGuestLines,
  parseStep,
  prevStep,
  resumeStep,
  stepHref,
  stepNumber,
  stepRedirect,
} from "./newFlow";

const ID = "3f2a1c9e-1b2c-4d5e-8f90-123456789abc";

describe("steps", () => {
  it("parses only the four steps", () => {
    expect(parseStep("details")).toBe("details");
    expect(parseStep("send")).toBe("send");
    expect(parseStep("design")).toBeNull();
    expect(parseStep(undefined)).toBeNull();
  });

  it("numbers and walks the steps in order", () => {
    expect(stepNumber("details")).toBe(1);
    expect(stepNumber("send")).toBe(4);
    expect(nextStep("details")).toBe("card");
    expect(nextStep("guests")).toBe("send");
    expect(nextStep("send")).toBeNull();
    expect(prevStep("card")).toBe("details");
    expect(prevStep("details")).toBeNull();
  });

  it("builds hrefs with the event id only when it is a UUID", () => {
    expect(stepHref("card", ID)).toBe(`/new/card?event=${ID}`);
    expect(stepHref("card")).toBe("/new/card");
    expect(stepHref("card", "../../admin")).toBe("/new/card");
    expect(parseEventId(ID.toUpperCase())).toBe(ID.toUpperCase());
    expect(parseEventId("1")).toBeNull();
  });
});

describe("stepRedirect", () => {
  it("always lets anyone start at Details", () => {
    expect(stepRedirect("details", { signedIn: false, eventId: null, hasDraft: false })).toBeNull();
  });

  it("needs an event when signed in", () => {
    expect(stepRedirect("card", { signedIn: true, eventId: null, hasDraft: true })).toBe("/new/details");
    expect(stepRedirect("send", { signedIn: true, eventId: ID, hasDraft: false })).toBeNull();
  });

  it("needs a draft when signed out", () => {
    expect(stepRedirect("guests", { signedIn: false, eventId: null, hasDraft: false })).toBe("/new/details");
    expect(stepRedirect("send", { signedIn: false, eventId: null, hasDraft: true })).toBeNull();
  });
});

describe("parseGuestLines", () => {
  it("reads name, email and phone in any order after the name", () => {
    expect(
      parseGuestLines("Maya Rao, maya@example.com\nSam Lee, +1 (415) 555-0100, sam@example.com\n\nAsha"),
    ).toEqual([
      { name: "Maya Rao", email: "maya@example.com", phone: null },
      { name: "Sam Lee", email: "sam@example.com", phone: "+1 (415) 555-0100" },
      { name: "Asha", email: null, phone: null },
    ]);
  });

  it("drops lines without a name and ignores short numbers", () => {
    expect(parseGuestLines(" , a@b.co\nArjun, 12")).toEqual([{ name: "Arjun", email: null, phone: null }]);
  });
});

describe("resume after sign-up", () => {
  it("returns to the step they were on, never before Card", () => {
    expect(resumeStep("send")).toBe("send");
    expect(resumeStep("guests")).toBe("guests");
    expect(resumeStep("design")).toBe("card");
    expect(resumeStep("details")).toBe("card");
    expect(resumeStep(undefined)).toBe("card");
  });

  it("accepts only later steps as the designer's hand-back", () => {
    expect(parseFinishThen("send")).toBe("send");
    expect(parseFinishThen("details")).toBeNull();
    expect(parseFinishThen("/dashboard")).toBeNull();
  });
});
