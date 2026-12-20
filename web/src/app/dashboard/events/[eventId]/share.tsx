"use client";

import { Check, Copy, Download, Facebook, Film, Loader2, Mail, MessageCircle, MessageSquare, Send, Share2 } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { presignDownload } from "@/lib/api/host";
import { cardFileName, shareFileWithLink, withRsvpLink } from "@/lib/inviteShare";
import { liveBeforeShare } from "@/lib/sendFlow";
import { downloadBlob, useEventAnimatedVideo } from "../../animated-share";

// Sharing happens from the HOST's own apps — their WhatsApp, their mail client,
// their SMS. Nothing is sent by us.
//
// That is the point, not a limitation. An invitation forwarded by someone the
// guest knows gets opened; a transactional email from a domain they've never
// seen, addressed to someone who never signed up, is exactly the profile that
// lands in Promotions or spam. It also costs nothing, has no daily cap, and
// needs no SPF/DKIM/DMARC work.

// Facebook's sharer takes only the URL — it pulls the title, description and
// image from that page's Open Graph tags (/e/[slug], /g/[greetingId] and
// /p/[id] all set them), so a shared invitation or greeting unfurls with its
// own card, not a bare link. Any custom text/quote param is ignored by FB.
export function facebookShareUrl(url: string): string {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
}

// wa.me wants digits only — no +, spaces, brackets or dashes.
//
// A bare 10-digit number is ambiguous (Indian mobile without 91, US without 1),
// and guessing a country code would silently open a chat with the wrong person.
// So: only address a specific contact when the number is long enough to plausibly
// carry a country code. Otherwise fall back to WhatsApp's contact picker, where
// the host chooses — mildly less convenient, never wrong.
export function whatsappNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 11 ? digits : null;
}

export function whatsappUrl(message: string, phone?: string | null): string {
  const num = whatsappNumber(phone);
  const text = encodeURIComponent(message);
  return num ? `https://wa.me/${num}?text=${text}` : `https://wa.me/?text=${text}`;
}

export function mailtoUrl(subject: string, message: string, to?: string | null): string {
  const params = new URLSearchParams({ subject, body: message });
  // URLSearchParams encodes spaces as "+", which mail clients render literally
  // in a body. %20 is what actually works here.
  const qs = params.toString().replace(/\+/g, "%20");
  return `mailto:${to ?? ""}?${qs}`;
}

// iOS wants `sms:&body=`, Android wants `sms:?body=`. `sms:?&body=` is the form
// both parse — ugly, and load-bearing.
export function smsUrl(message: string, phone?: string | null): string {
  const num = phone?.replace(/[^\d+]/g, "") ?? "";
  return `sms:${num}?&body=${encodeURIComponent(message)}`;
}

export function buildInviteMessage({
  title,
  whenLabel,
  url,
  guestName,
  hostName,
}: {
  title: string;
  whenLabel: string;
  url: string;
  guestName?: string | null;
  hostName?: string | null;
}): string {
  const opening = guestName ? `Hi ${guestName}, you're invited to` : "You're invited to";
  const from = hostName ? ` — from ${hostName}` : "";
  return `${opening} ${title}\n${whenLabel}${from}\n\nRSVP here:\n${url}`;
}

export function ShareButtons({
  url,
  message,
  subject,
  phone,
  email,
  compact = false,
  showEmail = true,
  cardImageKey,
  animatedEventId,
}: {
  url: string;
  message: string;
  subject: string;
  phone?: string | null;
  email?: string | null;
  compact?: boolean;
  // Email is a `mailto:` hand-off to the host's own client. Where there's no
  // recipient to address it to, it only opens a blank compose window, so a
  // caller with nothing useful to put in the "To" field can drop it entirely.
  showEmail?: boolean;
  /** The event's saved card image (designed or uploaded). Adds "Share invitation": the card + the clickable link. */
  cardImageKey?: string | null;
  /** Set when the card has an animated background: "Share invitation" sends
   *  the card as an MP4 video (lib/animatedCard.ts) instead of the picture. */
  animatedEventId?: string | null;
}) {
  const [copied, setCopied] = useState(false);

  // navigator.share doesn't exist on most desktop browsers, and rendering a
  // button that throws on click is worse than not offering it. Read as an
  // external store rather than copied into state in an effect: the server
  // snapshot is always false, so prerender and hydration agree, and there's no
  // subscription because capability never changes at runtime.
  const canNativeShare = useSyncExternalStore(
    () => () => {},
    () => typeof navigator.share === "function",
    () => false,
  );

  async function copy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const size = compact ? "sm" : "default";

  return (
    <div className="space-y-3">
      {cardImageKey && animatedEventId ? (
        <ShareAnimatedCardButton
          eventId={animatedEventId}
          cardImageKey={cardImageKey}
          url={url}
          message={message}
          subject={subject}
          size={size}
        />
      ) : cardImageKey ? (
        <ShareCardButton cardImageKey={cardImageKey} url={url} message={message} subject={subject} size={size} />
      ) : null}
    <div className="flex flex-wrap items-center gap-2">
      {/* WhatsApp is where most invitations travel, so it is the one solid
          button; the rest stay outline. The link preview (card image, title,
          date) comes from /e/[slug]'s Open Graph metadata. */}
      <a href={whatsappUrl(message, phone)} target="_blank" rel="noopener noreferrer">
        <Button
          type="button"
          size={size}
          className="bg-[#25D366] font-semibold text-white hover:bg-[#1ebe5a]"
        >
          <MessageCircle className="size-4" />
          Share on WhatsApp
        </Button>
      </a>

      {/* Facebook posts the link; its preview card is the page's OG metadata.
          Deliberately the general share link only — never a guest's personal
          token link, which anyone seeing the post could RSVP with. */}
      <a href={facebookShareUrl(url)} target="_blank" rel="noopener noreferrer">
        <Button type="button" variant="outline" size={size}>
          <Facebook className="size-4" />
          Facebook
        </Button>
      </a>

      {showEmail ? (
        <a href={mailtoUrl(subject, message, email)}>
          <Button type="button" variant="outline" size={size}>
            <Mail className="size-4" />
            Email
          </Button>
        </a>
      ) : null}

      <a href={smsUrl(message, phone)}>
        <Button type="button" variant="outline" size={size}>
          <MessageSquare className="size-4" />
          SMS
        </Button>
      </a>

      <Button type="button" variant="outline" size={size} onClick={copy}>
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        {copied ? "Copied" : "Copy link"}
      </Button>

      {canNativeShare ? (
        <Button
          type="button"
          variant="outline"
          size={size}
          onClick={() => navigator.share({ title: subject, text: message, url }).catch(() => {})}
        >
          <Share2 className="size-4" />
          More…
        </Button>
      ) : null}
    </div>
    </div>
  );
}

/**
 * "Share invitation": the saved card image as a FILE, with the message and the
 * clickable RSVP link as text (the link printed on the card can't be tapped).
 * The card is fetched ahead of the tap, because share sheets refuse a call
 * whose tap expired while a download was running. Where files can't be shared
 * (most desktops) it offers the card as a download plus a WhatsApp text share
 * that carries the link.
 */
function ShareCardButton({
  cardImageKey,
  url,
  message,
  subject,
  size,
  big = false,
  onBeforeShare,
}: {
  cardImageKey: string;
  url: string;
  message: string;
  subject: string;
  size: "sm" | "default";
} & PrimaryShareProps) {
  const [file, setFile] = useState<File | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [fallback, setFallback] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    presignDownload(cardImageKey)
      .then(({ url: src }) => fetch(src))
      .then((res) => {
        if (!res.ok) throw new Error("card_fetch_failed");
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        const type = blob.type || "image/jpeg";
        setFile(new File([blob], cardFileName(type), { type }));
        setLoadFailed(false);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [cardImageKey]);

  async function share() {
    if (!file) {
      // The card couldn't be fetched: still share the message with the link.
      if (big && loadFailed) {
        if (!(await liveBeforeShare(onBeforeShare))) return;
        if (!openWhatsApp(withRsvpLink(message, url))) setNote(TAP_AGAIN);
      }
      return;
    }
    setNote(null);
    // The Send step publishes a draft here: wait for it (at most ~3 s, inside
    // the tap's user activation) so a guest who opens the link at once never
    // meets a 404. A share refused for lost activation asks for one more tap.
    if (!(await liveBeforeShare(onBeforeShare))) return;
    const result = await shareFileWithLink(navigator, { file, title: subject, message, url });
    if (result === "shared" || result === "cancelled") {
      setNote("RSVP link copied. Paste it with the card if your app drops it.");
    } else if (result === "needs_tap") {
      setNote(big ? TAP_AGAIN : "Card ready. Tap Share invitation again.");
    } else {
      setFallback(true);
    }
  }

  function download() {
    if (!file) return;
    const href = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = href;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(href);
  }

  async function copyLink() {
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-2">
      {big ? (
        <Button type="button" size="lg" onClick={share} disabled={!file && !loadFailed} className={BIG_WHATSAPP}>
          {file || loadFailed ? <MessageCircle className="size-5" /> : <Loader2 className="size-5 animate-spin" />}
          {file ? "Share on WhatsApp" : loadFailed ? "Share on WhatsApp" : "Preparing your card…"}
        </Button>
      ) : (
        <Button type="button" size={size} onClick={share} disabled={!file} className="font-semibold">
          <Send className="size-4" />
          {file ? "Share invitation" : loadFailed ? "Card unavailable" : "Preparing card…"}
        </Button>
      )}
      <p className="text-xs text-zinc-500">Sends your card picture with the tap-to-RSVP link.</p>
      {note ? (
        <p role="status" className="text-xs text-emerald-700">
          {note}
        </p>
      ) : null}
      {fallback ? (
        <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
          <p className="text-xs text-zinc-700">
            This browser can&apos;t attach the card to a message. Download it, then open WhatsApp: the
            message with the clickable link is ready, just attach the downloaded card.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={download}>
              <Download className="size-4" />
              Download card
            </Button>
            <a href={whatsappUrl(withRsvpLink(message, url))} target="_blank" rel="noopener noreferrer">
              <Button type="button" variant="outline" size="sm">
                <MessageCircle className="size-4" />
                WhatsApp message
              </Button>
            </a>
            <Button type="button" variant="outline" size="sm" onClick={copyLink}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? "Copied" : "Copy link"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * "Share invitation" for a card with an animated background: the card as an
 * MP4 (made by the API, lib/animatedCard.ts) with the message and clickable
 * RSVP link as text, the same contract as ShareCardButton. While the video is
 * being made the button says so; if it can't be made the still picture
 * share takes over. Desktop fallback: download the video + the WhatsApp
 * message with the link + copy link.
 */
function ShareAnimatedCardButton({
  eventId,
  cardImageKey,
  url,
  message,
  subject,
  size,
  big = false,
  onBeforeShare,
}: {
  eventId: string;
  cardImageKey: string;
  url: string;
  message: string;
  subject: string;
  size: "sm" | "default";
} & PrimaryShareProps) {
  // cardImageKey changes on every save: refetch the video for the new card.
  const video = useEventAnimatedVideo(eventId, subject, cardImageKey);
  const [still, setStill] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [fallback, setFallback] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pictureBusy, setPictureBusy] = useState(false);

  if (still || video.phase === "unavailable") {
    return (
      <div className="space-y-2">
        {video.phase === "unavailable" ? (
          <p className="text-xs text-zinc-500">
            The animated video isn&apos;t available right now. Save the card again to make it, or share the
            still picture.
          </p>
        ) : null}
        <ShareCardButton
          cardImageKey={cardImageKey}
          url={url}
          message={message}
          subject={subject}
          size={size}
          big={big}
          onBeforeShare={onBeforeShare}
        />
        {video.phase === "ready" ? (
          <button type="button" className="text-xs text-zinc-600 underline underline-offset-4" onClick={() => setStill(false)}>
            Share the animated video instead
          </button>
        ) : null}
      </div>
    );
  }

  const file = video.phase === "ready" ? video.file : null;

  async function share() {
    if (!file) return;
    setNote(null);
    if (!(await liveBeforeShare(onBeforeShare))) return;
    const result = await shareFileWithLink(navigator, { file, title: subject, message, url });
    if (result === "shared" || result === "cancelled") {
      setNote("RSVP link copied. Paste it with the video if your app drops it.");
    } else if (result === "needs_tap") {
      setNote(big ? TAP_AGAIN : "Video ready. Tap Share invitation again.");
    } else {
      setFallback(true);
    }
  }

  async function downloadPicture() {
    setPictureBusy(true);
    try {
      const { url: src } = await presignDownload(cardImageKey);
      const res = await fetch(src);
      if (!res.ok) throw new Error("card_fetch_failed");
      const blob = await res.blob();
      downloadBlob(blob, cardFileName(blob.type || "image/jpeg"));
    } catch {
      setNote("The picture couldn't be downloaded. Try again.");
    } finally {
      setPictureBusy(false);
    }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-2">
      {big ? (
        <Button type="button" size="lg" onClick={share} disabled={!file} className={BIG_WHATSAPP}>
          {file ? <MessageCircle className="size-5" /> : <Loader2 className="size-5 animate-spin" />}
          {file ? "Share on WhatsApp" : "Preparing your animated invite…"}
        </Button>
      ) : (
        <Button type="button" size={size} onClick={share} disabled={!file} className="font-semibold">
          {file ? <Send className="size-4" /> : <Loader2 className="size-4 animate-spin" />}
          {file ? "Share invitation" : "Preparing your animated invite…"}
        </Button>
      )}
      <p className="text-xs text-zinc-500">Sends your animated card as a video with the tap-to-RSVP link.</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11"
          disabled={!file}
          onClick={() => file && downloadBlob(file, file.name)}
        >
          <Film className="size-4" />
          Download video (MP4)
        </Button>
        <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={pictureBusy} onClick={downloadPicture}>
          {pictureBusy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          Download picture
        </Button>
        <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => setStill(true)}>
          Share still picture instead
        </Button>
      </div>
      {note ? (
        <p role="status" className="text-xs text-emerald-700">
          {note}
        </p>
      ) : null}
      {fallback && file ? (
        <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
          <p className="text-xs text-zinc-700">
            This browser can&apos;t attach the video to a message. Download it, then open WhatsApp: the
            message with the clickable link is ready, just attach the downloaded video.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => downloadBlob(file, file.name)}>
              <Download className="size-4" />
              Download video
            </Button>
            <a href={whatsappUrl(withRsvpLink(message, url))} target="_blank" rel="noopener noreferrer">
              <Button type="button" variant="outline" size="sm">
                <MessageCircle className="size-4" />
                WhatsApp message
              </Button>
            </a>
            <Button type="button" variant="outline" size="sm" onClick={copyLink}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? "Copied" : "Copy link"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

type PrimaryShareProps = {
  /** The Send step's one big green "Share on WhatsApp" button. */
  big?: boolean;
  /** Called on the share tap, before the share sheet opens (the Send step
   *  publishes a draft here). A returned promise is awaited for at most ~3 s
   *  (lib/sendFlow liveBeforeShare); resolving false cancels the share. */
  onBeforeShare?: () => void | Promise<unknown>;
};

/** Shown when the browser refused a share because the tap expired. */
const TAP_AGAIN = "Ready. Tap Share on WhatsApp again to share.";

/**
 * Opens WhatsApp in a new tab; false when the popup blocker refused (the tap
 * expired). No "noopener" feature: with it window.open always returns null.
 */
function openWhatsApp(text: string): boolean {
  const w = window.open(whatsappUrl(text), "_blank");
  if (!w) return false;
  w.opener = null;
  return true;
}

const BIG_WHATSAPP =
  "min-h-14 w-full rounded-full bg-[#25D366] text-lg font-bold text-white shadow-md hover:bg-[#1ebe5a] disabled:opacity-80";

/**
 * The Send step's first button (simple flow R3): "Share on WhatsApp" with the
 * same Share invitation as the event page, the card picture or the animated
 * MP4 plus the tap-to-RSVP link (lib/inviteShare, lib/animatedCard). Without a
 * saved card it opens WhatsApp with the message and link.
 */
export function WhatsAppInviteButton({
  url,
  message,
  subject,
  cardImageKey,
  animatedEventId,
  onBeforeShare,
}: {
  url: string;
  message: string;
  subject: string;
  cardImageKey: string | null;
  animatedEventId: string | null;
  onBeforeShare?: () => void | Promise<unknown>;
}) {
  if (cardImageKey && animatedEventId) {
    return (
      <ShareAnimatedCardButton
        eventId={animatedEventId}
        cardImageKey={cardImageKey}
        url={url}
        message={message}
        subject={subject}
        size="default"
        big
        onBeforeShare={onBeforeShare}
      />
    );
  }
  if (cardImageKey) {
    return (
      <ShareCardButton
        cardImageKey={cardImageKey}
        url={url}
        message={message}
        subject={subject}
        size="default"
        big
        onBeforeShare={onBeforeShare}
      />
    );
  }
  return <WhatsAppTextButton message={message} onBeforeShare={onBeforeShare} />;
}

/** No saved card: WhatsApp with the message and link, after the publish. */
function WhatsAppTextButton({ message, onBeforeShare }: { message: string; onBeforeShare?: () => void | Promise<unknown> }) {
  const [tapAgain, setTapAgain] = useState(false);
  async function share() {
    if (!(await liveBeforeShare(onBeforeShare))) return;
    setTapAgain(!openWhatsApp(message));
  }
  return (
    <div className="space-y-2">
      <Button type="button" size="lg" onClick={() => void share()} className={BIG_WHATSAPP}>
        <MessageCircle className="size-5" />
        {tapAgain ? "Tap again to share" : "Share on WhatsApp"}
      </Button>
      {tapAgain ? (
        <p role="status" className="text-xs text-emerald-700">
          {TAP_AGAIN}
        </p>
      ) : null}
    </div>
  );
}

// One-tap row for a single guest, carrying their personal link. Deliberately
// icon-only: it sits in a table cell repeated once per guest, and full buttons
// would swamp the row.
export function GuestShareButtons({
  url,
  message,
  subject,
  phone,
  email,
}: {
  url: string;
  message: string;
  subject: string;
  phone?: string | null;
  email?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const direct = whatsappNumber(phone);

  return (
    <div className="flex items-center gap-0.5">
      <a
        href={whatsappUrl(message, phone)}
        target="_blank"
        rel="noopener noreferrer"
        title={direct ? `WhatsApp ${phone}` : "Share on WhatsApp (pick the contact)"}
      >
        <Button type="button" variant="ghost" size="icon" aria-label="Share on WhatsApp">
          <MessageCircle className="size-4" />
        </Button>
      </a>

      {email ? (
        <a href={mailtoUrl(subject, message, email)} title={`Email ${email}`}>
          <Button type="button" variant="ghost" size="icon" aria-label="Share by email">
            <Mail className="size-4" />
          </Button>
        </a>
      ) : null}

      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Copy personal link"
        title="Copy this guest's personal link"
        onClick={async () => {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      </Button>
    </div>
  );
}
