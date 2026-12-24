import "dotenv/config";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

export const env = {
  DATABASE_URL: required("DATABASE_URL"),
  PORT: Number(process.env.PORT ?? 8080),
  JWT_SECRET: required("JWT_SECRET"),
  CORS_ORIGINS: (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),

  // Used to build absolute invitation links in announcement emails and in the
  // .ics URL field — the API has no other way to know its own front end.
  WEB_ORIGIN: process.env.WEB_ORIGIN ?? "http://localhost:3000",

  R2_ACCOUNT_ID: required("R2_ACCOUNT_ID"),
  R2_ACCESS_KEY_ID: required("R2_ACCESS_KEY_ID"),
  R2_SECRET_ACCESS_KEY: required("R2_SECRET_ACCESS_KEY"),
  R2_BUCKET: required("R2_BUCKET"),
  R2_ENDPOINT: required("R2_ENDPOINT"),

  // Salt for the event_views visitor hash. Required: without it the hash would
  // be a plain digest of IP+UA, which is trivially reversible for any given
  // suspect IP and would turn an analytics table into a visitor log.
  ANALYTICS_SALT: required("ANALYTICS_SALT"),

  // Bearer token for the ops-only GET /metrics endpoint. Intentionally NOT
  // required: when unset the route answers 503 and the rest of the API boots
  // normally, so a missing ops secret can't take a deploy down.
  METRICS_TOKEN: process.env.METRICS_TOKEN ?? "",

  // Central counter Worker (ambassador referral codes, lib/referrals). Only
  // GET /ref/check is called, with a short timeout; when it is down the
  // sign-up is tagged anyway. Optional, public URL, no credential.
  REF_COUNTER_URL: (process.env.REF_COUNTER_URL || "https://counts.3pandalabs.com").replace(/\/+$/, ""),

  // Cloudflare Turnstile (bot protection on the three anonymous write paths:
  // signup, open public RSVP, guestbook). Both OPTIONAL: when the secret is
  // unset verification is disabled (lib/turnstile.ts returns true), so a
  // missing ops secret never blocks boot or local dev. The sitekey is public
  // and lives in the web build (NEXT_PUBLIC_TURNSTILE_SITEKEY), not here.
  TURNSTILE_SECRET: process.env.TURNSTILE_SECRET ?? "",
  TURNSTILE_HOSTNAMES: (process.env.TURNSTILE_HOSTNAMES ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),

  // Outbound email goes through the shared org gateway (3pandalabs/mailer), a
  // Cloudflare Worker using the send_email binding. Deliberately NOT a
  // Cloudflare API token: the binding authenticates implicitly, so no provider
  // credential exists in this app's environment at all. MAILER_TOKEN grants
  // exactly one capability — send as evitevault's configured sender.
  //
  // Both optional. Unset means sends are logged and counted as skipped rather
  // than throwing: guests are already saved by then, and losing a host's guest
  // list to a missing ops secret would be a far worse failure than an
  // undelivered invitation. See lib/mailer.ts.
  MAILER_URL: process.env.MAILER_URL ?? "",
  MAILER_TOKEN: process.env.MAILER_TOKEN ?? "",
  // Display name only. The from ADDRESS lives in the gateway's APP_SENDERS, so
  // it isn't duplicated here and can't drift.
  EMAIL_FROM_NAME: process.env.EMAIL_FROM_NAME ?? "RsvpVault",

  // Inbox the public contact form (POST /contact) relays to. Optional: the
  // default is the org-wide support mailbox the privacy policy and terms
  // publish, so leaving it unset is the normal configuration.
  SUPPORT_EMAIL: process.env.SUPPORT_EMAIL || "support@3pandalabs.com",

  // Paid video invites (lib/videoInvites). Every one of these is optional: the
  // feature is off unless VIDEO_INVITES=on, and reports itself unavailable
  // (routes 503 `video_invites_unavailable`) until both fal and Stripe are
  // configured, so a missing key never stops the API booting.
  VIDEO_INVITES: process.env.VIDEO_INVITES ?? "",
  // Cash gifts (lib/gifts), read directly from process.env by those modules:
  // CASH_GIFTS (on | admins | off), STRIPE_TEST_SECRET_KEY (test-mode gifts;
  // without it test mode refuses gifts), STRIPE_CONNECT_WEBHOOK_SECRET +
  // STRIPE_TEST_WEBHOOK_SECRET + STRIPE_TEST_CONNECT_WEBHOOK_SECRET (extra
  // signing secrets accepted by POST /webhooks/stripe), GIFT_PLATFORM_FEE_BPS
  // (150), GIFT_STRIPE_PERCENT_BPS (290), GIFT_STRIPE_FIXED_CENTS (30),
  // GIFT_MIN_CENTS (500), GIFT_MAX_CENTS (50000), GIFT_EVENT_DAILY_CAP_CENTS (200000),
  // GIFT_EVENT_CAP_CENTS (500000, per event all time), GIFTS_STRIPE_MODE (`live`
  // = real hosts use STRIPE_SECRET_KEY; anything else, unset included = EVERY
  // host uses STRIPE_TEST_SECRET_KEY), GIFTS_STRIPE_ACCOUNTS_API (v2 default | v1),
  // STRIPE_V2_API_VERSION (Stripe-Version for v2 calls).
  // Paid upgrades (lib/upgrades), also read directly from process.env:
  // PAID_UPGRADES (on | admins | off, default off = no gates at all),
  // FREE_GUEST_CAP (25), UPGRADE_PRICE_FESTIVAL_PACK_CENTS (499),
  // UPGRADE_PRICE_EVENT_CENTS (999), UPGRADE_PRICE_YEARLY_CENTS (2900).
  // Checkout uses STRIPE_SECRET_KEY + STRIPE_WEBHOOK_SECRET like video invites.
  // Printed cards (lib/print, infra/plans/printed-cards.md), also read directly
  // from process.env and all optional (nothing is required to boot):
  // PRINT_US (on | admins | off, default off), PRINT_PROVIDER_LOB and
  // PRINT_PROVIDER_GELATO (on | off, default off), LOB_API_KEY_TEST (test-mode
  // orders; without it test mode refuses Lob, never a live fallback),
  // LOB_API_KEY_LIVE, LOB_WEBHOOK_SECRET (POST /webhooks/lob signature),
  // LOB_POSTCARD_COST_CENTS (103, our cost per 6x9 First Class postcard),
  // GELATO_API_KEY (test mode = draft orders, same key), GELATO_WEBHOOK_TOKEN
  // (secret in the Gelato webhook URL; Gelato does not sign), GELATO_PRODUCT_UID_5X7
  // (pack of 10 two-sided 5R cards + envelopes, see PRINTING.md),
  // GELATO_PACK_COST_CENTS (584, our cost per pack of 10 before shipping), PRINT_PRICE_MAIL_CENTS
  // (249 a postcard), PRINT_PRICE_SHIP_CENTS (199 a card, packs of 10),
  // PRINT_CUTOFF_MAIL_DAYS (7), PRINT_CUTOFF_SHIP_DAYS (5).
  // Business cards (admin only, ignore PRINT_US): GELATO_PRODUCT_UID_BUSINESS_CARD
  // (3.5 x 2in two-sided card; unset = off) and PRINT_BUSINESS_CARD_MARKUP_BPS
  // (2500 = +25% on Gelato's cards + shipping).
  // Also read directly by lib/videoInvites (kept out of this object so those
  // modules stay importable from tests): GOOGLE_SA_KEY_B64 (Vertex AI service
  // account JSON, base64; Google is tried first), VERTEX_OMNI_MODEL,
  // VIDEO_INVITE_PROVIDERS (default "vertex,fal"), TTS_VOICE (Simple's
  // narrator, a Google Cloud TTS voice, default en-US-Studio-O).
  // fal.ai: ElevenLabs TTS, then a talking-avatar model over the panda scene
  // or the host's photo. Same org fal account AdVault uses.
  FAL_KEY: process.env.FAL_KEY ?? "",
  FAL_AVATAR_ENDPOINT: process.env.FAL_AVATAR_ENDPOINT || "fal-ai/kling-video/ai-avatar/v2/standard",
  FAL_VOICE: process.env.FAL_VOICE || "Sarah",
  // Stripe (the shared org account). Checkout sessions are tagged
  // metadata.app=rsvpvault; POST /webhooks/stripe ignores everything else.
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY ?? "",
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  // "0" makes Simple free (no Stripe; 5 per host per day). Pro is never free.
  VIDEO_INVITE_PRICE_SIMPLE_CENTS: process.env.VIDEO_INVITE_PRICE_SIMPLE_CENTS,
  VIDEO_INVITE_PRICE_PRO_CENTS: process.env.VIDEO_INVITE_PRICE_PRO_CENTS,

  // The commit this deployment was built from, reported by GET /health so that
  // "is the deployed thing the thing I merged?" is answerable with one curl
  // instead of a dashboard login.
  //
  // `SOURCE_COMMIT` is injected by Coolify into the container's RUNTIME
  // environment, alongside its COOLIFY_* variables — not as a Docker build
  // argument, which is where an earlier version of this looked and found
  // nothing. Verified on the box: the running container has
  // SOURCE_COMMIT=a37b3080…, matching the merge commit exactly.
  //
  // Runtime is also the better source of the two. A build argument is frozen
  // into the image, so a deployment that reuses a cached image would keep
  // reporting the commit that image was built from; the runtime variable
  // always describes the deployment actually running.
  //
  // GIT_COMMIT stays as a manual override for environments that are not
  // Coolify — a local `docker run -e GIT_COMMIT=…`, or another platform. And
  // "unknown" remains a legitimate value: nothing should refuse to boot over a
  // diagnostic string.
  GIT_COMMIT: process.env.SOURCE_COMMIT || process.env.GIT_COMMIT || "unknown",
};
