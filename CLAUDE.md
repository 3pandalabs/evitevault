# RsvpVault — repo conventions

Digital invitation + event management platform. Third 3PandaLabs product, after
RentVault (`3pandalabs/nrighar`) and ReceiptCash.

## Naming

The product is **RsvpVault** (one word, camel case) in all user-facing copy —
renamed from "EviteVault" on 2026-07-28.

**The split is: every DNS name says `rsvpvault`, everything else says
`evitevault`.** That is the whole rule, and the dividing line is not taste —
it is what breaks when you get it wrong.

Identifiers that stay lowercase `evitevault`, permanently: repo name, database,
the `evitevault_app` Postgres role, R2 buckets (`evitevault-media`,
`evitevault-backups`), Coolify resources, and the `app: "evitevault"` key in
`api/src/routes/metrics.ts` that `3pandalabs/admin` reads. Renaming those buys
nothing and breaks the admin dashboard, backups and the Coolify wiring at once.
This is the same split RentVault made when it stopped being NRIGhar — see that
repo's CLAUDE.md.

Names that are `rsvpvault`:

1. **The sender address**, `invitations@rsvpvault.3pandalabs.com` (switched
   2026-07-28) — guests read the from-line. See `infra/email-setup.md`.
2. **The public web hostname**, `rsvpvault.3pandalabs.com` (2026-10-26) —
   people type it, link it and search for it. A domain spelling a name the site
   itself never uses cannot be found: nothing on the page said "evitevault", so
   neither name matched anything and the site was absent from Google for three
   months.
3. **Both API hostnames**, `api.rsvpvault.3pandalabs.com` and
   `api-internal.rsvpvault.3pandalabs.com` (2026-10-27) — and this one is a TLS
   constraint, not a naming preference. **All hostnames for one app must share
   a first label.** Cloudflare issues the per-app edge certificate for
   `<label>.3pandalabs.com` + `*.<label>.3pandalabs.com`; that inner wildcard is
   the only thing covering a two-label `api.<app>` name, and it lives only while
   the first-label hostname has a DNS record. The API hosts were left under
   `evitevault` during the web rename on the reasoning that nobody reads them —
   which was true and irrelevant. Deleting `evitevault.3pandalabs.com` revoked
   the wildcard with it, and the API was unreachable at the edge for a day:
   `curl` exit 35, HTTP 000, and nothing whatsoever in the origin's logs,
   because requests never reached the origin.

So: when adding user-visible text, say RsvpVault; when adding config or
infrastructure, match the existing `evitevault` identifiers. Do not introduce
a third spelling.

## Monorepo layout

`web/` (Next.js on Cloudflare Workers) · `api/` (Fastify on Coolify/Hetzner) ·
`infra/` (runbooks) · `android/` (Play Store wrapper). Same shape as
`3pandalabs/nrighar`, minus `app/` — there is no native mobile client, and the
guest experience is deliberately web-only so an invitation link works for
anyone with a browser. `android/` is a Bubblewrap Trusted Web Activity for
hosts: it opens the live site full screen, so web deploys update it without a
store release. It only works while `/.well-known/assetlinks.json` lists the
Play signing key — see `infra/play-store/README.md` before touching either.

## Git flow

Never commit directly to `main`. Branch → PR → merge, committing as
`3pandalabs-admin` (the conditional gitconfig under `~/Documents` handles the
identity automatically).

## Signed-in pages: the party studio (2026-11-28)

`/dashboard/*` (and `/login`, `/cohost`, password reset) is the host's own
**party studio**, not an admin panel. History: "complicated and very festive"
→ plain grey ("even worse") → white sheet on a mesh ("dull", "go mad") → loud sticker studio ("went too far") →
**toned down 2026-11-29: "festive but decent"**. Keep the colour, mini-invitation cards,
hero and balloons; NO ink outlines, hard offset shadows, tilted stickers or
drifting backdrop. Hairline zinc-200 borders, shadow-sm/md, -100 pastel chips,
faint static confetti on a rose-50→violet-50 wash.

- **One design module.** All colours and tokens live in
  `web/src/app/dashboard/palette.ts`: six hues (violet, rose, amber, emerald,
  sky, teal) with fixed class strings (`solid`, `tile`, `card`, `pill`,
  `sticker`, `icon`, `dot`, `border`, `stroke`, `fill`), the "what is which
  colour" maps (`KIND_HUE`, `TAB_HUE`, `EXTRA_HUE`, `RSVP_HUE`,
  `COUNTDOWN_HUE`, `AVATAR_HUES`) and the studio tokens: `INK` (2px zinc-900
  outline + hard offset shadows), `STICKER` (white ink-outlined card),
  `STICKER_CHIP`, `PRESS` / `PRESS_TILT` (lift on hover, squash on press),
  `PAGE_BG`, `HERO_BG`, `HEADER_BG`, `CREATE_BUTTON`, `TITLE_SWASH`,
  `CONFETTI*`, `FALLBACK_LOOKS`. Change a colour there, never with an ad-hoc
  class at a call site. The pictures (hero balloons, create-tile art) and the
  small widgets are in `dashboard/studio.tsx`; keyframes in `globals.css`
  (`rv-drift`, `rv-bob`, `rv-twinkle`, `rv-pop`, confetti fall), all off for
  `prefers-reduced-motion`.
- **Look:** a pastel sunset backdrop with drifting confetti
  (`<StudioBackdrop/>`, absolute inside a `relative isolate` wrapper); content
  sits straight on it as white ink-outlined sticker cards (no frosted sheet).
  Text never sits on the backdrop below zinc-800, or it goes on a white/pastel
  sticker; pastel `sticker` fills carry zinc-900 text (AA).
- **Every event card is a mini invitation** (`dashboard/mini-cover.tsx`): its
  template's palette + cover art (or the cover photo), title on the design's
  own surface in its heading font, a countdown sticker (`lib/studio.ts`
  `countdown`, event time zone, tested), an RSVP donut and a guest avatar
  stack. The list API has no template, so `useEventCardData` reads each
  visible card's event (+ guests) once per page load (cached, at most a page
  of 6). Greeting cards do the same from `templateId`.
- **Home** = a hero whose personality line follows what's happening
  (`heroLine`, tested: new replies → next party → draft → nudge) with the one
  primary "New invite" button (→ `/new/details`), then needs-attention (links
  to the Send step / Replies tab), your invitations, and a compact "Cards &
  greetings" row (simple flow R5). Greeting and video lists live on Cards &
  greetings, not Home.
- **Event page** header strip IS the invitation's look; tabs are pills on a
  sticky white rail (`top-[115px] md:top-[62px]` = the header heights; change
  them together); numbers are `StatBubbles`; extras rows are sticker cards;
  publishing fires `burstConfetti()`.

Keep the structure simple: optional features go in a collapsed `ExtraPanel`
(`dashboard/extra-panel.tsx`, give it a `hue`), never a new always-open panel.
The event page has three tabs (simple flow R4, 2026-12-20): **Replies**
(default: big counts coming / maybe / can't / no reply + headcount incl.
plus-ones, ONE guest list with answer chips and search, latest replies first,
per-guest WhatsApp/email/copy, "Nudge everyone who hasn't replied on
WhatsApp" = one wa.me link per guest, never a bulk send, pinned "Share again"
→ `/new/send?event=` and "Add guests" → `/new/guests?event=`, "Email N
guests", waitlist approvals, CSV; drafts show "Not sent yet: Send invite →"),
**Invite** (card preview + Edit card / Upload my own, details + Edit details,
share options + QR, Video invite and Printed cards, cover photo) and
**Extras** (ONE list of ExtraPanel rows, each with its On/Off state and one
line: plus-ones, questions, what to bring, date poll, waitlist, day-before
reminder, shared album + album link, registry & playlist, co-hosts (owner
only), chip-in, cash gifts (flag, owner only), mailing address; Delete event
last, owner only). No Overview or Settings tab and no Video greeting panel
(greetings own that). Counts/filter/nudge rules are pure in
`web/src/lib/eventReplies.ts`; old `?tab=` values (overview/guests →
replies, invitation → invite, settings → extras, and the eight-tab names)
map in `web/src/lib/eventTabs.ts` (tested; `eventTabHref` builds links).
Saving guests never emails them (`addGuests` and `GuestImport` default
`sendInvites: false`): new guests get the invite from Send / "Email N guests".
Top bar (2026-12-20, Anil approved simple-flow redesign; replaces
2026-12-08's Home, Quick share, Create): exactly **Home**, **Cards &
greetings** (`/dashboard/cards`) and a big **New invite** button
(→ `/new/details`); Account sits by Sign out; admin entries stay in the
AdminBar. No Create menu. Phones: a second row of three equal columns, icon +
short label ("Home", "Cards", "New invite"), same height as before (the event
rail's `top-[115px]` depends on it). Cards & greetings
(`dashboard/cards/page.tsx`, options in `dashboard/cards-options.tsx`) holds
Greeting card, Quick greeting, Video greeting, Holiday card (only with
`features.printCards`, never in the Android app) and Business cards (admins,
`features.businessCards`, never in the app), then "My greeting cards", "My
video greetings" and "My contacts" (only with `features.printCards`). The tab
lights up on `/dashboard/cards|greetings|quick|panda-video|contacts|print`.
"My invitations" is Home (+ `/dashboard/events`). Don't add tabs.
**Names, everywhere (UI, help, emails, titles):** "Quick greeting" (was
Quick share; route `/dashboard/quick` and `QuickShare` identifiers kept),
"Video greeting" = only the greeting video (`/dashboard/panda-video`),
"Video invite" = only the event video (Invite tab). Buttons: "Next: …" in
the `/new` steps, "Save" on edit pages.
44px tap targets; no horizontal scroll at 360px (Android TWA; grid items need
`min-w-0`). The guest page `/e/[slug]`, recipient greeting cards and the
marketing home are NOT part of this look.

## Public slugs are the whole security boundary for guests

Guests are not authenticated. Two unguessable values gate everything they can
reach:

- `events.slug` — a random UUID string. Knowing it lets you *view* a published
  invitation. Never make it sequential, human-guessable, or derived from the
  title.
- `guests.invite_token` — a random UUID, one per invited guest. Knowing it lets
  you RSVP *as that guest*. It is the only credential on the RSVP path.

Consequences worth remembering before adding a public route:

- Public routes live in `api/src/routes/publicEvents.ts` and must never accept
  an `id` — only a `slug`, only for events with `status = 'published'`.
- Never return `guests.email`/`phone`, host details, or another guest's token
  from a public route. `toPublicEvent()` in that file is the only serializer
  allowed to shape a public response; extend it rather than hand-rolling.
- An open RSVP (no token) creates a *new* guest row. It must never let a caller
  overwrite an existing invited guest's response by guessing their email.

## /metrics is mandatory

Per the org convention, every app exposes an ops-only `GET /metrics` behind the
shared `METRICS_TOKEN` bearer, and gets a per-app "Usage & resources" table on
admin.3pandalabs.com. `api/src/metrics/collector.ts` + `routes/metrics.ts`
implement it here; the app key is `evitevault`.

The response envelope — `app`, `collectedAt`, `uptimeSeconds`, `counts`,
`traffic`, `process`, `database` — is **shared verbatim across every
3PandaLabs app**, and `collector.ts` is a byte-for-byte copy of the other
apps'. The admin page's rendering script is fully generic over that shape, so
changing it here doesn't customise this app, it forces a special case into a
page that currently has none. The `counts` keys are the per-app part and are
free to change. When a route or auth boundary
changes, also update this app's Mermaid flow diagram in `3pandalabs/admin`.

## Deployment gotchas inherited from RentVault

These cost real hours on `nrighar`; they apply verbatim here.

- `web/package.json` build script is `next build --webpack`. Turbopack output
  is not fully supported by `@opennextjs/cloudflare` — the deploy succeeds and
  every route then 500s with `ChunkLoadError` at request time.
- Do not add a `proxy.ts`/middleware to `web/`. The adapter cannot bundle it
  (Node-only `async_hooks`). Auth is enforced in layouts plus the API's own
  `requireAuth` — the API is the real boundary.
- Server-side Worker code must call the API over `INTERNAL_API_URL`
  (`api-internal.rsvpvault.3pandalabs.com`, DNS-only), not the proxied public
  hostname — Cloudflare blocks same-account "orange-to-orange" fetches before
  any WAF rule can allow them. `INTERNAL_API_URL` is intentionally not
  `NEXT_PUBLIC_`-prefixed so browser bundles fall back to the public host.
- In Coolify, **Base Directory** is `api` and **Dockerfile location** is
  `Dockerfile` (not `api/Dockerfile` — that resolves to `api/api/Dockerfile`).
  Set Ports Exposes to `8080`, and enter domains *with* the `https://` scheme.
- Migrations run at container start (`Dockerfile` CMD). Every migration must be
  idempotent (`ADD COLUMN IF NOT EXISTS`, `DO $$ ... WHEN duplicate_object`) —
  a non-idempotent migration crash-loops the container and takes prod down.
- Do not set `MIGRATION_DATABASE_URL`. `evitevault_app` owns its database and
  runs its own DDL; migrating as `postgres` creates objects the runtime role
  cannot read (42501).

## Background work: one interval, in the API container

`api/src/jobs/pendingInvitations.ts` runs hourly inside the API process and
finishes guest lists the day's mail allowance could not. The shared gateway
caps this app at a fixed number of messages per UTC day, so a hundred-guest
list sends sixty and rejects forty; the job picks the rest up once the
allowance resets, instead of the host having to notice and press a button
again tomorrow.

Four properties worth preserving if you touch it:

- **It never starts a send (simple flow R3, migration 0033).** It takes only
  guests a HOST send queued (`guests.invite_queued_at`, set by add-guests with
  `sendInvites` on a live event and by send-invitations) on a published
  event. Guests saved on a draft or from the Guests step wait for "Email N
  guests"; going live by a WhatsApp share mails nobody. Rules in
  `lib/guestContact.ts` (`mayContactGuests`, `owedByPendingJob`, tested): every
  guest send path (invitations, reminders, announcements, photo album) skips
  drafts.
- **It cannot double-send.** It selects guests with an address and
  `invitedAt is null`, and `invitedAt` is written from the send result. A
  crash-loop, a restart, or two overlapping runs all converge on the same
  answer, because a delivered guest stops matching.
- **Soonest event first**, past events excluded. When the allowance covers only
  part of what is waiting, this Saturday's wedding should get it before one in
  March, and an invitation arriving after the day is worse than none.
- **It stops the moment the gateway reports `quota_exceeded`** rather than
  grinding through the remaining events into guaranteed rejections — which
  would also undo the ordering, since every event would be equally rejected.

A plain `setInterval`, not a cron service or a queue: this API is a single
long-running container, so there is exactly one of these, and a second
deployable would mean another thing to keep alive and another credential to
hold. Missing a tick costs an hour against a quota that resets daily.

## Region and cloud are config (org infra, 2026-11-28)

Where this app runs is decided in `knowledge_base/infra/regions.yaml`
(`apps.rsvpvault`), and moving it is `infra/runbooks/move-app.md` there. Keep
the app movable:

- **No server IPs or Coolify container names in code or config.** The API
  reads `DATABASE_URL`, `WEB_ORIGIN`, `CORS_ORIGINS`, `R2_*`, `MAILER_URL` from
  env; the web Worker reads `NEXT_PUBLIC_API_URL` / `INTERNAL_API_URL` /
  `NEXT_PUBLIC_SITE_URL`. Every link, Stripe success/cancel/return/refresh URL
  and the Stripe webhook endpoint is built from a hostname, so a move changes
  A records only. The IP in `infra/*.md` DNS tables is today's server; the
  current one is `servers.<id>.ipv4` in regions.yaml.
- **No persistent volumes.** Media and video live in R2 (`evitevault-media`);
  ffmpeg uses a temp dir it deletes. Coolify has no storages on the API app,
  so nothing on the box has to be copied in a move.
- **One API copy per database.** The three in-process jobs
  (`pendingInvitations`, `reminders`, `videoInvites`) are guarded only by an
  in-process `running` flag. `videoInvites` claims rows with a conditional
  UPDATE and is safe with two copies; the two mail jobs select, send, then
  mark, so two copies running against one database at once can double-send
  invitations or reminders. In a move, stop the old API before starting the
  new one (runbook Path A does). Their first runs wait 2/7 min, which covers
  a normal rolling redeploy.
- **No PII or credentials in logs** (org infra README rule 3; logs ship to the
  central Loki). Request logs go through `lib/logRedact.ts`: query values and
  `/cohost-invites/<token>` are redacted and the client IP is dropped. Log
  ids and error kinds, never addresses.

## New sign-up alert

Every new host account emails **"RsvpVault New user"** (email, display name if
given, signup time UTC, user id) to `NEW_USER_ALERT_EMAIL` (default
3pandas@3pandalabs.com; `off` disables) — `api/src/lib/newUserAlert.ts`, called
from `POST /auth/register` only when the insert created a row (an existing
email sends nothing). That is the only place a user row is created; if you add
another (admin-made, seeded, backfilled), decide deliberately whether it is a
real sign-up before calling `notifyNewUser`. Fire-and-forget through the shared
gateway (this app's sender, one message off the daily allowance): a mailer
failure only logs, never touches the sign-up. Same shape as AdVault's.

## Video invites (2026-11-26)

The first PAID feature. A host gets a short 9:16 video for an event:

- **Simple** ($3 by default, may be FREE): a TEMPLATE video, made in seconds
  in the API container by ffmpeg, no Google/fal. The occasion's pre-made 8 s
  9:16 clip (our three pandas in the lower half, clean background in the top
  ~40%) with the host's lines written into the top area: kicker ("You're
  invited to"), headline, when, where. Layout rules (auto-shrink, headline wraps
  in two, block centred in the top area) are pure in `policy.ts`
  (`layoutTextLines`, tested); `lib/videoInvites/compose.ts` draws them. Host
  text NEVER enters the filter graph: each line is a file in a temp dir, drawn
  with drawtext `textfile=` + `expansion=none`, ffmpeg spawned with an argument
  array in that dir. The clip's own audio is kept. Font: bundled Geist Regular
  (OFL, `api/assets/fonts/`, copied into the image); ffmpeg comes from
  `apk add ffmpeg` in `api/Dockerfile`.
- **Clips: five non-talking variants per occasion,
  `web/public/video-invites/clip-<occasion>-<1..5>.mp4`** (from Muse; served by
  the web app, fetched by the API from `WEB_ORIGIN`). The order stores its
  `variant`; the render tries `clip-<occasion>-<n>.mp4`, then
  `clip-<occasion>.mp4`, then `clip-default.mp4` (`clipCandidates`). Today only
  the single PLACEHOLDER per occasion exists (the occasion JPG with a slow
  zoom, silent, 8 s), so every variant falls back to it. The form's "Try
  another" cycles 1..5 over posters `clip-<occasion>-<n>.jpg` (falling back to
  `clip-<occasion>.jpg`, then `pandas-<occasion>.jpg`); make posters with
  `node web/scripts/make-clip-posters.mjs` (local ffmpeg) after adding clips.
  Every remake counts toward the free daily cap as before.
- **Narrator voiceover (Simple, 2026-11-26, migration 0013):** the host's "message to read
  out" (prefilled from the event, `defaultNarration`; same `cleanScript` /
  `scriptProblem` rules and 200-character cap as a Pro script, errors
  `narration_*`; empty = music only) is spoken by ONE fixed warm voice
  (`lib/videoInvites/tts.ts`): Google Cloud Text-to-Speech first
  (texts:synthesize with the same `GOOGLE_SA_KEY_B64` token as Omni, voice
  `TTS_VOICE`, default `en-US-Studio-O`; the Cloud Text-to-Speech API must be
  enabled on that project), fal ElevenLabs second, else NO voice (the video is
  still made, text on screen). No edge-tts: there's no cheap Node-only path.
  Identical (provider, voice, text) is cached in R2 at `tts/<sha256>.mp3`.
  Mix (`mixPlan`, `composeArgs`): the voice starts 0.4 s in over the clip's
  music at -12 dB; if it runs past the clip, the clip loops to voice end +
  0.8 s; output never over 15 s. `video_invites.voice_provider` records who
  spoke it. ffprobe (same Alpine ffmpeg package) measures clip and voice.
- **On-screen text:** ~35% larger (headline base 140 px of 1080), emoji and
  any glyph the bundled font can't draw are stripped (`stripUnsupportedGlyphs`
  in `cleanTextLines`; no boxes), and the dark band is sized from the last
  drawn line (`scrimHeight`) so it always covers the whole block.
- **Free Simple**: `VIDEO_INVITE_PRICE_SIMPLE_CENTS=0` skips Stripe; the
  order is inserted `paid` and queued at once, at most 5 per host per UTC day
  (429 `free_daily_limit`). A failed free order needs no refund. Pro can never
  be free (it pays for Google/fal).
- **Pro** ($5): the host's own photo says their words; requires the consent
  tick "This is me, or I have consent from everyone in this photo.", stored
  with the time and exact sentence. Google first, fal fallback (below). Rules in `api/src/lib/videoInvites/policy.ts`
(tested), routes in `api/ROUTES.md` "Video invites", job in
`api/src/jobs/videoInvites.ts`, web card
`web/src/app/dashboard/events/[eventId]/video-invite.tsx`; the public page
shows the newest ready video at the top (`toPublicEvent().videoInviteUrl`).

- **`VIDEO_INVITES` = `on` | `admins` | anything else = off.** `admins` makes
  the feature visible and usable ONLY for accounts whose REAL database role is
  admin, and for test hosts whose owner is still a real admin
  (`adminStanding()` in `lib/testMode/index.ts`, the same lookup as
  `requireRealAdmin`; `videoInvitesVisibleTo` in `policy.ts`, tested). Everyone
  else gets exactly "off": host routes 404 and the card renders nothing. The
  job and the public page's ready video run in `on` and `admins` (only admins
  can create videos in `admins`, so nothing leaks). The web never decides on
  role: `/auth/me` returns `features.videoInvites`, computed on the server
  (`lib/videoInvites/access.ts`), and the card itself renders nothing on the
  API's 404. Per tier: Simple needs ffmpeg, Pro needs Google or fal, and a paid
  tier also needs Stripe; otherwise 503 `video_invites_unavailable`. Every key
  is optional; the API always boots.
- **Money first, then generation (paid orders).** An order is created `pending_payment`
  with a Stripe Checkout session (`metadata.app=rsvpvault`,
  `kind=video_invite`, `order_id`). Only the signature-verified webhook
  (`POST /webhooks/stripe`, raw-body parser in `index.ts`) moves it to `paid`,
  and the job only ever claims `paid` rows (conditional UPDATE, one at a time).
  The org Stripe account is shared: everything not tagged rsvpvault is
  answered 200 and ignored.
- **Pro: Google first, fal fallback** (`VIDEO_INVITE_PROVIDERS`, default
  `vertex,fal`), like AdVault's Omni path. Google = Gemini Omni on Vertex
  (`lib/videoInvites/google.ts`, copied from AdVault's `lib/ai/google/omni.ts`,
  `GOOGLE_SA_KEY_B64`), image-to-video where the model speaks the line itself
  and its generated audio IS the voice. fal = ElevenLabs TTS + a talking-avatar
  model (`FAL_AVATAR_ENDPOINT`). Any Google error tries fal. The order records
  `provider` (`template` for Simple), and a fallback reason stays in `error`
  for ops.
- **Pro script cap 200 characters** (~13 s): Omni makes at most 15 s clips, and
  every provider bills per second. Bracketed tags and links are refused or
  stripped (`cleanScript` / `scriptProblem`).
- **Never charge for nothing.** Two attempts, then `failed` (+
  `refund_needed` when it was paid); logged as "VIDEO INVITE FAILED, REFUND NEEDED" and counted
  in `/metrics` `counts.videoInvitesRefundNeeded` (should be 0). Ops refunds in
  Stripe and sets the row `refunded`. A `generating` row older than 20 min
  (process died) goes back to `paid`.
- **Panda scenes (live) are Anil-supplied**, made in Muse on 2026-11-26:
  `web/public/video-invites/pandas-<occasion>.jpg`, 9:16 portrait, 1080x1920,
  JPG ~q85 (200-350 KB), one per occasion, all showing our three established
  pandas (round glasses + white apron over a blue shirt, orange t-shirt, navy
  suit). Since the template change they are the Simple form's live PREVIEW
  background (and the source of the placeholder clips); `pandas-default.jpg`
  is a copy of the party scene.
- `web/scripts/generate-panda-scenes.mjs` is an OPTIONAL tool for future
  occasions: it edits `web/scripts/panda-reference.png` (the Thanksgiving
  frame) into a draft scene, Google Gemini image edit first, fal edit
  fallback, written to `web/scripts/out/` (never straight to `public/`).
  Paid: run only with Anil's OK, review, then convert to the JPG format above.
- Photos and videos live under `events/<id>/` in R2, so ownership checks and
  account deletion cover them; rows cascade with the event. Privacy and terms
  pages describe the feature (Simple is made on our server; only Pro goes to
  Google/fal) and Stripe.

## Admin tools (2026-11-26, migration 0011, `api/src/lib/testMode`)

The same model as AdVault ("Test as customer", test customers, internal and
marked-test accounts), COPIED not imported, with RsvpVault's names. Routes in
`api/ROUTES.md` "Admin tools"; web `/dashboard/admin` + the banner in
`web/src/app/dashboard/admin-bar.tsx`.

- **Who is admin:** `users.role = 'admin'` (CHECK allows `host`/`admin`). There
  is no UI to grant it; an operator runs SQL against the database:
  `UPDATE users SET role = 'admin' WHERE email = '<address>';` The JWT carries
  the role for up to 15 minutes, so admin routes (`requireRealAdmin` in
  `lib/testMode/index.ts`) re-read it from the database every time and refuse
  a session inside a test host.
- **Test as host** (`users.test_as_host`, `PATCH /auth/me/test-mode`, real
  admins only): the admin is treated exactly like a host in host flows. Any
  host-flow check that would read `role === "admin"` must go through
  `hostIdentity()` / `customerFlowRole()`, never the raw role. Admin pages keep
  the real role so the admin can always switch back. Banner on every dashboard
  page while on.
- **Test hosts** (`users.test_owner_id` = the admin, `routes/testHosts.ts`):
  role host, `test-…@test.rsvpvault.invalid`, random password; `/auth/login`
  refuses them and password reset sends nothing. The admin switches in (new
  token pair carrying a `testOwner` claim) and back ("Back to admin" banner,
  accepted only from a session with the claim, re-checked against the DB).
  Not a sign-up: no "RsvpVault New user" alert. Always in test mode. Deleted
  with their admin (FK cascade).
- **Test mode = 50-cent payments.** Paid video invites cost `TEST_PRICE_CENTS`
  (`chargeCents`), the Stripe session and payment are tagged `test_mode=1`, the
  order has `video_invites.test_mode`, and revenue excludes it. Free Simple
  stays free. A test host's .invalid email is never sent to Stripe.
- **NO email to real guests in test mode (the safe option, deliberately).**
  Every host-initiated guest email goes through `sendGuestMail(hostId, …)`
  (invitations incl. the pending job, announcements, photo album, greetings):
  in test mode ONLY the real admin's own login address is reached; every other
  message is suppressed, counted (`testNotSent` / `testSuppressed` in the
  responses, "Test mode: N not sent" in the UI) and never delivered. Not a
  domain allowlist: guest lists are pasted from real contacts, and one real
  friend in a test event must not get a real invitation. Suppressed guests
  keep `invited_at` null (never marked invited). To see a real invitation in
  test mode, add your own address as a guest. Guest-initiated mail (the RSVP
  confirmation a guest asks for) is unchanged. Never add a guest send path
  that calls `sendMail` directly.
- **Internal** (`users.is_internal` + `internal_label`) and **marked test**
  (`users.marked_test`), set on the Users page (`POST /admin/users/:id/flags`):
  change NO price, gate or email; they only keep an account out of customer
  counts and revenue. Marked test: ordinary hosts only (409 for admins and
  test hosts); internal: never on a test host.
- **"Real customer"** = role host, not a test host, not internal, not marked
  test (`isRealCustomer`, and the same SQL in `routes/admin.ts` / `/metrics`).
  `/metrics` `counts` gained `realHosts`, `admins`, `testHosts`,
  `internalAccounts`, `markedTestAccounts`, `videoInviteRevenueCents` (real
  customers, paid, not test, not refunded) and `videoInvitesTestMode`; `hosts`
  still counts every users row. The `3pandalabs/admin` page should show
  `realHosts` instead of `hosts`, and its RsvpVault Mermaid diagram needs the
  new boundaries: admin routes (DB role check), test-host switch/back, and the
  guest-mail guard in front of the mailer.
- Tests: `lib/testMode/policy.test.ts` (pure: test mode, roles, 50-cent
  price, switching, the guest-mail guard, customer counting, flag rules). No
  PGlite in this repo yet, so the DB paths are covered by the pure rules plus
  typecheck.

## Cash gifts with the RSVP (2026-11-26, migration 0012, `api/src/lib/gifts`)

A guest sends the host a cash gift from the invitation. Rules (fees, caps,
states, webhook routing) are pure in `lib/gifts/policy.ts` (tested); routes in
`api/ROUTES.md` "Cash gifts"; web: `web/src/app/dashboard/events/[eventId]/cash-gifts.tsx`
(host) and `web/src/app/e/[slug]/send-gift.tsx` (guest).

- **`CASH_GIFTS` = `on` | `admins` | off**, the same shape as `VIDEO_INVITES`
  (`lib/gifts/access.ts`, reusing `featureMode` / `videoInvitesVisibleTo` and
  `adminStanding`). Off for an account = host routes 404, the card renders
  nothing, the public page offers no gift. `/auth/me` `features.cashGifts`.
- **Stripe Connect destination charges, Express accounts, Stripe-hosted
  onboarding (Account Links), Express dashboard (login links).** Live on the
  org account. Accounts are created with **Accounts v2** (`POST
  /v2/core/accounts`, recipient config + `stripe_transfers`, `dashboard:
  express`, fees/losses collector `application`) because Stripe refuses v1
  creation on this platform unless "Accounts v1 support" is enabled
  (`GIFTS_STRIPE_ACCOUNTS_API=v1` switches back). Everything else stays v1.
  Ready = `payouts_enabled` + `capabilities.transfers` active (a recipient
  has no card_payments, so `charges_enabled` stays false). The platform is the merchant of record and LIABLE for refunds
  and chargebacks. The host's account is created US, `card_payments` +
  `transfers`, payouts delayed **7 days** (`settings.payouts.schedule.delay_days`)
  so a dispute can be absorbed. `users.stripe_account_id/status`; status from
  `accountStatus()` (none / needs_info / pending / ready), refreshed by
  `account.updated` (Connect webhook) and on every `GET /gifts/account`. Gifts
  can only be switched on, and only offered, while the account is `ready`.
- **Fees** (`giftBreakdown`, env-configurable): the guest pays gift A + our
  cut P (`GIFT_PLATFORM_FEE_BPS`, 150 = 1.5%) + the card fee S, grossed up so
  Stripe's 2.9% + 30c (`GIFT_STRIPE_PERCENT_BPS`, `GIFT_STRIPE_FIXED_CENTS`)
  on the WHOLE total is covered. `application_fee_amount = P + S`, so the
  platform nets P after Stripe's fee and the host receives exactly A. The
  guest sees the breakdown before paying (web `lib/gifts.ts` mirrors the math;
  Checkout shows the same two lines). Test proves host = A and platform net ≈ P
  for many amounts.
- **Risk controls:** $5 min / $500 max per gift (`GIFT_MIN_CENTS`,
  `GIFT_MAX_CENTS`); $2,000 per event per UTC day and $5,000 per event in
  total over gifts paid or in checkout (`GIFT_EVENT_DAILY_CAP_CENTS`,
  `GIFT_EVENT_CAP_CENTS`, 429 `event_daily_cap` / `event_cap`); 10 gift checkouts per IP per hour;
  Stripe Radar defaults; 7-day payout delay; disputes logged as "GIFT
  DISPUTED" and counted in `/metrics` `counts.giftsDisputed` (should be 0, each
  one is ops work); terms §7a lets us recover refunded/disputed gifts from the
  host's later gifts or ask them to repay; guests are told gifts are
  non-refundable except error or fraud. A host can't delete their account while
  a live gift paid in the last 120 days (or a dispute) is on record (409
  `recent_gifts`): we'd lose the records a dispute needs.
- **TEST until someone flips it (`GIFTS_STRIPE_MODE`, 2026-11-27).** Unless it
  is exactly `live`, EVERY host's gifts use `STRIPE_TEST_SECRET_KEY` and the
  test connected account (`giftStripeMode` in policy.ts, tested). Going live
  = set the live key + live webhook secrets, then `GIFTS_STRIPE_MODE=live`.
- **Test mode never moves real money.** Stripe mode follows the HOST
  (`hostStripeMode`): an admin testing as host or a test host uses
  `STRIPE_TEST_SECRET_KEY` and a separate test connected account
  (`users.stripe_test_account_id/status`); gifts are `gifts.test_mode` and
  excluded from metrics. No test key = test mode is refused
  (`gifts_test_unavailable`), never a live charge.
- **Webhook:** the existing `POST /webhooks/stripe` handles gifts first
  (`routeGiftEvent` / `applyGiftEvent`, idempotent, every move conditional on
  the status it leaves), then video invites. It accepts any of four signing
  secrets (live/test × platform/Connect); the endpoint list and event types
  are in ROUTES.md. Refunds and disputes match gifts by payment intent.
  The pending -> paid decision is pure (`decideGiftPaid`: only from
  pending, Stripe `livemode` must match `gifts.test_mode`, amount must
  match); only a FULL refund ends a gift.
- **Emails (migration 0014):** the delivery whose conditional UPDATE moved
  the gift to paid sends "You got a gift" to the host
  (`hostIdentity().safeTo`, so a test host's goes to its admin) and a
  receipt to the guest (Checkout `customer_details.email`, kept in
  `gifts.guest_email` for disputes). `lib/emails/gift.ts`, through
  `sendMail`; a mail failure only logs. A retried event sends nothing.
  After answering the RSVP, the guest sees "Want to send a gift too?"
  (links to `#gift`).
- **Privacy:** amounts are host-only; the public page gets only whether a
  gift may be sent and how (`toPublicEvent().gifts`). Privacy page lists gift
  data and Stripe Express onboarding; terms §7a.
- `/metrics` counts: `giftsPaid`, `giftsDisputed`, `giftVolumeCents`,
  `giftPlatformFeeCents`, `giftHostsReady` (live only).

## Free host features (2026-11-27, migration 0017, `api/src/lib/features`)

All free, no new env vars. Pure rules in `lib/features/*.ts` (tested in
`features.test.ts`, `zip.test.ts`; web `lib/guestImport.test.ts`); host routes
`routes/extras.ts`, guest routes `routes/publicExtras.ts` (shaped only by
`publicExtras()`, spread into `toPublicEvent()` as `extras`); ROUTES.md "Free
host features".

- **Co-hosts** (`event_cohosts`): invited by email, accepted only by a signed-in
  account with that email (`/cohost?token=`, kept across login in
  sessionStorage). `loadManagedEvent` (lib/eventAccess.ts) = owner or accepted
  co-host and is now what the events/guests/announcements/guestbook/storage
  routes use. A co-host can NOT delete the event, transfer it, manage co-hosts
  or touch paid features: `DELETE /events/:id`, video invites and cash gifts
  keep `loadOwnedEvent`. Mail a co-host triggers is sent as the OWNER
  (`sendGuestMail(event.hostId)`), so test mode follows the owner.
- **Waitlist + approval**: `rsvp_status` gained `'waitlisted'` (never counted in
  headcount) with `approval_status` / `waitlist_reason`. `decideRsvp` decides
  what a "going" becomes. Approval = one email (quota-aware); decline = none.
- **Day-before reminder** (`jobs/reminders.ts`): same three properties as the
  invitations job (no double-send via `reminder_sent_at` from the send result,
  soonest first, stop at quota). Only going (+ maybe if ticked). Never pending
  guests: the one-invitation rule still holds.
- **Date poll**: picking an option is a conditional update (`open` → `closed`),
  which is the dedupe for its ONE notice email, sent only to guests already in
  touch (invited / replied / voted), never decliners.
- **Shared album** (`album_photos`, R2 `events/<id>/album/`): 200 photos, 10 MB,
  jpeg/png/webp; resized in the browser; Content-Length signed into the PUT and
  HEAD-checked before the row is written. Visible only via the invitation link
  (published + album on), 10-minute presigned URLs. "Download all" is a STORE
  zip streamed by `lib/features/zip.ts`. Account deletion's
  `deleteEventObjects` covers the prefix.
- **Chip in** (Venmo / Cash App / PayPal.me handles → deep links): a separate,
  dashed "Chip in directly" box that says the money goes straight to the host,
  never mixed with the Stripe cash-gift card.
- Guest import is browser-only CSV parsing (`web/src/lib/guestImport.ts`,
  Google Contacts export understood) into the existing `POST /events/:id/guests`.
- Migration numbering: 0014 belongs to cash gifts (PR #88). Drizzle applies a
  migration only if its journal `when` is later than the last applied one, so
  0014-0016 are deployed before 0017.

## Paid upgrades, Phase 1 (2026-12-06, migration 0024, `api/src/lib/upgrades`)

Plan + Anil's decisions: `infra/plans/paid-upgrades.md`. Rules are pure in
`lib/upgrades/policy.ts` (tested); routes in `api/ROUTES.md` "Paid upgrades";
web card `web/src/app/dashboard/upgrade-card.tsx`.

- **`PAID_UPGRADES` = `on` | `admins` | off** (default off), the same shape as
  `VIDEO_INVITES` / `CASH_GIFTS` (`featureMode` + `adminStanding`,
  `lib/upgrades/access.ts`). Off for an account = NO gate at all (unlimited
  guests, 10 videos a day as before), `/upgrades*` 404, no card.
  `/auth/me` `features.paidUpgrades`. Gates follow the EVENT OWNER, so a
  co-host adding guests is held to the owner's plan (and can't buy).
- **`entitlements`** (host, kind `festival_pack` | `event_upgrade` |
  `yearly`, event_id for event upgrades, window, Stripe ids, `amount_cents`,
  `test_mode`, status `pending` | `active` | `refunded`). `hasEntitlement(rows,
  kind, eventId, now)`: only `active` rows inside their window; yearly
  answers every `event_upgrade`. Festival pack 60 days, yearly 365 (a second
  one starts where the running one ends), event upgrade has no end.
- **Money first:** `POST /upgrades/checkout` inserts `pending` + a Checkout
  session (`metadata.app=rsvpvault, kind=upgrade, upgrade_kind,
  entitlement_id`, STRIPE_SECRET_KEY like video invites); only the signed
  webhook (`POST /webhooks/stripe`, after gifts, before video invites) makes
  it `active`, conditional on `pending`, amount checked. Expired sessions
  delete the pending row. Refunds: ops refunds in Stripe and sets the row
  `refunded` (no automatic refund handling yet). Test mode = 50 cents,
  `test_mode=1`, never revenue.
- **Gates (only while on):** free guest cap `FREE_GUEST_CAP` (25) per event:
  adding NEW guests past it = 402 `guest_cap` (existing guests are never
  removed, re-pasted addresses don't count); an open RSVP past it = 409
  `guest_list_full` (invited guests with a token always answer). With a
  Festival pack `/make-video` allows 100/day (`daily_limit` over that)
  instead of 10 (`free_daily_limit`). The web shows the upgrade card on those
  errors only.
- Not built yet (later PRs): premium designs, no-branding, custom slug, SMS,
  full-res album; admin revenue page + 3pandalabs/admin timeline row.
  Inside the Android app the card shows no offer or price (see "Android app:
  no payments" below).
- `/metrics` counts: `upgradesActive`, `upgradeRevenueCents` (real customers,
  not test mode, not refunded).

## Printed cards: start at `PRINTING.md`

`PRINTING.md` (repo root) is the operator guide: what it does, code map, every
env var with defaults, Lob/Gelato setup, test mode, rollout, switching or
adding a provider, India later, and what is still unverified. Keep it current
when print code or env changes.

## Android app: no payments (org rule, 2026-12-07)

The TWA (`android/`) never shows a price, a buy button or a link to pay.
`web/src/lib/appPayments.ts` detects the app (`?source=twa` on the TWA start
URL from the next Play release, the `android-app://` launch referrer, a
session flag set by `components/AppSourceMarker.tsx` in the root layout, or
standalone + Android). Inside the app: the print panel renders nothing; the
upgrade card keeps its title and says "Purchases aren't available in the
app."; video invites offer only free tiers (no free tier = the same message).
Any NEW paid surface for hosts must use `useInAndroidApp()` the same way.
Not touched, as they are not purchases from us: guests' cash gifts on
`/e/[slug]`, Quick greeting's Venmo / Cash App / PayPal links (paid in the
user's own money app), and Stripe payout onboarding for hosts.

## Printed cards, PR 1: postal addresses (2026-12-07, migration 0025)

Plan: `infra/plans/printed-cards.md` (branch `plan/printed-cards`). US only.
No ordering, provider calls or payments yet.

- `guests` gained `address_line1/2`, `city`, `region`, `postal_code`,
  `country` (ISO-2), `address_verified_at`, `address_deliverable`;
  `host_addresses` (one row per user); `events.ask_mailing_address` (off).
- Rules are pure in `api/src/lib/print/address.ts` (tested;
  `normalizeUsAddress`, `isCompleteAddress`), mirrored for the browser in
  `web/src/lib/mailingAddress.ts` (which also maps full state names). An
  address is all blank or complete (2-letter state, 5/9-digit ZIP); any change
  clears the verification columns.
- **Host-only data.** Returned by the host guest routes and `guests.csv`
  (owner + co-hosts, who all have edit rights), NEVER by a public route:
  `toPublicEvent()` sends only `rsvp.askMailingAddress`. The RSVP route reads
  address fields only while the switch is on; blank keeps the stored address.
- Host address: `GET/PUT /me/address` (account page); deleted with the account.
- CSV import reads optional address columns (plain or Google Contacts); a bad
  address drops the address, never the guest.

## Printed cards, PR 4: orders (2026-12-07, migration 0026)

Mail to each guest (Lob 6x9 postcard) and ship to host (Gelato 5x7 box, two-sided,
in packs of 10, behind `PRINT_PROVIDER_GELATO`; see PRINTING.md). Routes in `api/ROUTES.md` "Printed cards".

- `print_orders` + `print_order_items` (one per guest; address SNAPSHOTS at
  checkout). Statuses `lib/print/policy.ts`; order rules (Stripe routing,
  piece roll-up, retries, cancel) pure in `lib/print/orderPolicy.ts` (tested).
- **Money first:** checkout inserts `pending_payment` + Checkout `kind=print`;
  only the signed Stripe webhook (`routePrintEvent`, after upgrades) makes it
  `paid`, and `jobs/printOrders.ts` only claims `paid` (conditional UPDATE).
  Lob: one piece per guest, Idempotency-Key `orderId:guestId`, piece ids stored
  as they land so retries only create the rest. Gelato: held until the send
  date, `orderReferenceId = rsvpvault-<orderId>`, searched before a retry.
  5 attempts with backoff, then `failed` + `refund_needed` + "PRINT ORDER
  FAILED, REFUND NEEDED" mail (`PRINT_ALERT_EMAIL`, else the new-user inbox).
  Ops refunds in Stripe by hand, as with video invites.
- Artwork: the browser renders the card at print size (`renderPrintPng`) and
  PUTs a PNG to R2; checkout turns it into PDFs (`lib/print/pdf.ts`). R2 is
  private, so providers get 7-day presigned GET URLs.
- Provider webhooks: `/webhooks/lob` (signed) and `/webhooks/gelato/:token`
  (token, then GET re-read). Every move is a conditional UPDATE via
  `transitionDecision`; replays and stale events are no-ops.
- Host emails `lib/emails/print.ts` (confirmed, at printer, shipped, problem),
  once each (`print_orders.notified`), to `hostIdentity().safeTo`.
- Web: `PrintOrderCard` (`dashboard/events/[eventId]/print-order.tsx`,
  Invite tab, owner only). **Website only:** renders nothing inside the
  Android app (`web/src/lib/appPayments.ts`, detection copied from SpendVault:
  TWA referrer, session memory, standalone + Android).
- Env: `PRINT_US`, `PRINT_PROVIDER_LOB|GELATO`, `LOB_API_KEY_TEST|LIVE`,
  `LOB_WEBHOOK_SECRET`, `GELATO_API_KEY`, `GELATO_WEBHOOK_TOKEN`,
  `GELATO_PRODUCT_UID_5X7`, `PRINT_PRICE_*`, `PRINT_CUTOFF_*`, `PRINT_ALERT_EMAIL`.

## Holiday cards, PR A: contacts (2026-12-08, migration 0027)

Mail printed greeting cards to the host's own address book. Behind the
existing print flags (`PRINT_US`); no new env. See PRINTING.md "Holiday cards".

- `contacts` (host_id cascade; name, email?, address all blank or complete
  US; dedupe = lower(name) + ZIP per host). **Host-only**: `/me/contacts`
  returns them to their owner, nothing else does. Rules pure in
  `api/src/lib/print/contacts.ts` (tested).
- `print_orders.event_id` is now NULLABLE, plus `source` (`event` |
  `greeting`) and `greeting_id` (set null on delete); `print_order_items`
  gained `contact_id` (never together with `guest_id`). Any print code that
  reads `order.eventId` must handle null (emails use `printOrderLinks`).
- Admin print report: holiday orders count in revenue/margin and are shown on
  their own (`holiday`); attach rate stays events-only.
- Web: `/dashboard/contacts` ("My contacts" on Cards & greetings only when `/auth/me`
  `features.printCards`): add, edit, delete, CSV import (`lib/guestImport`,
  Google Contacts address columns), "Add guests from an event".

## Holiday cards, PR B: mail a greeting (2026-12-08)

- Greetings: "Mail as printed cards" (list card, edit page) →
  `/dashboard/greetings/[greetingId]/print`: the greeting's card at print size
  (`greetingCardParts` in `web/src/lib/printOrder.ts`, same merge as the
  recipient view), mail to each chosen contact (Lob 6x9) or ship to me
  (Gelato 5x7 packs of 10), send date, optional "arrive by" (blocks a window
  that can't make it), one total, Stripe `kind=print`, per-contact status.
  Greetings page: "Holiday cards" box + the seasonal banner (`GET
  /print/season`, computed, not hardcoded). All hidden in the Android app and
  when `features.printCards` is off.
- API: greeting routes in `routes/print.ts` share the event code
  (`buildPrintFiles`, `resolveShipTo`, `insertOrderAndCheckout`,
  `cancelOrder`); the job builds each Lob piece with `lobPieceRequest`
  (key `orderId:guestId` or `orderId:contactId`).
- Delivery windows skip Lob's closed days (Dec 24-25, Dec 31-Jan 1) in the
  first 2 business days and fixed USPS holidays (`addDeliveryDays`), for
  event orders too.
- A greeting can't be deleted (409 `print_order_in_progress`) while one of its
  print orders is not yet at the provider: its PDFs live under `greetings/<id>/`.
- **No greeting gift cards or money of any kind** (the greeting-money blocker
  still applies): holiday cards are paper only.

## Printed cards: one order, a choice per person (2026-12-09, migration 0029)

Events and holiday cards: per person "Mail it" (Lob postcard) or "Don't
mail" (no paper; digital sends untouched), plus optional "cards to hand out
myself" (Gelato packs to the host), one price, one Checkout. Stored as the
postcards order + a pack PART row (`print_orders.parent_order_id`); each row
keeps its own job/retries/webhooks, the host sees a roll-up. Any print code
that counts orders must count `coalesce(parent_order_id, id)`; anything that
reads an order's Stripe amount must add its part (`groupChargeCents`).
Missing addresses are added inline on the print page; each mailable person
shows their address with "Edit address". "Save for later" keeps the page's
choices server-side (`print_drafts`, migration 0030) for any device. See
PRINTING.md "One order, a choice per person".

## Business cards, admin only (2026-12-09, migration 0028)

Admins design and order 3PandaLabs' own printed business cards
(`/dashboard/print/business-cards`, a Cards & greetings entry only with `/auth/me`
`features.businessCards`, never in the Android app). Ignores `PRINT_US`; on
when `GELATO_PRODUCT_UID_BUSINESS_CARD` is set. Same pipeline as printed
cards (`print_orders.source = business_card`). See PRINTING.md "Business cards".

## Marketing stats (2026-12-13, migration 0031)

Admin "Marketing" card (`GET /admin/marketing`): real sign-ups by first-touch
`utm_source/medium/campaign` (web `lib/attribution.ts` keeps the first tagged
visit 30 days in localStorage via `AppSourceMarker`, sent with
`POST /auth/register`; API `lib/attribution.ts` cleans to `[a-z0-9._-]`, max
64, into `users.signup_*`), plus Meta ads per campaign (`lib/metaAds.ts`,
read-only Marketing API insights) when `META_AD_ACCOUNT_ID` (RsvpVault Ads =
3124496937948848) and `META_ADS_ACCESS_TOKEN` (system user, `ads_read`) are
set. Tag every ad/post link with `utm_source`.

## Quick greeting + ready-made wishes (2026-12-04; renamed from Quick share 2026-12-20)

Minimum-effort greetings for WhatsApp. **Signed-in only** (Anil's call) for
anything that leaves the browser; since 2026-12-18 signed-out visitors get a
watermarked preview at `/try/quick` (see "Try before you sign up").

- **Ready-made wishes** live in `web/src/lib/videoWishes.ts` (tested): per
  occasion, a chip label, English card text (<=80, Latin only: the video font
  has no Devanagari), English speech and a Hindi speech (<=200). Festival
  starts on Happy Diwali. Used by the Video greeting page (prefills; once the
  host edits, switching occasion/language never overwrites) and Quick greeting.
- **Quick greeting** = `/dashboard/quick` (inside Cards & greetings since
  2026-12-20, Anil approved simple-flow redesign; no top-bar tab of its own):
  occasion -> ready card
  (unsaved `GreetingCard`, drawn + shared in the browser, "Another design")
  and "Make the video" (existing `POST /make-video`, so it counts toward that
  daily cap and appears in the Video greetings list). No API of its own.
  Add an occasion: give it ideas in `videoWishes.ts` too.
- **Send money too** (Quick greeting, optional): prefilled Venmo / Cash App /
  PayPal pay links to the RECIPIENT's handle (`web/src/lib/sendMoney.ts`,
  tested). The sender pays in their own app; we never hold or see money.
  Stripe cash gifts stay event-only: greeting cash or gift cards need Stripe's
  written OK first (`infra/plans/greeting-gift-cards.md`).

## Animated cards share as MP4 (2026-12-19)

A card with an animated background (`themeOverrides.animatedBg`) is a video
behind a drawn card; a PNG drops the video and WhatsApp mangles GIFs. So every
DIGITAL share of such a card sends an MP4 the API makes (`api/src/lib/animatedCard`,
`routes/animatedCards.ts`, ROUTES.md "Animated card MP4"; web `lib/animatedCard.ts`).

- **Overlay = the preview.** `renderCardOverlay` (`web/src/lib/card/render.ts`)
  draws the card with `transparentBg` + the preview's `darkInk` (isLightClip)
  and `heroArt` (greetings' `artChosen`), as a PNG at 1080 wide. The API scales
  the clip to cover, adds the preview's 15% white wash, overlays the PNG.
  Change how CardCanvas / GreetingCard compose the backdrop = change both.
- **No user text in ffmpeg**: it is pixels in the PNG; ffmpeg runs with an
  argument array in a temp dir (video-invites conventions, `compose.ts` `run`/`probe`).
- Clips come from R2 (`templates/animated-bg/`), catalog-checked. Cache key =
  sha256(clip key, overlay bytes, render version); bump `RENDER_VERSION` when
  the encode changes. One render at a time, in-process, state in memory: the
  MP4 in R2 is the durable "ready". 6/min + 40/day real renders per host.
- **Events:** the designer's Save starts the render (`latest.json` records it
  with the card image key); "Share invitation" polls it ("Preparing your
  animated invite…"), shares `video/mp4` + "RSVP here" text, offers "Share
  still picture instead", Download video / picture; desktop fallback = download
  video + wa.me message + copy link. An own card is never animated.
- **Greetings / Quick greeting:** GreetingCard makes the video from what is on
  screen (saved greetings prefetch after save; Quick greeting on the tap), Share
  sends it with the `/g/<id>` link; "Download GIF" stays.
- Email can't carry video: emailed invitations/greetings keep the still card
  (or the motion GIF) + link. Video invites (`video-invite.tsx`) are separate.
- Cleanup: event delete sweeps `events/<id>/animated/`; greeting delete and
  account deletion sweep their prefixes (+ `quick-cards/<hostId>/`).

## Try before you sign up (2026-12-18)

Signed-out visitors design first, sign up to send. `/try` (chooser),
`/try/greeting` (`?holiday=1`), `/try/quick` reuse the real editors
(`GreetingForm` / `GreetingCard` / `QuickShare`) with `onSignUpGate`:

- The on-screen preview draws a diagonal "PREVIEW" mark (`watermark` in
  `lib/card/render.ts` `DrawCardOptions`, preview only). A signed-out visitor
  NEVER gets an export: Download, GIF, Share, Send, Save and "Make the video"
  all open the sign-up modal (`app/try/try-shell.tsx`). Signed-in cards keep
  only the small corner brand mark; don't enlarge it.
- Designs come from `GET /public/templates`: SYSTEM templates only, 60/min
  per IP. A host's own templates stay behind requireAuth.
- The draft lives in this browser (`lib/tryDraft.ts`, tested): JSON per kind
  in localStorage, the photo in IndexedDB (too big for localStorage). The
  modal sets `ev_pending_try` in sessionStorage (like `ev_pending_cohost`);
  `/login` (`?mode=register` opens sign-up) then goes to
  `/dashboard/finish-draft?kind=`, which creates the greeting through the
  normal API, uploads the photo via presign, clears the draft and opens it.
  Quick greeting saves nothing: `/dashboard/quick` restores its draft once.
- **Drafts are never restored silently (2026-12-23).** A draft left by an
  EARLIER visit (none of this tab's sessionStorage `rv-try-seen:<kind>`)
  shows `SavedDraftNotice` (try-shell): "Continuing your saved draft from
  <date>" + Start over (`startOverDraft`: deletes draft + photo/own card,
  reloads on defaults; the Hindi switch is the visitor's own setting and is
  left alone). Drafts expire after `DRAFT_KEEP_MS` (14 days) and are deleted
  when read. Greeting and Quick only write a draft once the visitor has
  touched the form. The invite draft keeps the occasion chip (`occasion`,
  optional: older drafts fall back to the design's category).
- No money in the signed-out flow: no print box, no Venmo/Cash App links, no
  video. Invitation CTAs ("Create your invitation", "Try it free", the
  Invitation chip) point at `/new/details`; "Sign in" stays. `/try/invite`
  redirects there (keeping `utm_*`).
- **Invitations** = the `/new` steps (next section), signed out: the same
  `invite` draft, plus the pasted guest list (`guests`) and the step to land
  back on (`step`). Replay = `createEvent` → `updateEvent` (design +
  description) → cover photo → guests (`sendInvites: false`) →
  `/dashboard/events/<id>/design?finish=1&then=<step>`, where the designer
  saves once (`autoSave`) so the card image carries the real link/QR, then
  hands back to `/new/<step>?event=<id>`. Never published, no cash gifts or
  paid extras before sign-up. `/login` opens on "Create an account" for
  `?mode=register` or a pending draft (`?mode=login` forces Sign in).
- Guest RSVP confirmation shows "Hosting something? Make your own free
  invite" (`e/[slug]/hosting-cta.tsx`, utm_source=rsvp_guest). Hidden on host
  previews and for anyone signed in (hosts and co-hosts always are).

## New invite: the four steps (2026-12-19, plan `infra/plans/simple-flow.md`)

`/new/<step>` = Details → Card → Guests → Send, one "Next: …" button per
screen + Back, progress bar and "Step N of 4" (`app/new/flow.tsx`). Step
order, hrefs, redirects, the guest paste parser and the post-sign-up resume
are pure in `web/src/lib/newFlow.ts` (tested). Outside `/dashboard` so a
signed-out visitor can use it; `app/new/[step]/page.tsx` decides signed in
(token) vs out and redirects a step that has nothing to work on to Details.

- **Signed in:** Details creates a DRAFT event and every later step carries
  `?event=<id>`. **Guests (R3)**: paste names/phones/emails, CSV/Google
  Contacts (`GuestImport sendInvites={false}`), "Pick from my contacts" (when
  the address book exists), list with remove, "Skip, I'll share one link in a
  group chat". Always `sendInvites: false`, also on a live event: nobody is
  contacted from this step. **Send (R3), no separate Publish**: one big green
  "Share on WhatsApp" (`WhatsAppInviteButton` in share.tsx = Share invitation:
  card picture or animated MP4 + tap-to-RSVP link), then Copy link, "Email N
  guests" (uninvited with an address, `send-invitations`; "M will go out later
  today" on `quotaExhausted`), Text (sms:), QR, and each phone guest's own
  wa.me link (invite_token). The FIRST send action publishes (one shared
  promise, awaited by share taps for at most ~3 s, see below) and shows
  "Your invite is live. Anyone with the link can RSVP." once; no confirm.
  "Preview as a guest" uses the draft preview link. Pure state in
  `lib/sendFlow.ts` (tested). The event page's Publish buttons became "Send
  invite" → `/new/send?event=`. **Publish race (R4):** share taps await the
  publish for at most ~3 s (`liveBeforeShare`, tested) before
  `navigator.share` / wa.me / sms:, so a fast guest never meets a 404; a share
  refused for an expired tap shows "Tap again to share".
- **Signed out:** the local `invite` draft (`lib/tryDraft`), watermarked
  `CardEditor` (`signedOut.onNext` moves on instead of gating), sign-up only
  at Send (or Download/Save).
- **Details** = `EventForm variant="steps"`: occasion chips (template
  categories; picks that category's first design), name, date + time +
  timezone (`lib/tzAbbr` labels, browser zone default), where; the rest under
  "More options". It sends NO `themeOverrides` (the Card step owns them);
  changing the occasion on an existing draft resets them to `{}`.
- Entry points: the top bar's "New invite" button, Home's hero button, events
  list "New invite", help topics, landing CTAs. `/dashboard/events/new` redirects.
- **Card (R2) = ONE card editor** (`dashboard/events/[eventId]/design/card-editor.tsx`
  `CardEditor`), used by `/new/card` AND `/dashboard/events/<id>/design`
  (+ "Back to event"; `?own=1` / `?tab=style` pick the first tab). Live
  preview (sticky on desktop, first on phones), then tabs: **Designs**
  (TemplatePicker; animated clips marked, saved as
  `themeOverrides.animatedBg`), **Upload my own** (`OwnCardEditor`, also
  signed out: the picture waits in IndexedDB via `tryDraft`
  `saveDraftOwnCard`, the draft's `ownCard.use` says which card the visitor
  went on with, `finish-draft` uploads it through the own-card path and the
  designer's `?finish=1` autoSave renders the composite), **Style**
  (`card-style-controls.tsx`: photo, words, text size + fonts, colours + art,
  shape). Template, clip and look are local until the primary button saves
  what the open tab shows (designed card: templateId + themeOverrides +
  image + MP4 pre-render; own tab: the own card). Switching designs keeps
  the host's label text, photo framing, card size, QR/message switches and
  text sizes and resets only the design's look (`lib/card/designSwitch.ts`,
  tested). **Edit details (`event-form.tsx` full) is details only**: no
  picker or artwork, sends no templateId/themeOverrides, links to the card.
- **R5 (2026-12-20):** top bar (Home, Cards & greetings, New invite), the
  names (Quick greeting, Video greeting, Video invite) and the greeting form
  grouped into 1. Words / 2. Design (fine-tuning under a collapsed "More
  style options") / 3. Send, behaviour unchanged. See "Signed-in pages".

## India free-only market (2026-12-19, migration 0032, `api/src/lib/market`)

Plan: India PRs I1-I6 (Anil, "all yes"). India launches with NOTHING paid.

- `users.market` (ISO-2, default `US`, existing accounts backfilled US). Set
  at `POST /auth/register` from Cloudflare's `CF-IPCountry` (only `IN` maps to
  IN; every other country is US for now), changed by the host with
  `PATCH /auth/me {market}` (supported list `US` | `IN`, account page).
- **`freeOnlyMarket(market)`** (pure, `lib/market/policy.ts`, tested) is
  asked inside EVERY paid access check, for the EVENT OWNER: video invites
  (`videoInvitesVisible` + paid tiers hidden and refused 404), cash gifts
  (`giftsVisible`, `eventAcceptsGifts`), paid upgrades (`paidUpgradesOn` =
  off: no guest cap, no 402/409, no festival pack), printing / holiday cards /
  contacts (`printVisible`), business cards (`businessCardsVisible`). A NEW
  paid feature must call `freeOnlyUser(ownerId)` in its access.ts too.
- `/auth/me` adds `market`, `features.market` and `features.payments`
  (`paymentsVisible`: false for IN, or when nothing paid is visible). The web
  hides purchases on `payments === false` (`usePaymentsAllowed`), and hides
  Venmo/Cash App/PayPal chip-in, Quick share "send money" and the mailing
  address ask by MARKET, since those are free for US hosts.
- Guest page: `toPublicEvent()` forces `rsvp.askMailingAddress` false and
  `extras.chipIn` empty (`extras.moneyLinks: false`) for an IN owner; the
  RSVP route ignores address fields for them.
- **I3 (designs, order, free voice):** ten Indian designs in `seed.ts`
  ("India set": Haldi, Roka & Engagement, Mundan, Annaprashan, Garba Night,
  Lohri, Pongal, Onam, Eid Invitation, Raksha Bandhan; existing art only) and
  their wishes in `videoWishes.ts`. For IN, occasion tabs/chips go Indian
  first and Thanksgiving/Christmas last (`sortCategoriesFor`,
  `sortVideoOccasionsFor` in `web/src/lib/templateCategories.ts`, tested).
  Simple video invites are FREE for an IN owner whatever
  `VIDEO_INVITE_PRICE_SIMPLE_CENTS` says (`hostPriceCents`), still capped at
  `FREE_SIMPLE_PER_DAY`, and their narration is read by a free edge-tts voice
  (`narrateFree`: hi-IN-Swara for Devanagari text, else en-IN-Neerja), never
  Google/fal; no edge-tts = no voice. `voice_provider` = `edge`.

## Hindi typing (2026-12-20, `web/src/lib/hindi`, `web/src/components/hindi`)

Hosts type "Shubh Vivah" on an English keyboard and get "शुभ विवाह". All in the
browser: no network call, no server model, no package (names must not leave
the site). Off by default, one switch for the site (localStorage
`rsvpvault-hindi-typing`), prominent when `useMarket()` is IN, works signed out.

- **`<HindiField value onValue>`** replaces `Input`/`Textarea` (add `rows`) for
  words that go on a card; `<HindiSwitch/>` goes above the first one,
  `<HindiWordings occasion=…/>` offers ready-made words (`wording.ts`),
  filtered to the page's occasion by ONE table, `occasions.ts`
  `WORDING_OCCASIONS` (wording id → template categories; Party / Anything
  else / unknown / none = all, Business and the US holidays = hidden; a new
  wording needs a row, tested). Never use it for
  addresses, links, emails, guest names or anything drawn onto a video.
- It works from the text before/after a change (`convertText.ts`, pure,
  tested), never key codes: Android reports 229. Nothing is changed while a
  keyboard is composing. Replacements go through `execCommand("insertText")`
  so Ctrl+Z works; undo, delete and paste are never converted.
- **Engine** (`engine.ts`, lazy via `load.ts`): dictionary by sound first, then
  rules ranked by a letter model built from the dictionary. To improve it, add
  words to `dictionary.ts`; do NOT tune on `heldout.fixture.ts`.
  `engine.heldout.test.ts` prints the accuracy (`--silent=false
  --reporter=verbose`) and fails if it drops.
- **Fonts:** `fontStackFor(key, text)` adds the Devanagari partner
  (`HINDI_FONTS` in `fontStacks.ts`) only when the text has Hindi; English
  stacks and requests are unchanged. A new font key needs a partner (tested).
  Canvas callers pass `cardHasHindi(content, eyebrow)` to `ensureCardFonts`.
  `render.ts` gives Hindi lines no letter spacing and 1.5 line height, and cuts
  only between `graphemes()`.
- **Videos can't draw Hindi** (`stripUnsupportedGlyphs`): video text is
  prefilled with `romaniseText()` and the forms say so.

## Referrals and nudges (2026-12-23, migration 0034, `api/src/lib/referrals`)

Ambassadors (event helpers in India) are paid by 3PandaLabs for each
QUALIFIED user who signed up with their code. **The user never gets any
reward** (Google Play bans incentivised installs; RsvpVault stays free).
Codes are made in the admin site; the counter Worker
(`https://counts.3pandalabs.com`, `REF_COUNTER_URL`) answers `/ref/check`
and counts `/ref/click`.

- **Capture (web `lib/referral.ts`, tested):** `?ref=CODE` on any page
  (uppercased, `/^[A-Z0-9]{3,16}$/`) is kept in a first-party cookie
  (`rv_ref`) + localStorage (`rv-ref`) for 30 days; the FIRST code wins.
  One anonymous `/ref/click` beacon per visit. The TWA shares Chrome's
  storage, and `?ref=` on its start URL works the same way. Play links go
  through `components/PlayStoreLink.tsx` (`&referrer=ref%3DCODE`).
- **Sign-up:** `ref` + a random `deviceId` (localStorage `rv-device`) go with
  `POST /auth/register`. The check fails open (timeout 1.5 s = tag anyway; only
  `{active:false}` drops it). `users.ref_code` / `ref_tagged_at` are set
  ONLY there, never later.
- **Qualified** (`isQualified`, the same SQL in `lib/referrals/metrics.ts`) =
  code + `activated_at` within 7 days (first event created, or first RSVP to
  someone else's invite) + `ref_returned_at` (first authenticated request on
  day 23-37) + not `ref_flag`. `last_seen_at` is written at most once a UTC
  day from an `onResponse` hook (in-memory skip + conditional UPDATE).
- **Flags** (`ref_flag` + `ref_flag_reason`): `same_device` (an earlier
  account has the same device hash; accounts have no phone numbers),
  `ip_burst` (more than 3 referred sign-ups for one code from one salted
  /24 or /48 hash in 24 h: the extras), `no_real_guests` (activated by an
  event and, by day 37, no reply on their events from anyone but themselves
  by user, email or device; `guest_responders` + `jobs/referralFlags.ts`).
  Thresholds are constants in `policy.ts`.
- **Nudge** (in-app only; no email, which would need CAN-SPAM unsubscribe +
  a postal address, and no push, which the app doesn't have):
  `dashboard/nudge-banner.tsx` asks `GET /me/nudge` (14+ days old, no event
  in 30 days, not dismissed in 30), Hindi copy with the Hindi switch
  (`lib/nudge.ts`). `nudged_at`, `nudge_converted_at` (event within 14 days).
- `/metrics` adds top-level `referrals` and `nudges` (aggregate, real
  customers only) next to the shared envelope.
- Phase 2 (not built): native Play Install Referrer in the Android wrapper
  (needs a Play release).

## Not used here

No Temporal, no native mobile app (`android/` is only a TWA shell), no Supabase. The hourly job above is deliberately
the small version; if durable multi-step work ever genuinely needs retries,
visibility and backoff, follow the RentVault worker pattern rather than growing
that interval into a queue.
