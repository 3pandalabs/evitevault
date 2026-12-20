import { describe, expect, it } from "vitest";
import { animatedCardPath, isAnimatedChoice, MAX_POLL_ATTEMPTS, pollDelayMs, videoFileName } from "./animatedCard";

describe("animated card helpers", () => {
  it("routes each target to its own owner's path", () => {
    expect(animatedCardPath({ kind: "event", id: "e1" })).toBe("/events/e1/animated-card");
    expect(animatedCardPath({ kind: "greeting", id: "g1" })).toBe("/greetings/g1/animated-card");
    expect(animatedCardPath({ kind: "quick" })).toBe("/quick/animated-card");
  });

  it("polls quickly at first, then backs off, and stops in about two minutes", () => {
    expect(pollDelayMs(0)).toBe(2000);
    expect(pollDelayMs(20)).toBe(4000);
    let total = 0;
    for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) total += pollDelayMs(i);
    expect(total).toBeGreaterThanOrEqual(100_000);
    expect(total).toBeLessThanOrEqual(150_000);
  });

  it("names the video file safely", () => {
    expect(videoFileName("Riya's 5th Birthday!")).toBe("riya-s-5th-birthday.mp4");
    expect(videoFileName("   ")).toBe("invitation.mp4");
  });

  it("knows an animated choice", () => {
    expect(isAnimatedChoice({ category: "party", slug: "bubbles" })).toBe(true);
    expect(isAnimatedChoice(null)).toBe(false);
    expect(isAnimatedChoice({ category: "party" })).toBe(false);
  });
});
