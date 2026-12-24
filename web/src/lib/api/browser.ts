"use client";

// Browser-side calls go to the public, Cloudflare-proxied hostname. The
// orange-to-orange restriction that forces server-side code onto
// INTERNAL_API_URL does not apply here — a real browser is not a same-account
// Worker.
import { deviceId } from "../referral";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    // Declared only when a body is actually sent — see the note in host.ts.
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });

  if (!res.ok) {
    // The API answers with { error: "<code>" }; surface the code so callers can
    // map it to a specific message ("at_capacity" reads very differently from a
    // generic failure) without parsing prose.
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, body?.error ?? "request_failed");
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export type RsvpInput = {
  token?: string;
  name?: string;
  email?: string | null;
  /** Open link only: the API ignores it for an invited guest. */
  phone?: string | null;
  status: "attending" | "declined" | "maybe";
  plusOnes: number;
  plusOneNames?: string[];
  dietaryNotes?: string | null;
  message?: string | null;
  // Answers to the host's custom questions, keyed by question id.
  answers?: Record<string, string>;
  // Mailing address, only when the host asks for one (printed cards).
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  // Cloudflare Turnstile token. Only sent on the open-public RSVP path (no
  // invite token); the API only checks it there.
  "cf-turnstile-response"?: string;
};

export type RsvpResult = {
  ok: true;
  // "waitlisted": they said going, but the event is full or the host approves
  // each reply first.
  status: "attending" | "declined" | "maybe" | "waitlisted";
  waitlistReason?: "capacity" | "approval" | null;
  plusOnes: number;
  plusOneNames: string[] | null;
  name: string;
  email: string | null;
  inviteToken?: string;
};

export function submitRsvp(slug: string, input: RsvpInput) {
  // The random device id (lib/referral.ts, a salted hash on the server) and
  // the browser's sign-in, if any, tell the API who answered: a host's own
  // test reply isn't a real guest, and a signed-in guest's reply counts as
  // their account's first activity. Guests still need no account.
  const dev = deviceId();
  let access: string | null = null;
  try {
    access = window.localStorage.getItem("ev_access_token"); // host.ts ACCESS_KEY
  } catch {
    /* storage blocked: answer without it */
  }
  return request<RsvpResult>(`/public/events/${encodeURIComponent(slug)}/rsvp`, {
    method: "POST",
    body: JSON.stringify({ ...input, ...(dev ? { deviceId: dev } : {}) }),
    ...(access ? { headers: { authorization: `Bearer ${access}` } } : {}),
  });
}

/** A guest's cash gift: returns the Stripe Checkout URL to send them to. */
export function startGift(slug: string, input: { amountCents: number; name?: string | null; message?: string | null }) {
  return request<{ checkoutUrl: string }>(`/public/events/${encodeURIComponent(slug)}/gift`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export type GuestbookInput = {
  token?: string;
  authorName?: string;
  body?: string | null;
  imageKey?: string | null;
  // Contact address only. Attendance belongs to the RSVP form — collecting it
  // here as well meant two write paths into the same guest data.
  email?: string | null;
  // Cloudflare Turnstile token (the API gates every public guestbook post).
  "cf-turnstile-response"?: string;
};

export function postGuestbookEntry(slug: string, input: GuestbookInput) {
  return request<{
    id: string;
    authorName: string;
    body: string | null;
    createdAt: string;
  }>(`/public/events/${encodeURIComponent(slug)}/guestbook`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// Two steps: ask the API for a presigned PUT, then upload straight to R2. The
// file never passes through the API, which is what keeps a 10MB photo from
// occupying a Fastify worker for the duration of a phone's upload.
export async function uploadGuestbookPhoto(slug: string, file: File): Promise<string> {
  const { key, uploadUrl } = await request<{ key: string; uploadUrl: string }>(
    `/public/events/${encodeURIComponent(slug)}/guestbook/presign-upload`,
    { method: "POST", body: JSON.stringify({ contentType: file.type }) },
  );

  const put = await fetch(uploadUrl, {
    method: "PUT",
    // Must match the content type pinned into the signature, or R2 rejects it.
    headers: { "content-type": file.type },
    body: file,
  });
  if (!put.ok) throw new ApiError(put.status, "upload_failed");

  return key;
}

export type ContactInput = {
  name: string;
  email: string;
  message: string;
  // Honeypot — hidden on the form, so only bots fill it in.
  website?: string;
};

export function sendContact(input: ContactInput) {
  return request<void>("/contact", { method: "POST", body: JSON.stringify(input) });
}
