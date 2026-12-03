import type { Attachment, Mail } from "../mailer.js";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The email a panda video is sent with — same house style as the greeting
 * card email (lib/emails/greeting.ts) but with no attachment: the video is
 * already saved in R2 behind its public /p/<id> page, so the mail is a
 * message plus a watch button, tiny and deliverable on any connection.
 *
 * Subject and sign-off follow the sender's own name (the maker's optional
 * "Your name"): a named sender gets "<name> sent you greetings", an anonymous
 * one the generic line. The body carries the message written on the card, any
 * extra note added at send time, and the name as a sign-off.
 */
export function buildPandaVideoEmail(opts: {
  to: string;
  fromName: string | null;
  /** The message written on the card (the video's own words). */
  cardMessage: string | null;
  /** An extra note typed at send time, if any. */
  message: string | null;
  viewUrl: string;
  /**
   * A still frame of the video, shown as the hero thumbnail (inline cid, so it
   * renders without "load images"). Absent on an older export that has no
   * saved poster — the email falls back to the panda face.
   */
  poster?: { content: string; type: string } | null;
}): Mail {
  const { to, viewUrl, poster } = opts;
  const fromName = opts.fromName?.trim() || null;
  const cardMessage = opts.cardMessage?.trim() || null;
  const message = opts.message?.trim() || null;

  const subject = fromName ? `${fromName} sent you greetings` : "Someone sent you greetings from RsvpVault";

  // Card message first (the video's own words), then any separate send-time
  // note, skipping it when it just repeats the card. Each becomes a paragraph.
  const bodyLines = [cardMessage, message && message !== cardMessage ? message : null].filter(
    (s): s is string => !!s,
  );

  const preheader = "A little video greeting is waiting for you. Tap to watch — sound on!";

  const text = [
    subject,
    ...bodyLines.flatMap((l) => ["", l]),
    ...(fromName ? ["", `— ${fromName}`] : []),
    "",
    `Watch it here: ${viewUrl}`,
    "",
    "Tip: it has a voice, so turn your sound on.",
    "",
    "Sent with RsvpVault — rsvpvault.3pandalabs.com",
  ].join("\n");

  const bodyHtml = bodyLines
    .map(
      (l) =>
        `<p style="font-size:15px;line-height:1.6;margin:20px 0 0;text-align:left;">${esc(l).replace(/\n/g, "<br>")}</p>`,
    )
    .join("\n  ");
  const signHtml = fromName
    ? `<p style="font-size:14px;font-weight:600;color:#374151;margin:14px 0 0;text-align:left;">— ${esc(fromName)}</p>`
    : "";

  // The hero: the video's own thumbnail (clickable, inline cid) when we have
  // one, otherwise the panda face. The still is a tap target to the same watch
  // page as the button below.
  const attachments: Attachment[] = [];
  let heroHtml: string;
  if (poster) {
    attachments.push({
      content: poster.content,
      filename: "video-greeting.jpg",
      type: poster.type || "image/jpeg",
      disposition: "inline",
      contentId: "panda-poster",
    });
    heroHtml = `<a href="${esc(viewUrl)}" style="text-decoration:none;"><img src="cid:panda-poster" alt="Your video greeting" width="200" style="display:inline-block;width:200px;max-width:62%;height:auto;border-radius:16px;margin:8px 0 0;" /></a>`;
  } else {
    // No saved frame: a neutral play-button disc stands in for the thumbnail.
    heroHtml = `<a href="${esc(viewUrl)}" style="text-decoration:none;"><span style="display:inline-block;width:70px;height:70px;line-height:70px;margin:8px 0 0;background:#1f2937;color:#ffffff;border-radius:999px;font-size:26px;text-align:center;">&#9654;&#xFE0E;</span></a>`;
  }

  return {
    to,
    subject,
    text,
    html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1f2937;max-width:480px;margin:0 auto;padding:8px;text-align:center;">
  <span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;font-size:1px;line-height:1px;max-height:0;max-width:0;overflow:hidden;mso-hide:all;">${esc(preheader)}</span>
  ${heroHtml}
  <p style="font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#9ca3af;margin:16px 0 0;">${fromName ? `${esc(fromName)} sent you a video greeting` : "Someone sent you a video greeting"}</p>
  ${bodyHtml}
  ${signHtml}
  <p style="margin:26px 0 0;"><a href="${esc(viewUrl)}" style="display:inline-block;background:#1f2937;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:13px 28px;border-radius:999px;">&#9654;&#xFE0E; Watch the video</a></p>
  <p style="font-size:13px;color:#6b7280;margin:16px 0 0;">🔊 It has a voice — best with the sound on.</p>
  <p style="font-size:12px;color:#9ca3af;margin:28px 0 0;">Sent with RsvpVault</p>
</div>`,
    attachments: attachments.length ? attachments : undefined,
  };
}
