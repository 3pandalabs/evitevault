import "server-only";

// Type-only, so the client-side module never actually loads here.
import type { Template, ThemeOverrides } from "./host";

// Server-side base URL. INTERNAL_API_URL points at the DNS-only hostname —
// required because Cloudflare rejects a same-account Worker fetching a proxied
// hostname ("orange-to-orange") before any WAF rule can allow it. It is not
// NEXT_PUBLIC_-prefixed, so it is undefined in the browser bundle and
// browser-side code correctly uses the public host instead.
const API_URL =
  process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";

export type PublicEvent = {
  slug: string;
  title: string;
  description: string | null;
  hostName: string | null;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  location: { name: string | null; address: string | null; mapUrl: string | null };
  coverImageUrl: string | null;
  // The flattened card from the designer, when the host has saved one. Used as
  // the link-preview image; the page itself renders live HTML, not this.
  cardImageUrl: string | null;
  /** "Upload your own card": the host's artwork as uploaded, shown at its own aspect ratio. Null for designed cards. */
  ownCardImageUrl?: string | null;
  /** The host's paid video invite, shown at the top of the page. Null when none. */
  videoInviteUrl?: string | null;
  /**
   * A looping background video for the template's occasion category — only
   * set when the chosen template is curated "animated" (api/src/db/seed.ts).
   * Not the paid video invite above: this is decorative chrome behind the
   * whole page, free, and the same clip every event in that category shares.
   */
  animatedBackgroundUrl?: string | null;
  /**
   * Cash gifts: present only when a guest may send one. Never carries who gave
   * or how much (amounts are host-only).
   */
  gifts?: {
    suggestedCents: number[];
    message: string | null;
    minCents: number;
    maxCents: number;
    fees: { platformFeeBps: number; stripePercentBps: number; stripeFixedCents: number };
    testMode: boolean;
  } | null;
  // Set once the host has an album to point guests at, usually after the day.
  photoAlbumUrl: string | null;
  theme: {
    palette: {
      bg: string;
      surface: string;
      text: string;
      muted: string;
      accent: string;
      accentText: string;
    };
    fonts: { heading: string; body: string };
    layout: "classic" | "poster" | "minimal" | "photo";
    // Built-in cover artwork, drawn client-side in this palette when the host
    // has not uploaded a photo of their own.
    art: string;
  };
  rsvp: {
    deadline: string | null;
    closed: boolean;
    // The event's effective finish: the host's `endsAt`, or `startsAt` + 3
    // hours when they never set one. Decided by the API — never recomputed
    // here, where the guest's own clock would be the input.
    endedAt: string;
    ended: boolean;
    closedReason: "event_ended" | "deadline" | null;
    atCapacity: boolean;
    allowPlusOnes: boolean;
    maxPlusOnes: number;
    collectDietary: boolean;
    /** The host asks for a mailing address (printed cards). Optional for the guest. */
    askMailingAddress?: boolean;
    canRespond: boolean;
    requiresToken: boolean;
  };
  guestbook: { enabled: boolean; photosEnabled: boolean };
  attending: {
    count: number;
    headcount: number;
    attendees: { name: string; plusOnes: number }[] | null;
  };
  calendar: { icsUrl: string; googleUrl: string; outlookUrl?: string };
  /** Free host features (migration 0017); see PublicExtras. Optional so an older API still renders. */
  extras?: PublicExtras;
  // Present only when the page was opened through a host preview link, which
  // is the one way an unpublished invitation is ever served.
  preview?: { status: string };
  you: {
    id: string;
    name: string;
    email: string | null;
    rsvpStatus: "pending" | "attending" | "declined" | "maybe" | "waitlisted";
    plusOnes: number;
    plusOneNames: string[] | null;
    dietaryNotes: string | null;
    message: string | null;
    respondedAt: string | null;
  } | null;
};

export type PublicQuestion = {
  id: string;
  type: "text" | "choice" | "yesno";
  label: string;
  options?: string[];
  required?: boolean;
};

export type PublicPotluck = {
  items: {
    id: string;
    name: string;
    note: string | null;
    quantity: number;
    remaining: number;
    claimedBy: { name: string; quantity: number }[];
    mine: number;
  }[];
};

export type PublicPoll = {
  options: { id: string; startsAt: string; endsAt: string | null; yes: number; maybe: number; no: number; mine: "yes" | "maybe" | "no" | null }[];
  canVote: boolean;
};

export type PublicExtras = {
  cohostNames: string[];
  registry: { label: string; url: string }[];
  playlist: { url: string; service: string | null } | null;
  /** The host's own Venmo / Cash App / PayPal links. RsvpVault never handles this money. */
  /** False when the host's market is free only (India): chipIn is then empty. Optional for an older API. */
  moneyLinks?: boolean;
  chipIn: { kind: "venmo" | "cashapp" | "paypal"; label: string; handle: string; url: string }[];
  questions: PublicQuestion[];
  approvalRequired: boolean;
  waitlistEnabled: boolean;
  potluck: PublicPotluck | null;
  poll: PublicPoll | null;
  album: { count: number; max: number; maxBytes: number; guestUploads: boolean; canUpload: boolean } | null;
  mine: { answers: Record<string, string>; waitlistReason: "capacity" | "approval" | null; approvalStatus: string | null } | null;
};

export type GuestbookPost = {
  id: string;
  authorName: string;
  body: string | null;
  imageUrl: string | null;
  createdAt: string;
};

// `cache: "no-store"` throughout: an invitation shows a live RSVP count and
// presigned image URLs that expire in ten minutes. A cached render would show
// a stale headcount and, worse, broken images.
export async function fetchPublicEvent(
  slug: string,
  token?: string,
  previewToken?: string,
): Promise<PublicEvent | null> {
  const params = new URLSearchParams();
  if (token) params.set("t", token);
  // The only way an unpublished invitation is served. Signed, event-scoped and
  // two hours old at most — see the API's /events/:id/preview-link.
  if (previewToken) params.set("p", previewToken);
  const qs = params.toString() ? `?${params}` : "";
  const res = await fetch(`${API_URL}/public/events/${encodeURIComponent(slug)}${qs}`, {
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`invitation fetch failed: ${res.status}`);
  return res.json();
}

/**
 * A greeting's public page data (api/src/routes/publicGreetings.ts). The
 * greeting's own id is the whole credential — same entropy as an event's
 * slug. Theme comes back raw (template theme + the greeting's overrides,
 * unmerged) so resolveCardDesign in lib/card/spec stays the one place the
 * merge logic lives.
 */
export type PublicGreeting = {
  title: string;
  message: string | null;
  hostDisplayName: string | null;
  template: { theme: Template["theme"] } | null;
  themeOverrides: ThemeOverrides | null;
  photoUrl: string | null;
  animatedBackgroundUrl: string | null;
};

export async function fetchPublicGreeting(greetingId: string): Promise<PublicGreeting | null> {
  const res = await fetch(`${API_URL}/public/greetings/${encodeURIComponent(greetingId)}`, {
    cache: "no-store",
  });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`greeting fetch failed: ${res.status}`);
  return res.json();
}

// A saved panda video export (routes/pandaVoice.ts publicPandaVideoRoutes).
// The id is the whole credential; the response never names the host.
export type PublicPandaVideo = { videoUrl: string; category: string };

export async function fetchPublicPandaVideo(id: string): Promise<PublicPandaVideo | null> {
  const res = await fetch(`${API_URL}/public/panda-videos/${encodeURIComponent(id)}`, {
    cache: "no-store",
  });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`panda video fetch failed: ${res.status}`);
  return res.json();
}

export async function fetchGuestbook(slug: string): Promise<GuestbookPost[]> {
  const res = await fetch(`${API_URL}/public/events/${encodeURIComponent(slug)}/guestbook`, {
    cache: "no-store",
  });
  // The wall is secondary content — a failure here shouldn't take down the
  // whole invitation, so it degrades to empty rather than throwing.
  if (!res.ok) return [];
  const data = (await res.json()) as { posts: GuestbookPost[] };
  return data.posts;
}
