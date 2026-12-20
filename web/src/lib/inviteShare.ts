// Sending the invitation PICTURE (card image or video) together with the
// clickable RSVP link (2026-12-19).
//
// A link printed inside an image is pixels: no chat app can turn it into a tap
// target. So every image or video we hand to the share sheet carries the full
// https:// RSVP URL as text, and the same line is copied to the clipboard first,
// because some apps (WhatsApp on iOS especially) drop the text when a file is
// attached. Pure apart from the navigator/clipboard passed in, so it is tested.

export function rsvpLine(url: string): string {
  return `RSVP here: ${url}`;
}

/** The message to send with a file: the caller's message, plus the RSVP line unless the URL is already in it. */
export function withRsvpLink(message: string | null | undefined, url: string): string {
  const m = (message ?? "").trim();
  if (!m) return rsvpLine(url);
  if (m.includes(url)) return m;
  return `${m}\n\n${rsvpLine(url)}`;
}

export function cardFileName(contentType: string, base = "invitation"): string {
  const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : contentType === "video/mp4" ? "mp4" : "jpg";
  return `${base}.${ext}`;
}

export type FileShareResult = "shared" | "cancelled" | "unsupported" | "needs_tap";

type ShareNav = {
  canShare?: (data: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
  clipboard?: { writeText: (text: string) => Promise<void> };
};

/**
 * Copies "RSVP here: <url>" to the clipboard, then opens the share sheet with
 * the file AND the message (which always ends with the clickable link).
 *
 * "unsupported": this browser can't share files (most desktops); the caller
 * offers download + a text share instead. "needs_tap": the browser refused
 * because the tap that started this expired while the file was loading; the
 * caller asks for one more tap.
 */
export async function shareFileWithLink(
  nav: ShareNav,
  { file, title, message, url }: { file: File; title: string; message: string; url: string },
): Promise<FileShareResult> {
  const text = withRsvpLink(message, url);
  // Not awaited before the check: the clipboard write must not cost the share
  // sheet its user activation. Best-effort; a refusal changes nothing.
  nav.clipboard?.writeText(rsvpLine(url)).catch(() => {});

  const data: ShareData = { files: [file], title, text };
  if (typeof nav.share !== "function" || !nav.canShare?.(data)) return "unsupported";
  try {
    await nav.share(data);
    return "shared";
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if (name === "AbortError") return "cancelled";
    if (name === "NotAllowedError") return "needs_tap";
    return "unsupported";
  }
}
