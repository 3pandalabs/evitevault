import { describe, expect, it, vi } from "vitest";
import { cardFileName, rsvpLine, shareFileWithLink, withRsvpLink } from "./inviteShare";

const URL_ = "https://rsvpvault.3pandalabs.com/e/abc";

describe("withRsvpLink", () => {
  it("adds the clickable RSVP line when the message lacks the URL", () => {
    expect(withRsvpLink("You're invited to Ana's party", URL_)).toBe(
      `You're invited to Ana's party\n\nRSVP here: ${URL_}`,
    );
  });
  it("leaves a message that already carries the URL alone", () => {
    const m = `Party!\n\nRSVP here:\n${URL_}`;
    expect(withRsvpLink(m, URL_)).toBe(m);
  });
  it("is just the RSVP line for an empty message", () => {
    expect(withRsvpLink("  ", URL_)).toBe(rsvpLine(URL_));
    expect(withRsvpLink(null, URL_)).toBe(`RSVP here: ${URL_}`);
  });
});

describe("cardFileName", () => {
  it("picks the extension from the type", () => {
    expect(cardFileName("image/png")).toBe("invitation.png");
    expect(cardFileName("image/jpeg")).toBe("invitation.jpg");
    expect(cardFileName("video/mp4", "video-invite")).toBe("video-invite.mp4");
  });
});

describe("shareFileWithLink", () => {
  const file = { name: "invitation.jpg" } as File;

  it("copies the RSVP line and shares the file with the link in the text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const share = vi.fn().mockResolvedValue(undefined);
    const res = await shareFileWithLink(
      { canShare: () => true, share, clipboard: { writeText } },
      { file, title: "Party", message: "Come!", url: URL_ },
    );
    expect(res).toBe("shared");
    expect(writeText).toHaveBeenCalledWith(`RSVP here: ${URL_}`);
    expect(share).toHaveBeenCalledWith({ files: [file], title: "Party", text: `Come!\n\nRSVP here: ${URL_}` });
  });

  it("reports unsupported when files can't be shared", async () => {
    expect(await shareFileWithLink({ canShare: () => false, share: vi.fn() }, { file, title: "", message: "", url: URL_ })).toBe("unsupported");
    expect(await shareFileWithLink({}, { file, title: "", message: "", url: URL_ })).toBe("unsupported");
  });

  it("maps a cancel and an expired tap", async () => {
    const err = (name: string) => Object.assign(new Error(name), { name });
    const nav = (e: Error) => ({ canShare: () => true, share: vi.fn().mockRejectedValue(e) });
    expect(await shareFileWithLink(nav(err("AbortError")), { file, title: "", message: "", url: URL_ })).toBe("cancelled");
    expect(await shareFileWithLink(nav(err("NotAllowedError")), { file, title: "", message: "", url: URL_ })).toBe("needs_tap");
  });
});
