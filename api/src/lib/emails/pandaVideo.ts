import type { Mail } from "../mailer.js";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The email a panda video is sent with — same house style as the greeting
 * card email (lib/emails/greeting.ts) but with no attachment: the video is
 * already saved in R2 behind its public /p/<id> page, so the mail is a
 * message plus a watch button, tiny and deliverable on any connection.
 */
export function buildPandaVideoEmail(opts: {
  to: string;
  subject: string;
  message: string | null;
  viewUrl: string;
}): Mail {
  const { to, subject, message, viewUrl } = opts;

  const messageHtml = message ? esc(message).replace(/\n/g, "<br>") : "";

  const text = [
    subject,
    ...(message ? ["", message] : []),
    "",
    `Watch the video: ${viewUrl}`,
    "",
    "Sent with RsvpVault — rsvpvault.3pandalabs.com",
  ].join("\n");

  return {
    to,
    subject,
    text,
    html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1f2937;max-width:480px;margin:0 auto;padding:8px;text-align:center;">
  <p style="font-size:44px;line-height:1;margin:10px 0 0;">🐼</p>
  <p style="font-size:18px;font-weight:700;margin:14px 0 0;">${esc(subject)}</p>
  ${messageHtml ? `<p style="font-size:15px;line-height:1.6;margin:22px 0 0;text-align:left;">${messageHtml}</p>` : ""}
  <p style="margin:26px 0 0;"><a href="${esc(viewUrl)}" style="display:inline-block;background:#1f2937;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 24px;border-radius:999px;">&#9654;&#xFE0E; Watch the video</a></p>
  <p style="font-size:12px;color:#9ca3af;margin:30px 0 0;">Sound on! Sent with RsvpVault</p>
</div>`,
  };
}
