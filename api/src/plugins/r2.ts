import crypto from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../env.js";

// R2 is S3-compatible; the AWS SDK v3 client works against it unchanged by
// pointing endpoint at the account's R2 endpoint and using region "auto".
export const r2 = new S3Client({
  region: "auto",
  endpoint: env.R2_ENDPOINT,
  // Required for presigned PUTs. Since v3.729 the SDK defaults this to
  // "WHEN_SUPPORTED", which computes an x-amz-checksum-crc32 at *signing* time —
  // when there is no body yet — and bakes CRC32("") into the signed query
  // string. The browser then PUTs real bytes and R2 rejects the mismatch. The
  // signature already pins bucket, key and content type, so dropping the
  // checksum costs no integrity we were relying on.
  requestChecksumCalculation: "WHEN_REQUIRED",
  credentials: {
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  },
});

const UPLOAD_URL_TTL_SECONDS = 5 * 60;
const DOWNLOAD_URL_TTL_SECONDS = 10 * 60;

// Only these land in a browser <img>; anything else a guest tries to upload is
// rejected before a presigned URL is issued. Enforced again by ContentType
// being pinned into the signature below, so the client can't sign for image/png
// and then PUT an HTML file (which would otherwise be servable from the bucket
// domain if one is ever attached).
export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number];

export function isAllowedImageType(t: string): t is AllowedImageType {
  return (ALLOWED_IMAGE_TYPES as readonly string[]).includes(t);
}

export function presignUpload(key: string, contentType: AllowedImageType): Promise<string> {
  return getSignedUrl(
    r2,
    new PutObjectCommand({ Bucket: env.R2_BUCKET, Key: key, ContentType: contentType }),
    { expiresIn: UPLOAD_URL_TTL_SECONDS },
  );
}

export function presignDownload(key: string): Promise<string> {
  return getSignedUrl(r2, new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: key }), {
    expiresIn: DOWNLOAD_URL_TTL_SECONDS,
  });
}

// Best-effort delete — called when a cover image is replaced or a guestbook
// post is removed, so the object doesn't outlive its metadata row.
export async function deleteObject(key: string): Promise<void> {
  await r2.send(new DeleteObjectCommand({ Bucket: env.R2_BUCKET, Key: key }));
}

// ---------------------------------------------------------------------------
// Key layout. Every key is prefixed by the resource that owns it, so an
// authorization check is a string comparison and never a bucket listing:
//
//   events/<eventId>/cover/<uuid>.<ext>         host-uploaded cover art
//   events/<eventId>/card/<uuid>.<ext>          flattened invitation cards
//   events/<eventId>/own-card/<uuid>.<ext>      host's own uploaded card art
//   events/<eventId>/guestbook/<uuid>.<ext>     guest-uploaded wall photos
//   templates/<templateKey>/preview.<ext>       shipped template previews
//
// A host may presign under events/<id>/ only for an event they own; a guest may
// presign under events/<id>/guestbook/ only for a published event they hold a
// link to. Both checks live in the routes — this module never authorizes.
// ---------------------------------------------------------------------------

export function coverImageKey(eventId: string, ext: string): string {
  return `events/${eventId}/cover/${crypto.randomUUID()}.${ext}`;
}

// A fresh uuid per export rather than a fixed `card.png`: the key is what the
// link-preview crawlers and every WhatsApp thread already hold, and overwriting
// one in place would leave them serving a stale image from cache while the host
// swears they changed it.
export function shareCardKey(eventId: string, ext: string): string {
  return `events/${eventId}/card/${crypto.randomUUID()}.${ext}`;
}

// The host's own finished card ("Upload your own card"), kept as uploaded so
// the layout can be changed later without asking for the file again. A fresh
// uuid per upload, like the card itself.
export function ownCardKey(eventId: string, ext: string): string {
  return `events/${eventId}/own-card/${crypto.randomUUID()}.${ext}`;
}

export function guestbookImageKey(eventId: string, ext: string): string {
  return `events/${eventId}/guestbook/${crypto.randomUUID()}.${ext}`;
}

// A greeting's host-uploaded photo. Its own prefix, outside events/, so the
// same ownership-by-prefix check works via a greeting lookup rather than an
// event one. A fresh uuid per upload so a replaced photo gets a new key (old
// read URLs and any cached copy keep resolving to the old bytes).
export function greetingPhotoKey(greetingId: string, ext: string): string {
  return `greetings/${greetingId}/photo/${crypto.randomUUID()}.${ext}`;
}

// The greeting id a key belongs to, or null if the key isn't a greeting key.
export function greetingIdForKey(key: string): string | null {
  const m = /^greetings\/([0-9a-f-]{36})\//i.exec(key);
  return m ? m[1] : null;
}

// A looping background video for an "animated" template's occasion category
// (api/src/db/seed.ts TEMPLATES[].animated, uploaded by a one-off script —
// see git history for api/upload-animated-bg.mjs). Shared across every host
// and every template in that category, not owned by any one resource, so it
// lives under its own top-level prefix rather than events/ or greetings/.
export function animatedBgKey(category: string, slug = "background"): string {
  return `templates/animated-bg/${category}/${slug}.mp4`;
}

// Guards /storage/presign-download: lets any authenticated host read these
// (they're public template assets, not host data), without the per-resource
// ownership checks events/greetings keys need.
export function isAnimatedBgKey(key: string): boolean {
  return /^templates\/animated-bg\/[a-z0-9-]+\/[a-z0-9-]+\.mp4$/i.test(key);
}

// Every curated background clip per category (uploaded by
// scripts/upload-animated-bg.mjs) — plain scenic loops, NO pandas. The old
// per-category panda `background` clip is parked in R2, referenced by
// nothing ("keep panda videos aside"). Hardcoded rather than listed from R2
// on every request: the set only changes when someone uploads more and edits
// this AND the web mirror (web/src/lib/animatedBg.ts, which also carries the
// display names and poster thumbnails).
// "panda-1..5" are the panda invitation clips (2026-12-02): muted 540w
// re-encodes of the same MP4s the panda voiceover maker narrates over
// (pandaVideoKey below holds the full-size originals). Used ONLY by the
// panda video maker, never as a card backdrop.
export const PANDA_BG_SLUGS = ["panda-1", "panda-2", "panda-3", "panda-4", "panda-5"];

// Festivals with their OWN panda clip set (2026-12-06), stored beside the
// categories at templates/panda-video/<occasion>/panda-N.mp4. The category
// (festival) still picks the music; a missing occasion clip falls back to the
// category's clip, so a set can be uploaded at any time.
export const PANDA_OCCASIONS = ["holi", "ganesh", "navratri", "rakhi", "eid", "hanukkah", "kwanzaa", "winter"];

export const ANIMATED_BG_VARIANTS: Record<string, string[]> = {
  baby: ["balloon", "bunting-flowe", "nursery-sky", "pastel-rainbo", "watercolor-an"],
  birthday: ["balloons-clouds", "cake-sprinkles", "candle-sparkle", "confetti", "streamers-light"],
  business: ["blue-w", "geometric-minim", "navy-gold-wave", "network-dots", "skyline-sunrise"],
  christmas: ["fireplace-stocking", "jingle-bells", "lantern-snow", "ornaments-ligh", "snow-globe"],
  festival: ["diyas", "holi-colors", "marigold-garlan", "rangoli-bloom", "temple-bells"],
  housewarming: ["decorated-door", "fireplace", "garden-path", "gold-house", "griha-pravesh"],
  newyear: ["champagne-bubble", "confetti-skyline", "fireworks-bubbles", "midnight-clock", "sparklers-glitter"],
  party: ["balloons-fairy-lig", "bubbles", "confetti-streamers", "disco-neon", "spotlights-sangeet"],
  thanksgiving: ["autumn-tree", "harvest-wre", "leaves-falling", "rustic-table", "wheat-candle"],
  wedding: ["flowers", "garden-dusk", "gold-arch", "mandap-florals", "silk-drapes"],
};

// The full-size panda clip the voiceover maker narrates over — the original
// upload, with its own audio, as opposed to the muted 540w animated-bg
// re-encode of the same video. Shared template assets like animated-bg.
export function pandaVideoKey(category: string, slug: string): string {
  return `templates/panda-video/${category}/${slug}.mp4`;
}

// A host's finished panda video export. Under the host's id so account
// deletion can sweep the prefix (deletePandaVideoObjects below), mirroring
// how events/<id>/ and greetings/<id>/ work.
export function pandaVideoResultKey(hostId: string, videoId: string): string {
  return `panda-videos/${hostId}/${videoId}.mp4`;
}

// A still frame of the export, shown as the thumbnail in the share email. Same
// host prefix as the MP4, so deletePandaVideoObjects (account deletion) sweeps
// it too; the single-video delete removes it alongside the MP4.
export function pandaVideoPosterKey(hostId: string, videoId: string): string {
  return `panda-videos/${hostId}/${videoId}.jpg`;
}

/** Every panda video export one host made. Used by account deletion. */
export async function deletePandaVideoObjects(hostId: string): Promise<number> {
  return deleteByPrefix(`panda-videos/${hostId}/`);
}

/**
 * The seed every caller hashes: the event/greeting's own id PLUS its chosen
 * template, so switching between animated designs visibly changes the clip
 * (id alone kept every template in a category on the same video). Mirrored
 * client-side in web/src/lib/animatedBg.ts — keep the two in step.
 */
export function animatedBgSeed(
  id: string | null | undefined,
  templateId: string | null | undefined,
): string {
  return [id, templateId].filter(Boolean).join(":");
}

/**
 * Which of a category's clips a given event/greeting shows — deterministic
 * per `seed` (see animatedBgSeed), not random per page load or per viewer, so the
 * host's dashboard preview and every guest's view of the same invitation
 * agree, and the choice doesn't flicker on a refresh. A simple string hash is
 * enough: nothing here needs to be unpredictable, only stable and roughly
 * even across the five options. Mirrored client-side in
 * web/src/lib/animatedBg.ts — keep the two in step.
 */
export function pickAnimatedBgVariant(category: string, seed: string): string {
  const variants = ANIMATED_BG_VARIANTS[category];
  if (!variants || variants.length === 0) return "background";
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return variants[hash % variants.length];
}

/**
 * The clip a card actually shows: ONLY the host's explicit pick
 * (themeOverrides.animatedBg), validated against the catalog — an unknown
 * slug means no video, never an error. Designs themselves are static: the
 * old `templates.animated` curation flag no longer auto-starts a clip (that
 * era's surprise backdrop is what the explicit picker replaced). Returns a
 * presigned URL or null.
 */
export async function resolveAnimatedBgUrl(overrides: unknown): Promise<string | null> {
  const choice = (overrides as { animatedBg?: { category?: string; slug?: string } | null } | null)
    ?.animatedBg;
  if (!choice?.category || !choice.slug) return null;
  if (!ANIMATED_BG_VARIANTS[choice.category]?.includes(choice.slug)) return null;
  return presignDownload(animatedBgKey(choice.category, choice.slug)).catch(() => null);
}

// The rendered card for a scheduled "send later" greeting, frozen at schedule
// time. Under the greeting's own prefix, so deleteGreetingObjects and the
// ownership-by-prefix checks cover it with no extra code.
export function scheduledSendKey(greetingId: string, ext: string): string {
  return `greetings/${greetingId}/scheduled/${crypto.randomUUID()}.${ext}`;
}

// Stores bytes the API already holds (a decoded base64 card image) straight to
// R2. Separate from presignUpload, which is for bytes the browser holds.
export async function putObject(key: string, bytes: Buffer, contentType: string): Promise<void> {
  await r2.send(
    new PutObjectCommand({ Bucket: env.R2_BUCKET, Key: key, Body: bytes, ContentType: contentType }),
  );
}

// (getObjectBytes — reads an object back into memory — is defined below and
// reused by the scheduled-send job to inline the stored card into the email.)

// Video invites: the host's photo for the pro tier, and the finished MP4. Both
// under the event prefix, so presign-download's ownership check and account
// deletion (deleteEventObjects) cover them with no extra code.
export function videoPhotoKey(eventId: string, ext: string): string {
  return `events/${eventId}/video-photo/${crypto.randomUUID()}.${ext}`;
}

export function videoInviteKey(eventId: string): string {
  return `events/${eventId}/video/${crypto.randomUUID()}.mp4`;
}

export async function putVideo(key: string, bytes: Buffer): Promise<void> {
  await r2.send(
    new PutObjectCommand({ Bucket: env.R2_BUCKET, Key: key, Body: bytes, ContentType: "video/mp4" }),
  );
}

export function extForType(t: AllowedImageType): string {
  return t === "image/jpeg" ? "jpg" : t.slice("image/".length);
}

// Guards against a caller passing an arbitrary key to presign-download and
// reading someone else's object. Returns the event id a key belongs to, or null
// if the key isn't in a shape this app ever produces.
export function eventIdForKey(key: string): string | null {
  const m = /^events\/([0-9a-f-]{36})\//i.exec(key);
  return m ? m[1] : null;
}

// Every object under one event's prefix — cover, card and guestbook photos,
// including any orphan a failed upload or a replaced card left behind, which no
// database row points at any more. Used by account deletion, where "everything
// this host owns" must mean the bucket too, not just the rows.
//
// One DeleteObject per key rather than a batch DeleteObjects: the batch call
// needs a Content-MD5/checksum header that the WHEN_REQUIRED setting above
// would otherwise have to be reasoned about, and an event holds tens of
// objects, not thousands. Returns how many were deleted.
export async function deleteEventObjects(eventId: string): Promise<number> {
  return deleteByPrefix(`events/${eventId}/`);
}

// Everything under one greeting's prefix — its uploaded photo, plus any orphan
// a replaced photo left behind. Used by greeting deletion and account deletion,
// so a removed greeting doesn't leave the host's photo in the bucket.
export async function deleteGreetingObjects(greetingId: string): Promise<number> {
  return deleteByPrefix(`greetings/${greetingId}/`);
}

// Animated card MP4s (lib/animatedCard): overlays, MP4s and latest.json under
//   events/<id>/animated/, greetings/<id>/animated/ (both swept by the prefix
//   deletes above) and quick-cards/<hostId>/animated/ (Quick share has no
//   saved greeting; swept by account deletion via deleteQuickCardObjects).

/** Every Quick share animated card one host made. Used by account deletion. */
export async function deleteQuickCardObjects(hostId: string): Promise<number> {
  return deleteByPrefix(`quick-cards/${hostId}/`);
}

/** Deletes everything under one prefix (an animated-card folder). */
export async function deletePrefix(prefix: string): Promise<number> {
  return deleteByPrefix(prefix);
}

/** Keys and ages under a prefix (one page is plenty for an animated folder). */
export async function listObjects(prefix: string): Promise<{ key: string; lastModified: Date | null }[]> {
  const page = await r2.send(new ListObjectsV2Command({ Bucket: env.R2_BUCKET, Prefix: prefix, MaxKeys: 1000 }));
  return (page.Contents ?? [])
    .filter((o) => Boolean(o.Key))
    .map((o) => ({ key: o.Key!, lastModified: o.LastModified ?? null }));
}

async function deleteByPrefix(prefix: string): Promise<number> {
  let deleted = 0;
  let token: string | undefined;
  do {
    const page = await r2.send(
      new ListObjectsV2Command({ Bucket: env.R2_BUCKET, Prefix: prefix, ContinuationToken: token }),
    );
    for (const obj of page.Contents ?? []) {
      if (!obj.Key) continue;
      await deleteObject(obj.Key);
      deleted += 1;
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return deleted;
}

// --- Shared photo album (migration 0017, lib/features/album.ts) ------------
//   events/<eventId>/album/<uuid>.<ext>   host- and guest-uploaded album photos

export function albumImageKey(eventId: string, ext: string): string {
  return `events/${eventId}/album/${crypto.randomUUID()}.${ext}`;
}

// Like presignUpload, but with the exact byte length signed in: R2 refuses a
// PUT whose Content-Length differs, so the album's size cap holds even for a
// client that ignores the browser-side resize.
export function presignUploadSized(key: string, contentType: AllowedImageType | "application/pdf", size: number): Promise<string> {
  return getSignedUrl(
    r2,
    new PutObjectCommand({ Bucket: env.R2_BUCKET, Key: key, ContentType: contentType, ContentLength: size }),
    { expiresIn: UPLOAD_URL_TTL_SECONDS, signableHeaders: new Set(["content-length", "content-type"]) },
  );
}

/** Size and type of a stored object, or null when it does not exist. */
export async function headObject(key: string): Promise<{ size: number; contentType: string | null } | null> {
  try {
    const r = await r2.send(new HeadObjectCommand({ Bucket: env.R2_BUCKET, Key: key }));
    return { size: Number(r.ContentLength ?? 0), contentType: r.ContentType ?? null };
  } catch {
    return null;
  }
}

export async function getObjectBytes(key: string): Promise<Buffer> {
  const r = await r2.send(new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: key }));
  const bytes = await r.Body!.transformToByteArray();
  return Buffer.from(bytes);
}

// --- Printed cards (migration 0026, lib/print) ------------------------------
//   events/<eventId>/print/art/<uuid>.png        the browser's print-size render
//   events/<eventId>/print/<orderId>/front.pdf   what the provider prints
//   events/<eventId>/print/<orderId>/back.pdf    postcard back (mail to guests)
// Under the event prefix, so ownership checks and account deletion cover them.

export function printArtworkKey(eventId: string): string {
  return `events/${eventId}/print/art/${crypto.randomUUID()}.png`;
}

export function printPdfKey(eventId: string, orderId: string, side: "front" | "back"): string {
  return `events/${eventId}/print/${orderId}/${side}.pdf`;
}

// Holiday cards (migration 0027): the same files under the greeting's prefix,
//   greetings/<greetingId>/print/art/<uuid>.png and greetings/<greetingId>/print/<orderId>/<side>.pdf.
// Deleting a greeting sweeps greetings/<id>/, so the greeting delete route
// refuses while one of its print orders is not yet at the provider.

export function greetingPrintArtworkKey(greetingId: string): string {
  return `greetings/${greetingId}/print/art/${crypto.randomUUID()}.png`;
}

export function greetingPrintPdfKey(greetingId: string, orderId: string, side: "front" | "back"): string {
  return `greetings/${greetingId}/print/${orderId}/${side}.pdf`;
}

/** Print uploads are PNG at print size: a 6x9 at 300 DPI is a few MB. */
export const PRINT_ART_MAX_BYTES = 40 * 1024 * 1024;

/**
 * A longer-lived read URL for a print provider to fetch the PDFs. R2 has no
 * public bucket here, so the provider gets a presigned GET: 7 days, the SigV4
 * maximum, because Gelato may fetch files after the order is created.
 */
export function presignProviderDownload(key: string, seconds = 7 * 24 * 60 * 60): Promise<string> {
  return getSignedUrl(r2, new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: key }), { expiresIn: seconds });
}

// Business cards (admin only, migration 0028): under the admin's own prefix,
//   business-cards/<userId>/logo/<uuid>.<png|jpg>   an uploaded logo
//   business-cards/<userId>/<orderId>/front.pdf     the 2-page card (front, back)
// A route accepts a logo key only under the caller's own logo prefix.

export function businessCardLogoKey(userId: string, ext: "png" | "jpg"): string {
  return `business-cards/${userId}/logo/${crypto.randomUUID()}.${ext}`;
}

export function isOwnBusinessCardLogoKey(userId: string, key: string): boolean {
  const prefix = `business-cards/${userId}/logo/`;
  return key.startsWith(prefix) && /^[0-9a-f-]{36}\.(png|jpg)$/.test(key.slice(prefix.length));
}

export function businessCardPdfKey(userId: string, orderId: string): string {
  return `business-cards/${userId}/${orderId}/front.pdf`;
}

/**
 * "Upload my own" business card files, under the same prefix:
 *   business-cards/<userId>/upload/<uuid>.<png|jpg|pdf>
 */
export function businessCardUploadKey(userId: string, ext: "png" | "jpg" | "pdf"): string {
  return `business-cards/${userId}/upload/${crypto.randomUUID()}.${ext}`;
}

export function isOwnBusinessCardUploadKey(userId: string, key: string): boolean {
  const prefix = `business-cards/${userId}/upload/`;
  return key.startsWith(prefix) && /^[0-9a-f-]{36}\.(png|jpg|pdf)$/.test(key.slice(prefix.length));
}

/** Logos are small: 5 MB is plenty for a PNG or JPEG at business-card size. */
export const BUSINESS_CARD_LOGO_MAX_BYTES = 5 * 1024 * 1024;
