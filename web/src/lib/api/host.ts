"use client";

import type { CardDesign } from "../card/spec";
import type { MotionKind } from "../card/motion";
import type { StoredOwnCard } from "../card/ownCard";
import { API_URL, ApiError } from "./browser";
import { animatedCardPath, MAX_POLL_ATTEMPTS, pollDelayMs, type AnimatedStatus, type AnimatedTarget } from "../animatedCard";

// The host dashboard is client-rendered and talks to the API directly from the
// browser, rather than through Server Components. Two reasons:
//   - it sidesteps the orange-to-orange restriction entirely (see
//     wrangler.jsonc) — no server-side fetch, no DNS-only hostname needed;
//   - the API is the only real authorization boundary anyway, so putting a
//     rendering layer in front of it buys nothing but a second place for the
//     auth check to be subtly wrong.
// The public invitation is the opposite case and IS server-rendered: it must be
// fast on a phone and produce link previews.

const ACCESS_KEY = "ev_access_token";
const REFRESH_KEY = "ev_refresh_token";

export function getTokens() {
  if (typeof window === "undefined") return { access: null, refresh: null };
  return {
    access: window.localStorage.getItem(ACCESS_KEY),
    refresh: window.localStorage.getItem(REFRESH_KEY),
  };
}

export function setTokens(access: string, refresh: string) {
  window.localStorage.setItem(ACCESS_KEY, access);
  window.localStorage.setItem(REFRESH_KEY, refresh);
}

export function clearTokens() {
  window.localStorage.removeItem(ACCESS_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
}

async function refreshTokens(): Promise<string | null> {
  const { refresh } = getTokens();
  if (!refresh) return null;

  const res = await fetch(`${API_URL}/auth/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken: refresh }),
  });
  if (!res.ok) {
    clearTokens();
    return null;
  }
  const data = (await res.json()) as { accessToken: string; refreshToken: string };
  setTokens(data.accessToken, data.refreshToken);
  return data.accessToken;
}

// Access tokens live 15 minutes, so a 401 mid-session is expected, not
// exceptional. Retry once after refreshing; a second 401 means the refresh
// token is gone too and the caller should send the user to /login.
export async function hostFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = (token: string | null) =>
    fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        // Only when there IS a body. Fastify rejects a request that declares
        // application/json and then sends nothing (FST_ERR_CTP_EMPTY_JSON_BODY)
        // before routing it, so a bodyless POST — publish, and any other
        // action-shaped endpoint — failed with a generic error that looked like
        // the route was missing.
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });

  let res = await send(getTokens().access);

  if (res.status === 401) {
    const fresh = await refreshTokens();
    if (!fresh) throw new ApiError(401, "not_authenticated");
    res = await send(fresh);
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, body?.error ?? "request_failed");
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

// Like hostFetch, but for endpoints that answer with bytes (the panda
// voiceover preview MP3 / export MP4) rather than JSON. Same token refresh;
// errors still arrive as JSON { error } and surface as ApiError. Headers come
// back too: /make-video carries the saved video's id in x-panda-video-id.
export async function hostFetchBlob(
  path: string,
  init: RequestInit = {},
): Promise<{ blob: Blob; headers: Headers }> {
  const send = (token: string | null) =>
    fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });

  let res = await send(getTokens().access);
  if (res.status === 401) {
    const fresh = await refreshTokens();
    if (!fresh) throw new ApiError(401, "not_authenticated");
    res = await send(fresh);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, body?.error ?? "request_failed");
  }
  return { blob: await res.blob(), headers: res.headers };
}

export type EventSummary = {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  locationName: string | null;
  // Present on GET /events/:id (the full row) but not on the list projection,
  // which selects only what the dashboard cards render.
  coverImageKey?: string | null;
  // Also only on the full row. Determines whether a scanned QR can actually
  // lead to an RSVP, or only to a "this invitation is personal" message.
  allowPublicRsvp?: boolean;
  // Also only on the full row. The album link the host shares after the event.
  photoAlbumUrl?: string | null;
  // Also only on the full row. True when the saved card image no longer matches
  // the event — the image is flattened at export and never re-rendered, so it
  // goes stale silently while the invitation page stays correct.
  cardStale?: boolean;
  status: "draft" | "published" | "cancelled" | "archived";
  capacity: number | null;
  invited: number;
  attending: number;
  declined: number;
  maybe: number;
  pending: number;
  headcount: number;
  // Responses the host hasn't looked at yet. A guest changing their answer
  // counts, because responded_at moves.
  newResponses: number;
  // Only on the full row (GET /events/:id) — lets the detail page mark which
  // individual rows are new before clearing the marker.
  responsesSeenAt?: string | null;
  // Free host features (migration 0017). `myRole` is on both the list and
  // the full row: "cohost" hides owner-only actions (delete, paid features).
  myRole?: "owner" | "cohost";
  waitlisted?: number;
  remindersEnabled?: boolean;
  reminderIncludeMaybe?: boolean;
  registryLinks?: { label: string; url: string }[] | null;
  playlistUrl?: string | null;
  chipIn?: { venmo?: string | null; cashapp?: string | null; paypal?: string | null } | null;
  approvalRequired?: boolean;
  waitlistEnabled?: boolean;
  rsvpQuestions?: RsvpQuestion[] | null;
  potluckEnabled?: boolean;
  datePollStatus?: "open" | "closed" | null;
  albumEnabled?: boolean;
  albumGuestUploads?: boolean;
  askMailingAddress?: boolean;
  // Only on the full row: the Extras tab's plus-ones switch (simple flow R4).
  allowPlusOnes?: boolean;
  maxPlusOnes?: number;
};

export type RsvpQuestion = {
  id: string;
  type: "text" | "choice" | "yesno";
  label: string;
  options?: string[];
  required?: boolean;
};

export type GuestRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  rsvpStatus: "pending" | "attending" | "declined" | "maybe" | "waitlisted";
  plusOnes: number;
  plusOneNames: string[] | null;
  dietaryNotes: string | null;
  message: string | null;
  source: "invited" | "public";
  // Free host features (migration 0017).
  answers?: Record<string, string> | null;
  approvalStatus?: "pending" | "approved" | "declined" | null;
  waitlistReason?: "capacity" | "approval" | null;
  reminderSentAt?: string | null;
  // When mail actually reached them, not when the row was created. Null means
  // this guest is still waiting for an invitation, which is what the dashboard
  // counts.
  invitedAt: string | null;
  inviteToken: string;
  respondedAt: string | null;
  firstViewedAt: string | null;
  // Mailing address for printed cards (migration 0025). Host-only.
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  addressVerifiedAt?: string | null;
  addressDeliverable?: boolean | null;
};

/** The six address fields the API accepts (lib/print/address.ts there). */
export type MailingAddress = {
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country?: string | null;
};

export type Analytics = {
  rsvp: {
    invited: number;
    attending: number;
    declined: number;
    maybe: number;
    pending: number;
    headcount: number;
    opened: number;
    waitlisted?: number;
  };
  views: {
    total: number;
    uniqueVisitors: number;
    byDay: { day: string; views: number }[];
  };
  responseRate: number;
};

export type Template = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  category: string;
  // Editorial tag — curated to be shown off animated (api/src/db/seed.ts).
  // Every design can carry motion regardless; this only drives the picker's
  // "Animated only" filter.
  animated: boolean;
  theme: {
    palette: { bg: string; surface: string; text: string; muted: string; accent: string; accentText: string };
    fonts: { heading: string; body: string };
    layout: string;
    // The design's built-in cover artwork (lib/coverArt.tsx). Optional: a
    // template row seeded before artwork existed simply has none.
    art?: string;
    // The template's starting card composition. Optional for the same reason.
    card?: Partial<CardDesign>;
  };
};

// Per-event tweaks merged over the chosen template, mirroring
// themeOverridesSchema in api/src/lib/theme.ts. Every level is partial: the
// card designer saves the one number the host just dragged, not the whole
// design, so two people editing different knobs don't overwrite each other.
export type ThemeOverrides = {
  palette?: Partial<Template["theme"]["palette"]>;
  /** headingScale / bodyScale: the designer's text sizes, 0.7–1.5; absent = 100%. */
  fonts?: Partial<Template["theme"]["fonts"]> & { headingScale?: number; bodyScale?: number };
  layout?: string;
  art?: string;
  card?: Partial<Omit<CardDesign, "photo">> & { photo?: Partial<CardDesign["photo"]> };
  /** Explicit animated background clip; null = no animation, absent = design's own. */
  animatedBg?: { category: string; slug: string } | null;
  /** The card's particle-motion layer; absent = the art's own default (the
   *  public page recomputes it), a value = a host who changed the picker. */
  motion?: MotionKind;
  /** "Upload your own card": the host's artwork + how we add the RSVP details. null/absent = a designed card. */
  ownCard?: StoredOwnCard | null;
};

export type EventInput = {
  title: string;
  description?: string | null;
  hostDisplayName?: string | null;
  startsAt: string;
  endsAt?: string | null;
  timezone: string;
  locationName?: string | null;
  locationAddress?: string | null;
  locationMapUrl?: string | null;
  templateId?: string | null;
  rsvpDeadline?: string | null;
  allowPlusOnes?: boolean;
  maxPlusOnes?: number;
  capacity?: number | null;
  collectDietary?: boolean;
  allowPublicRsvp?: boolean;
  guestbookEnabled?: boolean;
  guestPhotosEnabled?: boolean;
  showGuestList?: boolean;
  photoAlbumUrl?: string | null;
  // Free host features (migration 0017).
  remindersEnabled?: boolean;
  reminderIncludeMaybe?: boolean;
  registryLinks?: { label: string; url: string }[] | null;
  playlistUrl?: string | null;
  chipIn?: { venmo?: string | null; cashapp?: string | null; paypal?: string | null } | null;
  approvalRequired?: boolean;
  waitlistEnabled?: boolean;
  potluckEnabled?: boolean;
  albumEnabled?: boolean;
  albumGuestUploads?: boolean;
  askMailingAddress?: boolean;
  // An empty object clears every override and restores the design's own look.
  themeOverrides?: ThemeOverrides | null;
};

export const listTemplates = () => hostFetch<{ templates: Template[] }>("/templates");

// SYSTEM designs only, no token: the signed-out /try editor (GET
// /public/templates, rate limited per IP). Same row shape as listTemplates.
export async function listPublicTemplates(): Promise<{ templates: Template[] }> {
  const res = await fetch(`${API_URL}/public/templates`);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, body?.error ?? "request_failed");
  }
  return res.json();
}

export const createEvent = (input: EventInput) =>
  hostFetch<{ id: string; slug: string }>("/events", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const updateEvent = (
  id: string,
  patch: Partial<EventInput> & { coverImageKey?: string | null; cardImageKey?: string | null },
) =>
  hostFetch<EventSummary>(`/events/${id}`, { method: "PATCH", body: JSON.stringify(patch) });

// Publishing makes the invitation link work. It sends nothing. The Send step
// (app/new/send-step.tsx) calls it on the host's first share or email.
export const publishEvent = (id: string) =>
  hostFetch<EventSummary>(`/events/${id}/publish`, { method: "POST" });

export const deleteEvent = (id: string) => hostFetch<void>(`/events/${id}`, { method: "DELETE" });

// --- Greetings -------------------------------------------------------------
// A greeting is a designed card with a message — the event model minus timing,
// location, RSVP, guests and any public page. See api/src/routes/greetings.ts.

export type GreetingPrintBadge = {
  /** ORDER_STATE_TEXT key. */
  state: string;
  postcards: number;
  packCards: number;
  sendDate: string | null;
  orders: number;
};

export type GreetingSummary = {
  id: string;
  title: string;
  message: string | null;
  hostDisplayName: string | null;
  occasion: string | null;
  templateId: string | null;
  createdAt: string;
  updatedAt: string;
  // List only (GET /greetings): how many people it was emailed to, and its
  // newest paid print order (null when never printed).
  sentCount?: number;
  print?: GreetingPrintBadge | null;
  // Only on the full row (GET /greetings/:id); the list projection omits it.
  themeOverrides?: ThemeOverrides | null;
  // Who the card has been emailed to so far (full row only).
  sentRecipients?: SentRecipient[];
  // The uploaded photo's R2 key, and a short-lived read URL for it (full row
  // only). Null when the greeting shows its design's artwork instead.
  photoKey?: string | null;
  photoUrl?: string | null;
};

export type GreetingInput = {
  title: string;
  message?: string | null;
  hostDisplayName?: string | null;
  occasion?: string | null;
  templateId?: string | null;
  // An empty object clears every override and restores the design's own look.
  themeOverrides?: ThemeOverrides | null;
};

export const listGreetings = () => hostFetch<{ greetings: GreetingSummary[] }>("/greetings");

export const getGreeting = (id: string) => hostFetch<GreetingSummary>(`/greetings/${id}`);

export const createGreeting = (input: GreetingInput) =>
  hostFetch<{ id: string }>("/greetings", { method: "POST", body: JSON.stringify(input) });

export const updateGreeting = (
  id: string,
  patch: Partial<GreetingInput> & { photoKey?: string | null },
) => hostFetch<GreetingSummary>(`/greetings/${id}`, { method: "PATCH", body: JSON.stringify(patch) });

// Uploads a greeting photo to R2 and points the greeting at it. Mirrors
// uploadCoverImage for events: presign a PUT, send the bytes straight to the
// bucket, then store the key. Only on a saved greeting — the key needs its id.
export async function uploadGreetingPhoto(greetingId: string, file: File): Promise<string> {
  const { key, uploadUrl } = await hostFetch<{ key: string; uploadUrl: string }>(
    `/greetings/${greetingId}/photo/presign-upload`,
    { method: "POST", body: JSON.stringify({ contentType: file.type }) },
  );

  const put = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "content-type": file.type },
    body: file,
  });
  if (!put.ok) throw new ApiError(put.status, "upload_failed");

  await updateGreeting(greetingId, { photoKey: key });
  return key;
}

export const deleteGreeting = (id: string) =>
  hostFetch<void>(`/greetings/${id}`, { method: "DELETE" });

// One address a greeting has been emailed to. Accumulated on the greeting and
// shown on the edit screen, so the host can see who already has the card.
export type SentRecipient = { email: string; name: string | null; sentAt: string };

export type GreetingSendResult = {
  recipientCount: number;
  delivered: number;
  failed: number;
  skipped: number;
  // Recipients held back by test mode (lib/testMode) — not a delivery
  // failure, so the UI distinguishes it from a genuine send error.
  testSuppressed: number;
  emailConfigured: boolean;
  // The full, deduped list after this send — the UI replaces its view with it.
  sentRecipients: SentRecipient[];
};

// Emails the greeting to a raw address list. The card image is rendered in the
// browser and sent inline (base64) — greetings have no R2 key and no guests.
export const sendGreeting = (
  id: string,
  body: {
    recipients: { email: string; name?: string | null }[];
    image?: { content: string; type: "image/png" | "image/jpeg" | "image/gif" } | null;
    subject?: string | null;
    message?: string | null;
  },
) =>
  hostFetch<GreetingSendResult>(`/greetings/${id}/send`, {
    method: "POST",
    body: JSON.stringify(body),
  });

// A greeting email queued for a future time ("Send later").
export type ScheduledSend = {
  id: string;
  scheduledAt: string;
  recipients: { email: string; name: string | null }[];
  recipientCount: number;
  status: string;
  hasImage: boolean;
  createdAt: string;
};

// Queues the same email sendGreeting delivers, for a future time. The rendered
// card rides along as base64 and is frozen into R2 server-side.
export const scheduleGreeting = (
  id: string,
  body: {
    recipients: { email: string; name?: string | null }[];
    image?: { content: string; type: "image/png" | "image/jpeg" | "image/gif" } | null;
    subject?: string | null;
    message?: string | null;
    scheduledAt: string;
  },
) =>
  hostFetch<ScheduledSend>(`/greetings/${id}/schedule`, {
    method: "POST",
    body: JSON.stringify(body),
  });

export const listScheduledSends = (id: string) =>
  hostFetch<{ scheduled: ScheduledSend[] }>(`/greetings/${id}/scheduled`);

// --- Panda video emails: the greeting send/schedule flow, minus the card ----
// image (the video sits behind its public /p/<id> page, the email is a watch
// button). routes/pandaVoice.ts.

// Same shape as a greeting send result — sentRecipients included: the video
// row accumulates who it was emailed to (migration 0022).
export type PandaSendResult = GreetingSendResult;

// One saved panda video export. sentRecipients is optional-tolerant: an API
// still on a build before migration 0022 simply doesn't send it. clip/voice/
// speakText (reopening a video in the maker) are likewise absent on an API
// from before that field was added — the editor falls back to its defaults.
export type PandaVideoSummary = {
  id: string;
  category: string;
  clip?: string;
  voice?: string;
  speakText?: string;
  cardText: string | null;
  fromName?: string | null;
  createdAt: string;
  sentRecipients?: SentRecipient[];
  videoUrl: string;
};

export const listPandaVideos = () => hostFetch<{ videos: PandaVideoSummary[] }>("/panda-videos");

// Deletes the saved export, its MP4 and any pending scheduled emails for it;
// the public /p/<id> link stops working.
export const deletePandaVideo = (id: string) =>
  hostFetch<void>(`/panda-videos/${id}`, { method: "DELETE" });

export const sendPandaVideo = (
  id: string,
  body: { recipients: { email: string; name?: string | null }[]; subject?: string | null; message?: string | null },
) =>
  hostFetch<PandaSendResult>(`/panda-videos/${id}/send`, { method: "POST", body: JSON.stringify(body) });

export const schedulePandaVideo = (
  id: string,
  body: {
    recipients: { email: string; name?: string | null }[];
    subject?: string | null;
    message?: string | null;
    scheduledAt: string;
  },
) =>
  hostFetch<ScheduledSend>(`/panda-videos/${id}/schedule`, { method: "POST", body: JSON.stringify(body) });

export const listPandaScheduledSends = (id: string) =>
  hostFetch<{ scheduled: ScheduledSend[] }>(`/panda-videos/${id}/scheduled`);

export const cancelPandaScheduledSend = (id: string, sendId: string) =>
  hostFetch<void>(`/panda-videos/${id}/scheduled/${sendId}`, { method: "DELETE" });

export const cancelScheduledSend = (greetingId: string, sendId: string) =>
  hostFetch<void>(`/greetings/${greetingId}/scheduled/${sendId}`, { method: "DELETE" });

// A link that shows a draft exactly as guests will see it. The token inside is
// event-scoped and expires in two hours, so fetch one each time rather than
// storing it — it is a button, not a share link.
export const previewLink = (id: string) =>
  hostFetch<{ url: string; expiresInSeconds: number }>(`/events/${id}/preview-link`, {
    method: "POST",
  });

// Clears the "new responses" marker. Called after the detail page has rendered,
// so the host sees what was new before it's marked read.
export const markResponsesSeen = (id: string) =>
  hostFetch<{ responsesSeenAt: string }>(`/events/${id}/responses-seen`, { method: "POST" });

// Cover art can only be uploaded after the event exists — the R2 key is scoped
// to the event id, so there is nothing to presign against beforehand. The
// create form therefore saves first and offers the upload on the detail page.
export async function uploadCoverImage(eventId: string, file: File): Promise<string> {
  const { key, uploadUrl } = await hostFetch<{ key: string; uploadUrl: string }>(
    `/events/${eventId}/cover/presign-upload`,
    { method: "POST", body: JSON.stringify({ contentType: file.type }) },
  );

  const put = await fetch(uploadUrl, {
    method: "PUT",
    // Must match the content type pinned into the signature, or R2 rejects it.
    headers: { "content-type": file.type },
    body: file,
  });
  if (!put.ok) throw new ApiError(put.status, "upload_failed");

  await updateEvent(eventId, { coverImageKey: key });
  return key;
}

/**
 * Stores the flattened card the designer rendered.
 *
 * Same two-step as every other upload — presign, PUT straight to R2 — because
 * a 2160×2700 export is a few megabytes and has no business travelling through
 * Fastify. The PATCH that follows is what makes it the event's card; until then
 * the object is just bytes in a bucket, which is also what makes the failure
 * mode safe: a crash between the two leaves an orphan, never a broken event.
 *
 * The design itself is saved separately, as themeOverrides.card. This image is
 * derived from it and can always be re-rendered.
 */
export async function uploadCardImage(
  eventId: string,
  blob: Blob,
  contentType: string,
): Promise<string> {
  const key = await putEventImage(eventId, "card", blob, contentType);
  await updateEvent(eventId, { cardImageKey: key });
  return key;
}

/**
 * Presigns and PUTs an image under the event's `card` or `own-card` prefix and
 * returns its key, WITHOUT storing it on the event. "Upload your own card"
 * stores the original's key and the composite's key in one PATCH, so the
 * card's freshness fingerprint is computed from the settings it was drawn with.
 */
export async function putEventImage(
  eventId: string,
  kind: "card" | "own-card",
  blob: Blob,
  contentType: string,
): Promise<string> {
  const { key, uploadUrl } = await hostFetch<{ key: string; uploadUrl: string }>(
    `/events/${eventId}/${kind}/presign-upload`,
    { method: "POST", body: JSON.stringify({ contentType }) },
  );

  const put = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "content-type": contentType },
    body: blob,
  });
  if (!put.ok) throw new ApiError(put.status, "upload_failed");
  return key;
}

// Emails every guest with an address, each getting their own invite link so
// clicking through lands them on their own RSVP. Recorded server-side, so a
// host can see afterwards what was sent and to whom.
export const createAnnouncement = (
  eventId: string,
  input: { subject: string; body: string; audience?: "all" | "attending" | "pending" | "maybe" },
) =>
  hostFetch<{ id: string; recipientCount: number; delivered: number; skipped: number }>(
    `/events/${eventId}/announcements`,
    { method: "POST", body: JSON.stringify(input) },
  );

// Mails the event's photo album link — the URL comes from the saved event, not
// from this call, so save it first. Recorded alongside announcements.
export const sharePhotoAlbum = (
  eventId: string,
  input: { audience?: "all" | "attending" | "maybe"; message?: string | null },
) =>
  hostFetch<{
    id: string;
    recipientCount: number;
    delivered: number;
    failed: number;
    emailConfigured: boolean;
  }>(`/events/${eventId}/photo-album/share`, { method: "POST", body: JSON.stringify(input) });

// Mints a short-lived read URL for an object the host owns. The bucket is
// private, so a stored key is not a URL — it has to be exchanged for one every
// time it's rendered. The URL expires in 10 minutes; re-fetch rather than
// caching it anywhere durable.
export const presignDownload = (key: string) =>
  hostFetch<{ url: string }>("/storage/presign-download", {
    method: "POST",
    body: JSON.stringify({ key }),
  });

export const listEvents = () => hostFetch<{ events: EventSummary[] }>("/events");
export const getEvent = (id: string) => hostFetch<EventSummary & Record<string, unknown>>(`/events/${id}`);
export const listGuests = (id: string) => hostFetch<{ guests: GuestRow[] }>(`/events/${id}/guests`);
export const getAnalytics = (id: string) => hostFetch<Analytics>(`/events/${id}/analytics`);

export const addGuests = (
  id: string,
  guests: ({ name: string; email?: string | null; phone?: string | null } & Partial<MailingAddress>)[],
  opts: { sendInvites?: boolean } = {},
) =>
  hostFetch<{
    added: number;
    skipped: number;
    emailed: number;
    emailsFailed: number;
    failedGuests: FailedGuest[];
    emailConfigured: boolean;
    /** Test mode: invitations held back, not sent. */
    testNotSent?: number;
  }>(`/events/${id}/guests`, {
    method: "POST",
    // Saving guests never contacts them by default (simple flow R4, the R3
    // queued model): on a live event too, new guests get the invite when the
    // host presses Send / "Email N guests" (send-invitations queues and
    // sends). Pass sendInvites: true only for an explicit "add and email now".
    body: JSON.stringify({ guests, sendInvites: opts.sendInvites ?? false }),
  });

export type FailedGuest = { id: string; name: string; email: string };

// `guestIds` narrows the send to specific guests; the API still applies the
// `includeResponded` filter on top, so a re-send aimed at named guests passes
// `includeResponded: true` — otherwise anyone who has since replied is quietly
// dropped from a list the host explicitly chose.
export const sendInvitations = (id: string, includeResponded = false, guestIds?: string[]) =>
  hostFetch<{
    recipients: number;
    delivered: number;
    failed: number;
    failedGuests: FailedGuest[];
    emailConfigured: boolean;
    /** Test mode: invitations held back, not sent. */
    testNotSent?: number;
    /** The daily allowance ran out; the rest go out when it resets (hourly job). */
    quotaExhausted?: boolean;
  }>(`/events/${id}/guests/send-invitations`, {
    method: "POST",
    body: JSON.stringify({ includeResponded, ...(guestIds?.length ? { guestIds } : {}) }),
  });

export const deleteGuest = (eventId: string, guestId: string) =>
  hostFetch<void>(`/events/${eventId}/guests/${guestId}`, { method: "DELETE" });

export const updateGuest = (eventId: string, guestId: string, patch: Partial<GuestRow>) =>
  hostFetch<GuestRow>(`/events/${eventId}/guests/${guestId}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });

// The CSV endpoint needs the Authorization header, so it can't just be an
// <a href>. Fetch it as a blob and trigger the download from an object URL.
export async function downloadGuestCsv(eventId: string, slug: string) {
  const { access } = getTokens();
  const res = await fetch(`${API_URL}/events/${eventId}/guests.csv`, {
    headers: access ? { authorization: `Bearer ${access}` } : {},
  });
  if (!res.ok) throw new ApiError(res.status, "download_failed");

  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `guests-${slug}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// Permanently deletes the signed-in host and everything they own. The password
// is re-confirmed server-side; 403 `wrong_password` means it didn't match.
export const deleteAccount = (password: string) =>
  hostFetch<void>("/me/delete", { method: "POST", body: JSON.stringify({ password }) });

// The host's own postal address (printed cards). All blank deletes it.
export type HostAddress = MailingAddress & { name: string; updatedAt?: string };
export const getHostAddress = () => hostFetch<{ address: HostAddress | null }>("/me/address");
export const saveHostAddress = (a: MailingAddress & { name: string }) =>
  hostFetch<{ address: HostAddress | null }>("/me/address", { method: "PUT", body: JSON.stringify(a) });

// --- Video invites (paid; off unless the API has VIDEO_INVITES=on) ----------

export type VideoInviteTier = "simple" | "pro";

export type VideoInviteLines = { kicker: string; headline: string; when: string; where: string };

export type VideoInviteInfo = {
  available: boolean;
  /** Per tier: can it be made right now (Simple: ffmpeg; Pro: Google/fal; paid: Stripe). */
  tiers?: Record<VideoInviteTier, boolean>;
  /** Max characters per Simple text line. */
  lineMax?: Record<keyof VideoInviteLines, number>;
  /** Free Simple videos per host per day (when Simple is free). */
  freePerDay?: number;
  /** How many template clips each occasion has ("Try another" cycles them). */
  variants?: number;
  prices: Record<VideoInviteTier, number>;
  occasions: { id: string; label: string }[];
  maxScriptChars: number;
  attestationText: string;
  order: {
    id: string;
    tier: VideoInviteTier;
    occasion: string;
    script: string;
    lines?: VideoInviteLines | null;
    variant?: number | null;
    narration?: string | null;
    state: "paying" | "making" | "ready" | "failed" | "none";
    createdAt: string;
    videoUrl: string | null;
  } | null;
};

/** Null when the feature is switched off (the API answers 404). */
export async function getVideoInvite(eventId: string): Promise<VideoInviteInfo | null> {
  try {
    return await hostFetch<VideoInviteInfo>(`/events/${eventId}/video-invite`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/** Pro tier: puts the host's photo straight into R2 and returns its key. */
export async function uploadVideoInvitePhoto(eventId: string, file: File): Promise<string> {
  const { key, uploadUrl } = await hostFetch<{ key: string; uploadUrl: string }>(
    `/events/${eventId}/video-invite/photo/presign-upload`,
    { method: "POST", body: JSON.stringify({ contentType: file.type }) },
  );
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "content-type": file.type }, body: file });
  if (!put.ok) throw new ApiError(put.status, "upload_failed");
  return key;
}

export async function startVideoInviteCheckout(
  eventId: string,
  input: {
    tier: VideoInviteTier;
    occasion: string;
    /** Pro: what the photo says. */
    script?: string;
    /** Simple: the lines written on the template clip. */
    lines?: VideoInviteLines;
    /** Simple: which template clip (1..5). */
    variant?: number;
    /** Simple: the narrator's message to read out (empty = no voice). */
    narration?: string | null;
    photoKey?: string | null;
    attested?: boolean;
  },
): Promise<{ checkoutUrl?: string; estimatedSeconds?: number; queued?: boolean }> {
  return hostFetch(`/events/${eventId}/video-invite/checkout`, { method: "POST", body: JSON.stringify(input) });
}

// --- Admin tools (lib/testMode in the API) ----------------------------------

export type Me = {
  id: string;
  email: string;
  displayName: string | null;
  /** The REAL role. */
  role: "host" | "admin";
  createdAt: string;
  /** Admin "Test as host" switch. */
  testAsHost: boolean;
  /** Inside an admin's test host. */
  testHost: boolean;
  /** Admin testing as host, or a test host: 50-cent charges, guest email held back. */
  testMode: boolean;
  isInternal: boolean;
  internalLabel: string | null;
  /**
   * Feature switches decided by the API (never inferred from `role` here).
   * videoInvites: VIDEO_INVITES=on, or =admins and this is a real admin or one
   * of their test hosts. The video invite card also asks the API itself and
   * renders nothing on a 404, so the two always agree.
   */
  features?: {
    videoInvites: boolean;
    cashGifts?: boolean;
    paidUpgrades?: boolean;
    printCards?: boolean;
    businessCards?: boolean;
    /** The account's market (API lib/market). IN = free only. */
    market?: Market;
    /** False = show no purchase at all (free-only market, or nothing paid is on). */
    payments?: boolean;
  };
  /** The account's market, editable on the account page. */
  market?: Market;
};

export type Market = "US" | "IN";

export const getMe = () => hostFetch<Me>("/auth/me");

/** Change the account's market (US | IN). IN = free only. */
export const setMarket = (market: Market) =>
  hostFetch<{ market: Market }>("/auth/me", { method: "PATCH", body: JSON.stringify({ market }) });

// Paid upgrades (PAID_UPGRADES on | admins | off; routes 404 when off).
export type UpgradeKind = "festival_pack" | "event_upgrade" | "yearly";

export type UpgradesInfo = {
  available: boolean;
  testMode: boolean;
  prices: Record<UpgradeKind, number>;
  freeGuestCap: number;
  pandaPerDay: { free: number; festivalPack: number };
  entitlements: { id: string; kind: UpgradeKind; eventId: string | null; startsAt: string; endsAt: string | null; testMode: boolean }[];
};

export const getUpgrades = () => hostFetch<UpgradesInfo>("/upgrades");

export const startUpgradeCheckout = (input: { kind: UpgradeKind; eventId?: string; returnPath?: string }) =>
  hostFetch<{ checkoutUrl: string }>("/upgrades/checkout", { method: "POST", body: JSON.stringify(input) });

export const setTestMode = (on: boolean) =>
  hostFetch<{ testAsHost: boolean }>("/auth/me/test-mode", { method: "PATCH", body: JSON.stringify({ on }) });

export type TestHost = { id: string; name: string; createdAt: string };

export const listTestHosts = () => hostFetch<{ hosts: TestHost[]; current: string | null }>("/test-hosts");

export const createTestHost = (name: string) =>
  hostFetch<TestHost>("/test-hosts", { method: "POST", body: JSON.stringify({ name }) });

/** Switches this browser into a test host (or back): swaps the stored tokens. */
async function switchTo(path: string): Promise<void> {
  const { refresh } = getTokens();
  const tokens = await hostFetch<{ accessToken: string; refreshToken: string }>(path, {
    method: "POST",
    body: JSON.stringify(refresh ? { refreshToken: refresh } : {}),
  });
  setTokens(tokens.accessToken, tokens.refreshToken);
}

export const switchIntoTestHost = (id: string) => switchTo(`/test-hosts/${id}/switch`);
export const switchBackToAdmin = () => switchTo("/test-hosts/back");

export type AdminOverview = Record<string, number>;

export type AdminUser = {
  id: string;
  email: string;
  displayName: string | null;
  role: "host" | "admin";
  createdAt: string;
  testAsHost: boolean;
  testHost: boolean;
  isInternal: boolean;
  internalLabel: string | null;
  markedTest: boolean;
  events: number;
  greetings: number;
};

export type AdminEvent = {
  id: string;
  title: string;
  status: string;
  startsAt: string;
  createdAt: string;
  hostEmail: string;
  hostTest: boolean;
  guests: number;
  attending: number;
};

export type AdminVideoOrder = {
  id: string;
  eventId: string;
  eventTitle: string;
  hostEmail: string;
  tier: string;
  status: string;
  provider: string | null;
  priceCents: number;
  testMode: boolean;
  refundNeeded: boolean;
  stripePaymentIntent: string | null;
  error: string | null;
  attempts: number;
  createdAt: string;
  paidAt: string | null;
};

const qs = (q?: string) => (q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : "");

export const adminOverview = () => hostFetch<AdminOverview>("/admin/overview");
export const adminUsers = (q?: string) => hostFetch<{ users: AdminUser[] }>(`/admin/users${qs(q)}`);
export const adminEvents = (q?: string) => hostFetch<{ events: AdminEvent[] }>(`/admin/events${qs(q)}`);
export const adminVideoOrders = (refundNeeded = false) =>
  hostFetch<{ orders: AdminVideoOrder[] }>(`/admin/video-invites${refundNeeded ? "?refundNeeded=1" : ""}`);
export const adminSetFlags = (
  id: string,
  flags: { isInternal?: boolean; internalLabel?: string | null; markedTest?: boolean },
) => hostFetch(`/admin/users/${id}/flags`, { method: "POST", body: JSON.stringify(flags) });
export const adminMarkRefunded = (id: string) => hostFetch(`/admin/video-invites/${id}/refunded`, { method: "POST" });

// Printed cards report (GET /admin/print). Test orders and our own accounts
// are left out; money is in cents. Nulls mean "nothing to divide by yet".
export type AdminPrintSummary = {
  orders: number;
  cards: number;
  retailCents: number;
  costedOrders: number;
  costedRetailCents: number;
  costCents: number;
  eventsCreated: number;
  eventsWithPrint: number;
  marginCents: number;
  marginPerOrderCents: number | null;
  marginPerCardCents: number | null;
  attachRate: number | null;
  cardsPerOrder: number | null;
  uncostedOrders: number;
  /** All-time orders with refund_needed set (ops refunds in Stripe). */
  refundNeeded: number;
};

export type AdminPrintMonth = {
  month: string;
  provider: string;
  country: string;
  orders: number;
  cards: number;
  retailCents: number;
  costCents: number;
  marginCents: number;
};

export type AdminPrintOrder = {
  id: string;
  /** "event" (an invitation) or "greeting" (holiday cards). */
  source?: string;
  /** Mixed orders: set on the cards-to-hand-out row, the id of the order it belongs to. */
  partOf?: string | null;
  eventId: string | null;
  eventTitle: string;
  provider: string;
  mode: string;
  quantity: number;
  retailCents: number;
  costCents: number | null;
  marginCents: number | null;
  status: string;
  refundNeeded: boolean;
  createdAt: string;
};

/** Holiday cards (orders from a greeting): already inside `summary`, shown on their own too. */
export type AdminPrintHoliday = {
  orders: number;
  cards: number;
  retailCents: number;
  costedRetailCents: number;
  costCents: number;
  marginCents: number;
  shareOfRetail: number | null;
};

export type AdminPrintReport = {
  days: number | null;
  summary: AdminPrintSummary;
  holiday?: AdminPrintHoliday;
  monthly: AdminPrintMonth[];
  recent: AdminPrintOrder[];
  /** Admin-only business cards (our own spend, never revenue), newest first. */
  businessCards?: {
    id: string;
    orderedBy: string;
    company: string | null;
    quantity: number;
    chargeCents: number;
    costCents: number | null;
    status: string;
    testMode: boolean;
    refundNeeded: boolean;
    trackingUrl: string | null;
    createdAt: string;
  }[];
};

export type FundingIssue = { id: string; orderId: string | null; createdAt: string | null; detail: string };
export type ProviderFunding = { configured: boolean; ok: boolean; issues: FundingIssue[]; error: string | null };
export type AdminPrintFunding = { checkedAt: string; lob: ProviderFunding; gelato: ProviderFunding };

export type MetaCampaignStats = {
  id: string | null;
  name: string;
  spendCents: number;
  impressions: number;
  reach: number;
  linkClicks: number;
  landingPageViews: number;
  costPerLandingPageViewCents: number | null;
  from: string | null;
  to: string | null;
};
export type AdminMarketing = {
  sources: { source: string | null; medium: string | null; campaign: string | null; total: number; last7: number; last30: number }[];
  meta: { configured: false } | { configured: true; accountId: string; campaigns: MetaCampaignStats[]; error: string | null; checkedAt: string };
  metaSignups: number;
  metaSpendCents: number;
  costPerMetaSignupCents: number | null;
};

/** Marketing: real sign-ups by first-touch source, and Meta ads results when configured. */
export const adminMarketing = () => hostFetch<AdminMarketing>("/admin/marketing");

/** Printer accounts: live mail held because Lob Credits ran out or Gelato couldn't charge us. */
export const adminPrintFunding = (fresh = false) => hostFetch<AdminPrintFunding>(`/admin/print/funding${fresh ? "?fresh=1" : ""}`);

export const adminPrint = (days?: number) => hostFetch<AdminPrintReport>(`/admin/print${days ? `?days=${days}` : ""}`);

// --- Cash gifts (CASH_GIFTS in the API; 404 = not available to this account) --

export type GiftAccount = {
  /** live = real money; test = Stripe TEST mode (admin testing as host / test host). */
  mode: "live" | "test";
  status: "none" | "needs_info" | "pending" | "ready";
  available: boolean;
  reason?: "test_unavailable" | "not_configured";
};

export type EventGift = {
  id: string;
  guestName: string | null;
  guestMessage: string | null;
  amountCents: number;
  status: string;
  testMode: boolean;
  paidAt: string | null;
};

export type EventGifts = {
  enabled: boolean;
  suggestedCents: number[];
  message: string | null;
  limits: { minCents: number; maxCents: number; eventDailyCapCents: number };
  receivedCents: number;
  gifts: EventGift[];
};

/** Null when cash gifts are switched off for this account (the API answers 404). */
export async function getGiftAccount(): Promise<GiftAccount | null> {
  try {
    return await hostFetch<GiftAccount>("/gifts/account");
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export const startGiftOnboarding = (eventId: string) =>
  hostFetch<{ url: string }>("/gifts/account/onboard", { method: "POST", body: JSON.stringify({ eventId }) });

export const openGiftDashboard = () => hostFetch<{ url: string }>("/gifts/account/dashboard", { method: "POST" });

export const getEventGifts = (eventId: string) => hostFetch<EventGifts>(`/events/${eventId}/gifts`);

export const updateEventGifts = (
  eventId: string,
  patch: { enabled?: boolean; suggestedCents?: number[]; message?: string | null },
) => hostFetch<{ enabled: boolean }>(`/events/${eventId}/gifts`, { method: "PATCH", body: JSON.stringify(patch) });

export type AdminGift = {
  id: string;
  eventTitle: string;
  hostEmail: string;
  guestName: string | null;
  amountCents: number;
  platformFeeCents: number;
  totalCents: number;
  status: string;
  testMode: boolean;
  stripePaymentIntent: string | null;
  destinationAccount: string;
  createdAt: string;
  paidAt: string | null;
  disputedAt: string | null;
};

export const adminGifts = () => hostFetch<{ gifts: AdminGift[] }>("/admin/gifts");

// --- Printed cards (PRINT_US on | admins | off; routes 404 when off) ---------

export type PrintMode = "mail_to_guests" | "ship_to_host";
export type PrintProductId = "print-5x7" | "print-6x9" | "print-6x9-landscape";

export type PrintAddress = {
  name: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string;
  postalCode: string;
  country: string;
};

export type PrintOrderView = {
  id: string;
  mode: PrintMode;
  product: PrintProductId;
  quantity: number;
  totalCents: number;
  retailCents: number;
  state: string;
  status: string;
  sendDate: string;
  trackingUrl: string | null;
  refundNeeded: boolean;
  testMode: boolean;
  cancellable: boolean;
  createdAt: string;
  shipTo: { name: string; city: string; region: string } | null;
  items: { id: string; guestId: string | null; contactId?: string | null; name: string; city: string; region: string; status: string; trackingUrl: string | null }[];
  /** "event" or "greeting" (holiday cards). */
  source?: string;
  /**
   * Mixed orders (postcards + cards to hand out, one checkout): the hand-out
   * pack, with its own status and tracking. state/status/total above cover both.
   */
  pack?: PrintPackView | null;
  /** Mixed orders: the postcards on their own. */
  postcards?: { state: string; status: string; totalCents: number; trackingUrl: string | null } | null;
};

export type PrintPackView = {
  id: string;
  quantity: number;
  packs: number;
  totalCents: number;
  state: string;
  status: string;
  sendDate: string;
  trackingUrl: string | null;
  cancellable: boolean;
  shipTo: { name: string; city: string; region: string } | null;
};

/** What is stored for someone who can't be mailed yet (maybe partial). */
export type StoredPrintAddress = {
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
};

export type UnmailablePerson = { id: string; name: string; address?: StoredPrintAddress };

export type PrintInfo = {
  enabled: true;
  testMode: boolean;
  eventStartsAt: string;
  today: string;
  modes: Record<
    PrintMode,
    { available: boolean; reason: string | null; products: PrintProductId[]; unitCents: number; minCards: number; cardStep?: number; cutoffDays: number }
  >;
  guests: {
    ready: { id: string; name: string; city: string; region: string; address?: StoredPrintAddress; verified: boolean }[];
    missing: UnmailablePerson[];
    undeliverable: UnmailablePerson[];
  };
  hostAddress: PrintAddress | null;
  defaultBackMessage: string;
  orders: PrintOrderView[];
  /** "Save for later" (lib/printDraft.ts parses it); null when none. */
  draft?: unknown;
};

export type PrintQuote = {
  mode: PrintMode;
  quantity: number;
  sendDate: string;
  minCards: number;
  cardStep?: number;
  unitCents?: number;
  retailCents?: number;
  totalCents?: number;
  taxIncluded?: boolean;
  problem?: string;
  testMode: boolean;
  delivery: { earliest: string; latest: string; estimated: boolean };
  cutoff: { result: "ok" | "warn" | "block"; reason: string | null };
};

/** Null when printing is switched off for this account (the API answers 404). */
export async function getPrintInfo(eventId: string): Promise<PrintInfo | null> {
  try {
    return await hostFetch<PrintInfo>(`/events/${eventId}/print`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export const getPrintQuote = (eventId: string, mode: PrintMode, sendDate: string, quantity?: number) =>
  hostFetch<PrintQuote>(
    `/events/${eventId}/print/quote?${new URLSearchParams({ mode, sendDate, ...(quantity ? { quantity: String(quantity) } : {}) })}`,
  );

export const verifyPrintAddresses = (eventId: string) =>
  hostFetch<{ checked: number; deliverable: number; undeliverable: number }>(`/events/${eventId}/print/verify-addresses`, { method: "POST" });

/** Puts the print-size PNG (renderPrintPng) straight into R2 and returns its key. */
export async function uploadPrintArtwork(eventId: string, png: Blob): Promise<string> {
  const { key, uploadUrl } = await hostFetch<{ key: string; uploadUrl: string }>(`/events/${eventId}/print/artwork/presign-upload`, {
    method: "POST",
    body: JSON.stringify({ contentType: "image/png" }),
  });
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "content-type": "image/png" }, body: png });
  if (!put.ok) throw new ApiError(put.status, "upload_failed");
  return key;
}

export const startPrintCheckout = (
  eventId: string,
  input: {
    mode: PrintMode;
    product: PrintProductId;
    sendDate: string;
    artworkKey: string;
    backMessage?: string | null;
    quantity?: number;
    shipTo?: { name: string; addressLine1: string; addressLine2?: string | null; city: string; region: string; postalCode: string } | null;
  },
) => hostFetch<{ checkoutUrl: string; orderId: string }>(`/events/${eventId}/print/checkout`, { method: "POST", body: JSON.stringify(input) });

/** Price of a mixed order: postcards x price + packs x pack price, one total. */
export type MixedPrintQuote = {
  mode: "mixed";
  sendDate: string;
  postcards: number;
  packCards: number;
  testMode: boolean;
  lines?: { mode: PrintMode; quantity: number; packs: number | null; unitCents: number; packCents: number | null; retailCents: number }[];
  retailCents?: number;
  totalCents?: number;
  taxIncluded?: boolean;
  problem?: string;
  problemMode?: PrintMode | null;
  /** Each part's own delivery window and cutoff. */
  parts: PrintQuote[];
  /** The worst part's cutoff. */
  cutoff: { result: "ok" | "warn" | "block"; reason: string | null; mode: PrintMode | null };
};

export type MixedCheckoutInput = {
  product: "print-6x9" | "print-6x9-landscape";
  sendDate: string;
  artworkKey: string | null;
  packArtworkKey: string | null;
  backMessage?: string | null;
  /** Guest ids (events) or contact ids (greetings) set to "Mail it". */
  mailTo: string[];
  /** Cards to hand out myself, in packs of 10 (0 = none). */
  packCards: number;
  shipTo?: { name: string; addressLine1: string; addressLine2: string | null; city: string; region: string; postalCode: string } | null;
};

export const getMixedPrintQuote = (eventId: string, sendDate: string, postcards: number, packCards: number) =>
  hostFetch<MixedPrintQuote>(
    `/events/${eventId}/print/mixed-quote?${new URLSearchParams({ sendDate, postcards: String(postcards), packCards: String(packCards) })}`,
  );

export const startMixedPrintCheckout = (eventId: string, input: MixedCheckoutInput) =>
  hostFetch<{ checkoutUrl: string; orderId: string }>(`/events/${eventId}/print/checkout`, {
    method: "POST",
    body: JSON.stringify({ mode: "mixed", ...input }),
  });

export const cancelPrintOrder = (eventId: string, orderId: string) =>
  hostFetch<{ cancelled: boolean; partial?: boolean; refund: boolean }>(`/events/${eventId}/print/orders/${orderId}/cancel`, { method: "POST" });

// --- Holiday cards: the host's address book (behind PRINT_US; 404 when off) ---

export type Contact = {
  id: string;
  name: string;
  email: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  hasAddress: boolean;
  addressVerifiedAt: string | null;
  addressDeliverable: boolean | null;
  createdAt: string;
  updatedAt: string;
};

export type ContactInput = { name: string; email?: string | null } & Partial<MailingAddress>;

export type ContactsAdded = {
  added: number;
  skipped: number;
  overLimit: number;
  problems: { index: number; reason: string }[];
  contacts: Contact[];
};

/** Null when printing (and so the address book) is off for this account. */
export async function listContacts(): Promise<{ contacts: Contact[]; max: number } | null> {
  try {
    return await hostFetch<{ contacts: Contact[]; max: number }>("/me/contacts");
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export const addContacts = (contacts: ContactInput[]) =>
  hostFetch<ContactsAdded>("/me/contacts", { method: "POST", body: JSON.stringify({ contacts }) });

export const addContactsFromEvent = (eventId: string) =>
  hostFetch<ContactsAdded & { guests: number; withAddress: number }>("/me/contacts/from-event", {
    method: "POST",
    body: JSON.stringify({ eventId }),
  });

export const updateContact = (id: string, input: ContactInput) =>
  hostFetch<Contact>(`/me/contacts/${id}`, { method: "PATCH", body: JSON.stringify(input) });

export const deleteContact = (id: string) => hostFetch<void>(`/me/contacts/${id}`, { method: "DELETE" });

// --- Holiday cards: a greeting printed and mailed to contacts (PRINT_US; 404 when off) ---

export type HolidaySeason = { occasion: "new_year"; label: string; arriveBy: string; orderBy: string; estimated: true };

export type GreetingPrintInfo = Omit<PrintInfo, "guests" | "eventStartsAt"> & {
  season: HolidaySeason | null;
  contacts: PrintInfo["guests"];
};

/** Null when printing is off for this account. */
export async function getPrintSeason(): Promise<{ today: string; season: HolidaySeason | null } | null> {
  try {
    return await hostFetch<{ today: string; season: HolidaySeason | null }>("/print/season");
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/** "Save for later" on a print page: kept on the server, so it works on any device. */
export const savePrintDraftRemote = (kind: "event" | "greeting", id: string, draft: object) =>
  hostFetch<{ ok: true }>(`/${kind === "event" ? "events" : "greetings"}/${id}/print/draft`, { method: "PUT", body: JSON.stringify({ draft }) });

export const deletePrintDraftRemote = (kind: "event" | "greeting", id: string) =>
  hostFetch<void>(`/${kind === "event" ? "events" : "greetings"}/${id}/print/draft`, { method: "DELETE" });

/** Null when printing is off for this account (or the greeting isn't theirs). */
export async function getGreetingPrintInfo(greetingId: string): Promise<GreetingPrintInfo | null> {
  try {
    return await hostFetch<GreetingPrintInfo>(`/greetings/${greetingId}/print`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export const getGreetingPrintQuote = (greetingId: string, mode: PrintMode, sendDate: string, quantity?: number, arriveBy?: string) =>
  hostFetch<PrintQuote>(
    `/greetings/${greetingId}/print/quote?${new URLSearchParams({
      mode,
      sendDate,
      ...(quantity ? { quantity: String(quantity) } : {}),
      ...(arriveBy ? { arriveBy } : {}),
    })}`,
  );

export async function uploadGreetingPrintArtwork(greetingId: string, png: Blob): Promise<string> {
  const { key, uploadUrl } = await hostFetch<{ key: string; uploadUrl: string }>(`/greetings/${greetingId}/print/artwork/presign-upload`, {
    method: "POST",
    body: JSON.stringify({ contentType: "image/png" }),
  });
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "content-type": "image/png" }, body: png });
  if (!put.ok) throw new ApiError(put.status, "upload_failed");
  return key;
}

export const startGreetingPrintCheckout = (
  greetingId: string,
  input: {
    mode: PrintMode;
    product: PrintProductId;
    sendDate: string;
    arriveBy?: string | null;
    artworkKey: string;
    backMessage?: string | null;
    contactIds?: string[] | null;
    quantity?: number;
    shipTo?: { name: string; addressLine1: string; addressLine2: string | null; city: string; region: string; postalCode: string };
  },
) => hostFetch<{ checkoutUrl: string; orderId: string }>(`/greetings/${greetingId}/print/checkout`, { method: "POST", body: JSON.stringify(input) });

export const getGreetingMixedPrintQuote = (greetingId: string, sendDate: string, postcards: number, packCards: number, arriveBy?: string) =>
  hostFetch<MixedPrintQuote>(
    `/greetings/${greetingId}/print/mixed-quote?${new URLSearchParams({
      sendDate,
      postcards: String(postcards),
      packCards: String(packCards),
      ...(arriveBy ? { arriveBy } : {}),
    })}`,
  );

export const startGreetingMixedPrintCheckout = (greetingId: string, input: MixedCheckoutInput & { arriveBy?: string | null }) =>
  hostFetch<{ checkoutUrl: string; orderId: string }>(`/greetings/${greetingId}/print/checkout`, {
    method: "POST",
    body: JSON.stringify({ mode: "mixed", ...input }),
  });

export const cancelGreetingPrintOrder = (greetingId: string, orderId: string) =>
  hostFetch<{ cancelled: boolean; partial?: boolean; refund: boolean }>(`/greetings/${greetingId}/print/orders/${orderId}/cancel`, { method: "POST" });

// --- Business cards (admin only, whatever PRINT_US says; 404 for everyone else) ---

export type BusinessCardTemplate = "classic" | "bold" | "minimal";

export type BusinessCardFields = {
  name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  website: string;
  addressLine: string;
  template: BusinessCardTemplate;
};

export type BusinessCardOrder = PrintOrderView & {
  card: { name: string; company: string; template: string; design?: "template" | "upload" } | null;
};

export type BusinessCardInfo = {
  enabled: true;
  available: boolean;
  reason: "payments_off" | "not_configured" | null;
  testMode: boolean;
  today: string;
  defaults: BusinessCardFields;
  templates: BusinessCardTemplate[];
  quantities: number[];
  limits: Record<Exclude<keyof BusinessCardFields, "template">, number>;
  markupBps: number;
  /** "Upload my own": the file size cap and the resolution below which we warn. */
  upload?: { maxBytes: number; minDpi: number };
  hostAddress: PrintAddress | null;
  orders: BusinessCardOrder[];
};

/** A warning about an uploaded side (never blocks the order). */
export type BusinessCardUploadWarning =
  | { code: "vertical" }
  | { code: "aspect"; ratio: number; croppedPercent: number }
  | { code: "low_resolution"; dpi: number }
  | { code: "no_bleed" };

export type BusinessCardUploadInspection = {
  kind: "png" | "jpg" | "pdf";
  /** PDF: 1 or 2 (page 2 = the back). Images: 1. */
  pages: number;
  sides: { widthPx?: number; heightPx?: number; widthPt?: number; heightPt?: number; warnings: BusinessCardUploadWarning[] }[];
};

export type BusinessCardShippingOption = {
  shipmentMethodUid: string;
  name: string;
  priceCents: number;
  minDays: number;
  maxDays: number;
  type: string | null;
  /** The order total with this shipping (cards + shipping + markup). */
  retailCents: number;
};

export type BusinessCardQuote = {
  quantity: number;
  testMode: boolean;
  unitCents?: number;
  retailCents?: number;
  totalCents?: number;
  problem?: string;
  providerCostCents: number;
  productCostCents: number | null;
  shippingCostCents: number | null;
  markupBps: number;
  shipmentMethodUid: string | null;
  shippingOptions: BusinessCardShippingOption[];
  delivery: { earliest: string; latest: string; estimated: boolean };
};

export type BusinessCardShipTo = { name: string; addressLine1: string; addressLine2: string | null; city: string; region: string; postalCode: string };

/** Null for anyone but an admin (the API answers 404). */
export async function getBusinessCardInfo(): Promise<BusinessCardInfo | null> {
  try {
    return await hostFetch<BusinessCardInfo>("/print/business-cards");
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export const getBusinessCardQuote = (input: { quantity: number; shipTo: BusinessCardShipTo; shipmentMethodUid?: string | null }) =>
  hostFetch<BusinessCardQuote>("/print/business-cards/quote", { method: "POST", body: JSON.stringify(input) });

/** Puts the logo (PNG or JPEG) straight into R2 and returns its key. */
export async function uploadBusinessCardLogo(file: Blob, contentType: "image/png" | "image/jpeg"): Promise<string> {
  const { key, uploadUrl } = await hostFetch<{ key: string; uploadUrl: string }>("/print/business-cards/logo/presign-upload", {
    method: "POST",
    body: JSON.stringify({ contentType }),
  });
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "content-type": contentType }, body: file });
  if (!put.ok) throw new ApiError(put.status, "upload_failed");
  return key;
}

export type BusinessCardUploadType = "image/png" | "image/jpeg" | "application/pdf";

/** Puts an uploaded card side (PNG, JPEG or PDF) straight into R2 and returns its key. */
export async function uploadBusinessCardFile(file: Blob, contentType: BusinessCardUploadType): Promise<string> {
  const { key, uploadUrl } = await hostFetch<{ key: string; uploadUrl: string }>("/print/business-cards/upload/presign-upload", {
    method: "POST",
    body: JSON.stringify({ contentType, size: file.size }),
  });
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "content-type": contentType }, body: file });
  if (!put.ok) throw new ApiError(put.status, "upload_failed");
  return key;
}

export const inspectBusinessCardUpload = (key: string, side: "front" | "back") =>
  hostFetch<BusinessCardUploadInspection>("/print/business-cards/upload/inspect", { method: "POST", body: JSON.stringify({ key, side }) });

export const startBusinessCardCheckout = (input: {
  design?: "template" | "upload";
  card: BusinessCardFields | null;
  upload?: { frontKey: string; backKey: string | null } | null;
  logoKey: string | null;
  quantity: number;
  shipTo: BusinessCardShipTo;
  shipmentMethodUid: string | null;
}) => hostFetch<{ checkoutUrl: string; orderId: string }>("/print/business-cards/checkout", { method: "POST", body: JSON.stringify(input) });

export const cancelBusinessCardOrder = (orderId: string) =>
  hostFetch<{ cancelled: boolean; refund: boolean }>(`/print/business-cards/orders/${orderId}/cancel`, { method: "POST" });

// --- Animated card MP4 (lib/animatedCard.ts, api/src/routes/animatedCards.ts) --

/**
 * Uploads the overlay PNG (the card with the clip's area transparent) and asks
 * the API for the MP4. Returns the first status: "ready" straight from the
 * cache, or "rendering" (poll getAnimatedCard with the key).
 */
export async function requestAnimatedCard(
  target: AnimatedTarget,
  overlay: Blob,
  clip?: { category: string; slug: string } | null,
  /** Events: false = a one-off (Download video) that must not become the
   *  video "Share invitation" sends for the saved card. */
  latest = true,
): Promise<AnimatedStatus> {
  const base = animatedCardPath(target);
  const { key, uploadUrl } = await hostFetch<{ key: string; uploadUrl: string }>(`${base}/overlay`, {
    method: "POST",
    body: JSON.stringify({ size: overlay.size }),
  });
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "content-type": "image/png" }, body: overlay });
  if (!put.ok) throw new ApiError(put.status, "upload_failed");
  return hostFetch<AnimatedStatus>(base, {
    method: "POST",
    body: JSON.stringify({ overlayKey: key, clip: clip ?? null, latest }),
  });
}

/** Status of one MP4 (key), or of the newest render for an event/greeting. */
export const getAnimatedCard = (target: AnimatedTarget, key?: string) =>
  hostFetch<AnimatedStatus>(
    `${animatedCardPath(target)}${key ? `?key=${encodeURIComponent(key)}` : ""}`,
  );

/**
 * Polls until the MP4 is ready (returns its presigned URL) or fails/times out
 * (throws). `isCancelled` stops quietly when the component went away.
 */
export async function waitForAnimatedCard(
  target: AnimatedTarget,
  first: AnimatedStatus,
  isCancelled: () => boolean = () => false,
): Promise<string> {
  let s = first;
  for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
    if (s.status === "ready") return s.url;
    if (s.status !== "rendering" || !s.key) throw new ApiError(500, `animated_${s.status}`);
    await new Promise((r) => setTimeout(r, pollDelayMs(attempt)));
    if (isCancelled()) throw new ApiError(499, "cancelled");
    s = await getAnimatedCard(target, s.key);
  }
  throw new ApiError(504, "animated_timeout");
}

/** Downloads a ready MP4 into a File the share sheet can take. */
export async function fetchVideoFile(url: string, name: string): Promise<File> {
  const res = await fetch(url);
  if (!res.ok) throw new ApiError(res.status, "video_fetch_failed");
  const blob = await res.blob();
  return new File([blob], name, { type: "video/mp4" });
}

/** Overlay -> MP4 File in one go (render on demand, wait, download). */
export async function makeAnimatedVideoFile(
  target: AnimatedTarget,
  overlay: Blob,
  name: string,
  opts: { clip?: { category: string; slug: string } | null; latest?: boolean; isCancelled?: () => boolean } = {},
): Promise<File> {
  const first = await requestAnimatedCard(target, overlay, opts.clip, opts.latest ?? true);
  const url = await waitForAnimatedCard(target, first, opts.isCancelled);
  return fetchVideoFile(url, name);
}
