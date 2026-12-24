# RsvpVault API routes

`H` = requires a host access token (`Authorization: Bearer <jwt>`).
`P` = public/anonymous — the event slug and the guest invite token are the only
credentials. See `CLAUDE.md` for the rules those routes must follow.

## Auth

| | Method | Path | Notes |
|---|---|---|---|
| P | POST | `/auth/register` | 409 on an existing address, deliberately indistinguishable from other failures. Sets `users.market` from `CF-IPCountry` (only `IN` → IN, else US). Optional `ref` (referral code, checked with the counter's `/ref/check`, tagged anyway if it fails) and `deviceId` (stored as a salted hash); see "Referrals and nudges" |
| P | POST | `/auth/login` | → `accessToken` (15m) + `refreshToken` (30d) |
| P | POST | `/auth/refresh` | Rotates: the presented token is destroyed |
| P | POST | `/auth/logout` | Always 204 |
| P | POST | `/auth/forgot-password` | Always 204 — an unknown address must be indistinguishable from a known one |
| P | POST | `/auth/reset-password` | Single-use token, 30m TTL; revokes every session on success |
| H | GET | `/auth/me` | `market` + `features.market` (`US` \| `IN`) and `features.payments` (false in a free-only market or when nothing paid is visible) |
| H | PATCH | `/auth/me` | `{market: "US" \| "IN"}` → `{market}` (400 for anything else). IN = free only, see "India free-only market" |
| H | DELETE | `/auth/sessions` | Revokes every session for the caller |

## Account

| | Method | Path | Notes |
|---|---|---|---|
| H | POST | `/me/delete` | `{ password }` re-confirmation (403 `wrong_password`; 5 tries / 15 min per account). Deletes the host, their events (guests, RSVPs, guestbook, announcements, views), host templates, sessions and reset tokens in one transaction; R2 objects under each `events/<id>/` are swept best-effort after commit |
| H | GET | `/me/address` | The host's own postal address (printed cards, migration 0025): `{address: {name, addressLine1, addressLine2, city, region, postalCode, country, updatedAt} \| null}` |
| H | PUT | `/me/address` | Same fields. All blank = delete it; otherwise `name` + a complete US address (2-letter state, 5/9-digit ZIP). 400 `name_required` / `address_incomplete` / `invalid_state` / `invalid_zip` / `unsupported_country` |

## Contacts: the host's address book (holiday cards, migration 0027; 404 unless printing is visible to the caller, like "Printed cards")

`routes/contacts.ts`, rules in `lib/print/contacts.ts` (tested). Owner only: a contact is returned to the host who saved it and to nobody else. Name required; email optional; address all blank or a complete US address (`lib/print/address.ts`). Dedupe: case-insensitive name + ZIP per host (`uq_contacts_host_name_zip`). Up to 2,000 per host. Deleted with the account (FK cascade).

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/me/contacts` | `{contacts: [{id, name, email, addressLine1, addressLine2, city, region, postalCode, country, hasAddress, addressVerifiedAt, addressDeliverable, createdAt, updatedAt}], max}`, by name |
| H | POST | `/me/contacts` | `{contacts: [{name, email?, addressLine1?, ...}]}` (1-500; the web's CSV import batches) → `{added, skipped, overLimit, problems: [{index, reason}], contacts}`. Bad rows and duplicates are skipped, never fatal. A single add that fails: 400 with the problem (`name_required`, `bad_email`, `address_incomplete`, `invalid_state`, `invalid_zip`, `unsupported_country`) or 409 `duplicate` / `contact_limit` |
| H | POST | `/me/contacts/from-event` | `{eventId}` (owner only) → copies guests with a complete US address (email too) → same as POST plus `{guests, withAddress}` |
| H | PATCH | `/me/contacts/:contactId` | Replaces name, email and address (same body as one POST row). An address change clears its verification. 409 `conflict` = same name + ZIP as another contact |
| H | DELETE | `/me/contacts/:contactId` | 204. Paid print items keep their address snapshot (`contact_id` set null) |

## Contact

| | Method | Path | Notes |
|---|---|---|---|
| P | POST | `/contact` | `{ name, email, message, website? }` (`website` is a honeypot → silent 204). Relays one email to `SUPPORT_EMAIL` via the mailer gateway, Reply-To = sender; stores nothing. 5/hour per IP, 40/hour overall → 429; 503 `mailer_unavailable` if not delivered |

## Events (host hub)

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/events` | List with RSVP tallies joined in — one round trip for the dashboard |
| H | POST | `/events` | Cover image is set afterwards by PATCH (the key needs the event id) |
| H | GET | `/events/:eventId` | |
| H | PATCH | `/events/:eventId` | Replacing the cover deletes the old R2 object |
| H | POST | `/events/:eventId/publish` | Rejects an event with no title/date |
| H | POST | `/events/:eventId/preview-link` | Signed, event-scoped, 2-hour token; `/e/:slug?p=…` then serves the draft as guests will see it |
| H | DELETE | `/events/:eventId` | Guests, guestbook, announcements and views cascade |
| H | GET | `/events/:eventId/analytics` | RSVP tally, views, unique visitors, views-by-day, response rate |
| H | GET | `/events/:eventId/guests.csv` | Formula-injection-safe, UTF-8 BOM for Excel |

## Guests / invitations

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/events/:eventId/guests` | `?status=` filter |
| H | POST | `/events/:eventId/guests` | Single add and bulk import (≤500); duplicate emails skipped, never overwritten. With paid upgrades on for the owner and the event not upgraded: 402 `{error: "guest_cap", cap, current}` when the NEW rows would pass `FREE_GUEST_CAP` (25); nothing is added, existing guests stay. Works on a DRAFT too (simple flow R3): saved, never contacted. `sendInvites` (default true) emails only on a published event and marks those guests queued (`invite_queued_at`) |
| H | POST | `/events/:eventId/guests/send-invitations` | `{ guestIds? }`: guests with an email and `invitedAt` null; 409 `event_not_published` on a draft. Queues them, then sends (quota, test mode). Returns `recipients, delivered, failed, failedGuests, testNotSent, quotaExhausted, emailConfigured`; the hourly job finishes queued guests the quota left |
| H | PATCH | `/events/:eventId/guests/:guestId` | Host can record an RSVP received by phone/text |

Mailing address (printed cards, migration 0025): guest rows carry `addressLine1`, `addressLine2`, `city`, `region`, `postalCode`, `country` (ISO-2, null until set), `addressVerifiedAt`, `addressDeliverable`. POST (per guest) and PATCH accept the six input fields; an address must be all blank or a complete US address (`lib/print/address.ts`), else 400 with the problem (POST adds `index`). PATCH merges the fields sent over the stored address; any change clears the verification. Host-only: listed here and in `guests.csv`, never by a public route.
| H | DELETE | `/events/:eventId/guests/:guestId` | |
| H | POST | `/events/:eventId/guests/:guestId/rotate-token` | For a personal link that leaked to a group chat |
| H | GET | `/events/:eventId/rsvp-log` | Append-only history of status changes |

## Guestbook moderation

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/events/:eventId/guestbook` | Includes hidden posts |
| H | PATCH | `/events/:eventId/guestbook/:postId` | `{ status: visible \| hidden }` |
| H | DELETE | `/events/:eventId/guestbook/:postId` | Also deletes the R2 object |

## Announcements

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/events/:eventId/announcements` | |
| H | POST | `/events/:eventId/announcements` | 409 `event_not_published` on a draft. Audience: all/attending/pending/maybe/declined. Row is written before the send so a partial delivery is still visible |
| H | POST | `/events/:eventId/photo-album/share` | Mails `events.photo_album_url` as a button; 409 `no_photo_album` if unset. Records an announcement row like any other broadcast |

## Templates

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/templates` | System templates + the caller's own |
| H | POST | `/templates` | Saved as a host template; key is namespaced by user id |
| H | DELETE | `/templates/:templateId` | System templates can't be deleted (predicate requires `created_by = caller`) |
| P | GET | `/public/templates` | SYSTEM templates only (never a host's own), for the signed-out `/try` editor. 60/min per IP (429 `too_many_requests`), `cache-control: public, max-age=300` |

## Storage (R2 presigned URLs)

| | Method | Path | Notes |
|---|---|---|---|
| H | POST | `/events/:eventId/cover/presign-upload` | Key generated server-side; image content types only, pinned into the signature |
| H | POST | `/events/:eventId/own-card/presign-upload` | "Upload your own card": the host's artwork as uploaded, key `events/<id>/own-card/<uuid>`; stored on the event via PATCH `themeOverrides.ownCard` (key must be under the same event) |
| H | POST | `/storage/presign-download` | Authorized by the key's `events/<id>/` prefix |
| P | POST | `/public/events/:slug/guestbook/presign-upload` | Only when the event allows guest photos |

## Animated card MP4 (free; `routes/animatedCards.ts`, rules in `lib/animatedCard/policy.ts`)

A card with an animated background (`themeOverrides.animatedBg`) shares as an MP4: the browser uploads the card with the clip's area transparent (overlay PNG), the API lays it over the clip with ffmpeg (H.264 yuv420p + silent AAC, faststart, the card's aspect with the longest side 1080, one loop of the clip, 6-15 s, aimed under 5 MB). Three owners of the same three routes: `/events/:eventId/animated-card` (owner or co-host), `/greetings/:greetingId/animated-card` (owner), `/quick/animated-card` (the caller; Quick share has no saved greeting). Objects live under `events/<id>/animated/`, `greetings/<id>/animated/`, `quick-cards/<hostId>/animated/` (deleted with the event / greeting / account). One render at a time, in the background; state in memory (a lost render reads `none`, ask again).

| | Method | Path | Notes |
|---|---|---|---|
| H | POST | `<base>/overlay` | `{size}` (bytes, max 8 MB) → `{key, uploadUrl}`: presigned PUT, `image/png`, exact length signed, key `<prefix>overlay-<uuid>.png` |
| H | POST | `<base>` | `{overlayKey, clip?: {category, slug}, latest?}` → `{status: "ready", key, url}` (cached: same clip + same overlay bytes) or 202 `{status: "rendering", key}`. Events use the SAVED clip; greetings/quick the `clip` sent (catalog-checked). Events/greetings write `latest.json` (the newest render) unless `latest: false` (the designer's one-off "Download video"). The overlay is deleted after the render. 400 `invalid_key` / `overlay_missing` / `overlay_invalid` / `overlay_too_large`, 409 `not_animated` (no clip, or an own card), 429 `animated_card_limit` (6/min, 40/day per host, in memory; cache hits are free), 503 `animated_card_unavailable` (no ffmpeg) |
| H | GET | `<base>?key=` | Status of one MP4: `ready` (+ 10-min presigned `url`), `rendering`, `failed`, `none`. Without `key` (events/greetings): the newest render; events answer `stale` when it was made for another card image or clip |

## Video invites (404 unless `VIDEO_INVITES=on`, or `=admins` and the caller is a real admin / an admin's test host)

`/auth/me` returns `features.videoInvites` (the same decision, made on the server).

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/events/:eventId/video-invite` | `available`, per-tier `tiers` (Simple: ffmpeg; Pro: Google/fal; paid tiers also need Stripe), prices (Simple may be 0 = free), occasions, `lineMax`, `freePerDay`, script cap, the event's latest order (`state`: paying/making/ready/failed, `lines` for Simple) with a presigned `videoUrl` when ready |
| H | POST | `/events/:eventId/video-invite/photo/presign-upload` | Pro photo, key `events/<id>/video-photo/<uuid>` |
| H | POST | `/events/:eventId/video-invite/checkout` | Simple: `{tier:"simple", occasion, lines:{kicker, headline, when, where}, variant?: 1-5, narration?: string}` (narration: same rules as a Pro script, 400 `narration_too_short/too_long/has_link`; empty = music only); Pro: `{tier:"pro", occasion, script, photoKey, attested:true}`. Paid → `{checkoutUrl}` (order `pending_payment`, nothing generated until the webhook). Free Simple (price 0) → `{queued:true}` (order `paid` at once; 429 `free_daily_limit` after 5 per host per UTC day). 400 `headline_required` / `line_too_long` / `line_has_link` / `script_*` / `photo_required` / `attestation_required`, 409 `video_invite_in_progress`, 503 `video_invites_unavailable` |
| P | POST | `/webhooks/stripe` | Signature over the raw body. Ignores anything not `metadata.app=rsvpvault, kind=video_invite`. Paid session → order `paid` (amount checked); expired → `cancelled` |

## Panda video greeting (free; `routes/pandaVoice.ts`)

Wishes read aloud by a free edge-tts voice over one of the category's panda
clips, music ducked underneath (`lib/pandaVoice/*`). Endpoint names and fields
match the agreed reference `app.py` — do not rename them.

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/voices` | `{voices, max_chars, card_text_max, available}` (`available` = the edge-tts CLI runs here) |
| H | GET | `/panda-videos` | The host's saved exports, newest first (≤24): `{videos: [{id, category, cardText, createdAt, sentRecipients, videoUrl (presigned)}]}` |
| H | POST | `/preview-voice` | `{text (≤300), voice, rate?: normal\|slow}` → the voice MP3, cached in R2 by sha256(voice\|text\|rate). 400 `unknown_voice`/`empty_text`, 503 `voiceover_unavailable` |
| H | POST | `/make-video` | `{text, voice, rate?, category, video: "panda-1..5", card_text? (≤80, drawn onto the clip), music_volume?}` → the final MP4 (voice narrates over the looping clip + `api/music/<category>.mp3` sidechain-ducked; no music file = voice-only). Saved to R2 `panda-videos/<hostId>/<id>.mp4` + a `panda_videos` row (migration 0020); the saved id comes back in the `x-panda-video-id` header (exposed via CORS) and powers the public `/p/<id>` page. 10 per host per UTC day → 429 `free_daily_limit`; with paid upgrades on and an active Festival pack, 100/day → 429 `daily_limit`. Clip keys are allowlisted, 404 `video_not_found` otherwise |
| P | GET | `/public/panda-videos/:id` | The id (random UUID) is the whole credential, like event slugs. → `{videoUrl (presigned), category}` — never the host or the wishes text |
| H | POST | `/panda-videos/:id/send` | Email the video (greeting-card send flow, no attachment — a watch button to `/p/<id>`). `{recipients (≤200), subject?, message?}` via `sendGuestMail` (test-mode guard + daily allowance) → delivery counts + the accumulated `sentRecipients` ("Already sent to", migration 0022 — scheduled dispatches append too) |
| H | POST | `/panda-videos/:id/schedule` | Same email, queued: `+{scheduledAt}` (≥1 min out, ≤1 year; 400 `schedule_in_past`/`schedule_too_far`) → a `scheduled_sends` row (`panda_video_id`, migration 0021) dispatched by the same interval job as greeting sends |
| H | GET | `/panda-videos/:id/scheduled` | Pending scheduled sends for this video, soonest first |
| H | DELETE | `/panda-videos/:id/scheduled/:sendId` | Cancel while still pending (409 `not_cancelable` otherwise) |
| H | DELETE | `/panda-videos/:id` | Deletes the row (pending scheduled sends cascade), then the MP4 in R2 best-effort; the public `/p/<id>` link dies with it |

## Admin tools (requireRealAdmin: role re-read from the DB; 403 inside a test host)

| | Method | Path | Notes |
|---|---|---|---|
| H | PATCH | `/auth/me/test-mode` | `{on}` → admin "Test as host" (403 non-admin / test host). `/auth/me` returns `testAsHost`, `testHost`, `testMode`, `isInternal`, `internalLabel`; `role` stays the REAL role |
| A | GET | `/admin/overview` | Counts: real hosts (excl. admins, test hosts, internal, marked test), events, guests, greetings, video orders, refund queue, real revenue |
| A | GET | `/admin/print?days=` | Printed cards report (real customers, no test orders, refunded ends left out): orders, cards, retail, provider cost, margin (known-cost orders), attach rate, cards/order; monthly by provider + country (12 months); 50 newest paid orders, refund_needed first. Holiday cards (`source = greeting`, migration 0027) are inside the totals and also in `holiday: {orders, cards, retailCents, costedRetailCents, costCents, marginCents, shareOfRetail}`; the attach rate stays events-only; `recent[]` has `source`, `eventId` null and `eventTitle` "Holiday cards: <greeting>" for them. Mixed orders (migration 0029): order counts use `coalesce(parent_order_id, id)` (counted once), money and cards per row; `recent[].partOf` = the order a hand-out pack row belongs to |
| A | GET | `/admin/marketing` | Real sign-ups grouped by first-touch `signup_source/medium/campaign` (migration 0031; last 7 / 30 days / all time); `meta`: Meta ads insights per campaign (lifetime spend, impressions, reach, link clicks, landing page views, cost per view) when `META_AD_ACCOUNT_ID` + `META_ADS_ACCESS_TOKEN` are set (cached 15 min), else `{configured:false}`; `metaSignups` (sources facebook/instagram/fb/ig/meta), `metaSpendCents`, `costPerMetaSignupCents` |
| A | GET | `/admin/print/funding?fresh=1` | Printer accounts: Lob pieces on a funding hold, Gelato payment problems (lib/print/funding.ts) |
| A | GET | `/admin/users?q=` | Up to 200, newest first; flags, events/greetings counts |
| A | POST | `/admin/users/:id/flags` | `{isInternal?, internalLabel?, markedTest?}`. 409 `cannot_mark_test` (admins, test hosts) / `cannot_mark_internal` (test hosts). Changes no price, gate or email |
| A | GET | `/admin/events?q=` | Up to 200; `hostTest` = ours |
| A | GET | `/admin/video-invites?refundNeeded=1` | Orders, refund queue first |
| A | POST | `/admin/video-invites/:id/refunded` | `failed` → `refunded` after the Stripe refund; 409 `not_failed` |
| H | GET/POST | `/test-hosts` | Real admin (or from inside one of their test hosts): list / create (`{name}`, max 50). *.invalid email, random password |
| H | POST | `/test-hosts/:id/switch` | `{refreshToken?}` → a new token pair for the test host (old session ended). 404 unless the caller's admin owns it |
| H | POST | `/test-hosts/back` | Only from a session carrying the `testOwner` claim, re-checked against `users.test_owner_id` → the admin's token pair |

`A` = admin only. `/auth/login` refuses test hosts (401); `/auth/forgot-password` sends nothing to a *.invalid address.

## Cash gifts (404 unless `CASH_GIFTS=on`, or `=admins` and the caller is a real admin / an admin's test host)

Stripe mode: TEST for everyone unless `GIFTS_STRIPE_MODE=live`; then live for real hosts and still TEST for an admin testing as host or a test host (409 `gifts_test_unavailable` when no test key). `/auth/me` returns `features.cashGifts`.

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/gifts/account` | `{mode, status: none/needs_info/pending/ready, available, reason?}`; refreshes the status from Stripe when an account exists |
| H | POST | `/gifts/account/onboard` | `{eventId}` → `{url}`: creates the Express account if needed (Accounts v2 by default: US individual, recipient + `stripe_transfers`, Express dashboard, platform fee/loss collector; then a v1 update sets the 7-day payout delay. `GIFTS_STRIPE_ACCOUNTS_API=v1` uses the old v1 Express form) and a Stripe-hosted Account Link back to the event page (`?gifts=return` / `?gifts=refresh`) |
| H | POST | `/gifts/account/dashboard` | `{url}`: one-time Express dashboard login link. 409 `no_account` |
| H | GET | `/events/:eventId/gifts` | Settings (`enabled`, `suggestedCents`, `message`), limits, fee rates, `receivedCents`, the gifts (name, amount, message, status). Host only |
| H | PATCH | `/events/:eventId/gifts` | `{enabled?, suggestedCents?, message?}`. Enabling needs a `ready` account: 409 `gifts_account_not_ready` |
| P | POST | `/public/events/:slug/gift` | `{amountCents, name?, message?}` → `{checkoutUrl, breakdown}`. Published events with gifts on and a ready host only (404 `gifts_not_available`). 400 `amount_too_small/large`, 429 `event_daily_cap` / `event_cap` / `too_many_requests` (10/hour per IP). Destination charge to the host, `application_fee_amount` = our cut + card fee |
| A | GET | `/admin/gifts` | Disputed first |

On the first paid delivery (the conditional `pending -> paid` UPDATE) the webhook emails the host "You got a gift" and the guest a receipt (address from Checkout `customer_details.email`, stored in `gifts.guest_email`). Retries send nothing. A paid event whose `livemode` doesn't match the gift's mode is refused (`mode mismatch`); only a FULL `charge.refunded` marks a gift refunded.

`toPublicEvent().gifts` = `{suggestedCents, message, minCents, maxCents, fees, testMode}` or null; never amounts given. `/me/delete` answers 409 `recent_gifts` while the host has a live gift paid in the last 120 days or one disputed.

### Stripe webhook endpoints (all to `POST /webhooks/stripe`)

All four point at `https://api.rsvpvault.3pandalabs.com/webhooks/stripe`: a hostname, never an IP, so a server move needs no Stripe change.

| Endpoint (Stripe dashboard) | Events | Secret env |
|---|---|---|
| Platform, live ("Your account") | `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed` | `STRIPE_WEBHOOK_SECRET` |
| Connect, live ("Connected accounts") | `account.updated` | `STRIPE_CONNECT_WEBHOOK_SECRET` |
| Platform, test | same as platform live | `STRIPE_TEST_WEBHOOK_SECRET` |
| Connect, test | `account.updated` | `STRIPE_TEST_CONNECT_WEBHOOK_SECRET` |

Any configured secret that verifies the signature is accepted; events not tagged rsvpvault are answered 200 and ignored.

## Paid upgrades (404 unless `PAID_UPGRADES=on`, or `=admins` and the caller is a real admin / an admin's test host)

`routes/upgrades.ts`, rules in `lib/upgrades/policy.ts`. `/auth/me` returns `features.paidUpgrades`. Prices `UPGRADE_PRICE_FESTIVAL_PACK_CENTS` (499), `UPGRADE_PRICE_EVENT_CENTS` (999), `UPGRADE_PRICE_YEARLY_CENTS` (2900); test mode = 50 cents, tagged `test_mode=1`.

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/upgrades` | `{available, testMode, prices, freeGuestCap, pandaPerDay: {free, festivalPack}, entitlements: [{id, kind, eventId, startsAt, endsAt, testMode}]}` (active and in their window only) |
| H | POST | `/upgrades/checkout` | `{kind: festival_pack\|event_upgrade\|yearly, eventId? (required for event_upgrade, owner only), returnPath? (/dashboard/... only)}` → `{checkoutUrl}`. Creates a `pending` entitlement + Checkout session (`metadata.app=rsvpvault, kind=upgrade, upgrade_kind, entitlement_id`). 400 `event_required`, 409 `already_upgraded`, 503 `upgrades_unavailable` (no Stripe), 502 `checkout_failed` |
| P | POST | `/webhooks/stripe` | (shared route) `checkout.session.completed` / `async_payment_succeeded` for `kind=upgrade` → entitlement `active` (conditional on `pending`; amount checked, 400 on mismatch); festival pack 60 days, yearly 365 days (a second one stacks after the running one), event upgrade no end. `checkout.session.expired` deletes the pending row |

Gates (only while PAID_UPGRADES is on for the event owner / host): `POST /events/:eventId/guests` 402 `guest_cap`; `POST /public/events/:slug/rsvp` (open RSVP, no token) 409 `guest_list_full` once the list is at the cap; `/make-video` 10 → 100 a day with a Festival pack. A yearly upgrade counts as an event upgrade on every event.

## Printed cards (404 unless `PRINT_US=on`, or `=admins` and the caller is a real admin / an admin's test host)

`routes/print.ts`, rules in `lib/print/orderPolicy.ts` + `lib/print/policy.ts`. Owner only (`loadOwnedEvent`). US only. Modes: `mail_to_guests` (Lob 6x9 postcard per guest, `PRINT_PROVIDER_LOB=on`), `ship_to_host` (Gelato two-sided 5x7 cards in packs of 10: quantity 10, 20, 30..., `PRINT_PROVIDER_GELATO=on`). Prices tax-inclusive: `PRINT_PRICE_MAIL_CENTS` (249), `PRINT_PRICE_SHIP_CENTS` (199); test mode = 50 cents. Cutoffs `PRINT_CUTOFF_MAIL_DAYS` (7), `PRINT_CUTOFF_SHIP_DAYS` (5).

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/events/:eventId/print` | `{testMode, today, modes: {mail_to_guests, ship_to_host: {available, reason, products, unitCents, minCards, cutoffDays}}, guests: {ready, missing, undeliverable}, hostAddress, defaultBackMessage, orders}` |
| H | GET | `/events/:eventId/print/quote?mode&sendDate&quantity?` | `{quantity, minCards, cardStep, unitCents, retailCents, totalCents, taxIncluded, delivery: {earliest, latest, estimated}, cutoff: {result: ok\|warn\|block, reason}}` |
| H | POST | `/events/:eventId/print/verify-addresses` | Lob US verification of unchecked ready guests (max 100) → `{checked, deliverable, undeliverable}` |
| H | POST | `/events/:eventId/print/artwork/presign-upload` | `{contentType: "image/png"}` → `{key, uploadUrl}` under `events/<id>/print/art/` |
| H | POST | `/events/:eventId/print/checkout` | `{mode, product, sendDate, artworkKey, backMessage?, guestIds?, quantity?, shipTo?}` → `{checkoutUrl, orderId}`. Builds front/back PDFs (pdf-lib; ship to host: ONE 2-page PDF, front + card back with `backMessage`) at `events/<id>/print/<orderId>/`, snapshots addresses, inserts `pending_payment` + Checkout (`metadata.app=rsvpvault, kind=print, print_order_id`). 400 `bad_product` / `send_date_*` / `artwork_required` / `no_addresses` / `below_minimum` / `not_pack_multiple` / `print_png_wrong_size`, 409 `print_cutoff` / `print_order_in_progress`, 503 `print_unavailable`, 502 `checkout_failed` |
| H | GET | `/events/:eventId/print/mixed-quote?sendDate&postcards&packCards` | Mixed order (PRINTING.md "One order, a choice per person"): `{mode: "mixed", sendDate, postcards, packCards, testMode, lines: [{mode, quantity, packs, unitCents, packCents, retailCents}], retailCents, totalCents, taxIncluded, parts: [per-part quote as above], cutoff: {result, reason, mode}}` (worst part's cutoff), or `problem` (`nothing_to_print`, `not_pack_multiple`, ...) instead of the prices |
| H | POST | `/events/:eventId/print/checkout` with `mode: "mixed"` | `{mode: "mixed", product (6x9 shape), sendDate, artworkKey (6x9 PNG, with postcards), packArtworkKey (5x7 PNG, with packs), backMessage?, mailTo: [guestId] (the guests set to "Mail it"; [] = none), packCards (0 or packs of 10), shipTo?}` → `{checkoutUrl, orderId, quote}`. Postcards + packs = the postcards order plus its pack part (`parent_order_id`, migration 0029) in ONE Checkout (amount = both); one of the two = a plain single-mode order. 400 `nothing_to_print`, `not_mailable` (`ids`: someone in `mailTo` has no mailable address), `artwork_required` (+ `mode`), plus the single-mode errors; 409 `print_cutoff` (+ `mode` of the part that can't make it), `print_order_in_progress`; 404/503 per part's provider (+ `mode`). The single-mode body above still works unchanged |
| H | GET | `/events/:eventId/print/orders` and `/orders/:orderId` | orders with per-guest pieces (name, city, state, status). A mixed order is one entry: `status`/`state`/`totalCents`/`cancellable` roll up both parts, `postcards: {state, status, totalCents, trackingUrl}`, `pack: {id, quantity, packs, totalCents, state, status, sendDate, trackingUrl, cancellable, shipTo}` (`pack: null` otherwise). Pack parts are never listed on their own |
| H | POST | `/events/:eventId/print/orders/:orderId/cancel` | before submission: local (refund flagged if paid, unpaid session expired); submitted: Lob deletes each piece before its send date / Gelato cancels before production. 409 `try_again` / `not_cancellable`. Mixed order: each part by these rules (409 `try_again` while either is being sent), answer adds `parts: {postcards, pack}` |
| H | GET | `/print/season` | `{today, season: {occasion: "new_year", label, arriveBy, orderBy, estimated} \| null}`: the Greetings page banner, computed from the delivery window (`holidaySeason`), from Nov 1 until the last day that still makes Jan 1 |
| H | GET | `/greetings/:greetingId/print` | Holiday cards (owner of the greeting): `{testMode, today, season, modes, contacts: {ready, missing, undeliverable}, hostAddress, defaultBackMessage, orders}` (contacts from `/me/contacts`) |
| H | PUT / DELETE | `/events/:eventId/print/draft`, `/greetings/:greetingId/print/draft` | "Save for later" (owner): PUT `{draft}` (a plain object, max 32 KB; 400 `bad_draft` / `draft_too_large`) upserts one `print_drafts` row per host and page; DELETE → 204. Read back as `draft` (null when none) in GET `/events/:eventId/print` and `/greetings/:greetingId/print`, whose `ready` people also carry `address` (line 1/2, city, state, ZIP) |
| H | GET | `/greetings/:greetingId/print/quote?mode&sendDate&quantity?&arriveBy?` | Same as the event quote; `cutoff` checks the optional arrive-by date instead of an event (`checkArriveBy`: `arrives_too_late` / `arrive_by_before_send` block, `tight` warns). 400 `bad_arrive_by` |
| H | POST | `/greetings/:greetingId/print/artwork/presign-upload` | `{contentType: "image/png"}` → `{key, uploadUrl}` under `greetings/<id>/print/art/` |
| H | POST | `/greetings/:greetingId/print/checkout` | `{mode, product, sendDate, arriveBy?, artworkKey, backMessage?, contactIds?, quantity?, shipTo?}` → `{checkoutUrl, orderId}`. Same as the event checkout (shared code): PDFs at `greetings/<id>/print/<orderId>/`, one `print_order_items` row per chosen ready contact (`contact_id`), `print_orders.source = greeting`, `event_id` null, Checkout metadata `greeting_id` instead of `event_id`. 409 `print_order_in_progress` when one of these contacts is in a paid/submitting order of this greeting |
| H | GET | `/greetings/:greetingId/print/mixed-quote?sendDate&postcards&packCards&arriveBy?` | Same as the event mixed quote; each part's cutoff by `checkArriveBy` |
| H | POST | `/greetings/:greetingId/print/checkout` with `mode: "mixed"` | Same as the event mixed checkout plus `arriveBy?`; `mailTo` = contact ids. 409 `print_order_in_progress` when a mailed contact is in a paid/submitting order of this greeting. `contacts.missing` / `undeliverable` (and the event's `guests.*`) in GET `.../print` now carry `address` (what is stored, for the inline form) |
| H | GET | `/greetings/:greetingId/print/orders/:orderId` | One order with per-contact pieces (and `pack` for a mixed order) |
| H | POST | `/greetings/:greetingId/print/orders/:orderId/cancel` | Same rules as the event cancel |
| P | POST | `/webhooks/stripe` | (shared) `kind=print`: `pending_payment` → `paid` (amount checked, 400 on mismatch); `expired` → `cancelled` + PDFs deleted; paid after cancel → `refund_needed` |
| P | POST | `/webhooks/lob` | `Lob-Signature` HMAC over the raw body, 5 min skew. Piece status by provider id, conditional; replays no-op. 401 bad signature, 503 no `LOB_WEBHOOK_SECRET` |
| P | POST | `/webhooks/gelato/:token` | token must equal `GELATO_WEBHOOK_TOKEN` (404 otherwise; redacted in logs); status re-read with GET, never from the body; 502 if the re-read fails (Gelato retries) |

## Free host features (migration 0017; `routes/extras.ts` host, `routes/publicExtras.ts` guest)

Host routes accept the event **owner or an accepted co-host** (`lib/eventAccess.ts` `loadManagedEvent`; permissions in
`lib/features/cohosts.ts`). Since 0017 the Events, Guests, Guestbook moderation, Announcements and Storage routes above
do too, except `DELETE /events/:eventId` (owner only). Video invites and cash gifts stay owner only. Guest writes need
the guest's own invite token. All guest email goes through `sendGuestMail` (test-mode guard, daily quota).

| | Method | Path | Notes |
|---|---|---|---|
| H | PATCH | `/events/:eventId` | New fields: `remindersEnabled`, `reminderIncludeMaybe`, `registryLinks` (≤5 `{label,url}`), `playlistUrl`, `chipIn` `{venmo,cashapp,paypal}` (handles normalised; bad → 400), `approvalRequired`, `waitlistEnabled`, `potluckEnabled`, `albumEnabled`, `albumGuestUploads` |
| H | POST | `/events/:eventId/guests/:guestId/approve` | Waitlisted → attending, one email (quota-aware: `quotaExhausted`, `emailed`, `testNotSent`). 409 `not_waitlisted` |
| H | POST | `/events/:eventId/guests/:guestId/decline` | Waitlisted → declined; no email; the guest can't re-request (`request_declined`) |
| H | PUT | `/events/:eventId/questions` | `{ questions: [{id,type:text\|choice\|yesno,label,options?,required}] }` ≤10; answers appear in the guest list and as CSV columns |
| H | GET | `/events/:eventId/cohosts` | `myRole`; owner also sees pending accept links |
| H | POST | `/events/:eventId/cohosts` | Owner only. `{name,email}`; ≤5; emails the invite (link also returned) |
| H | DELETE | `/events/:eventId/cohosts/:cohostId` | Owner removes anyone; a co-host can remove themselves |
| H | GET | `/cohost-invites/:token` | Signed-in preview of an invite (`problem`: `email_mismatch` / `owner_cannot_cohost` / `already_accepted`) |
| H | POST | `/cohost-invites/:token/accept` | Only an account whose email is the invited one |
| H | GET / POST | `/events/:eventId/potluck`, `/events/:eventId/potluck/items` | Items `{name,note?,quantity 1..100}` ≤50, with claims (guest names) |
| H | PATCH / DELETE | `/events/:eventId/potluck/items/:itemId` | |
| H | GET / PUT / DELETE | `/events/:eventId/poll` | PUT `{options:[{startsAt,endsAt?}]}` 2..5 future, distinct; opens the poll. DELETE removes it |
| H | POST | `/events/:eventId/poll/pick` | `{optionId, notify}` sets the event date, closes the poll once, ONE email to guests already invited / replied / voted (never decliners) |
| H | GET | `/events/:eventId/album` | Photos (presigned), flags, cap |
| H | POST | `/events/:eventId/album/presign` | `{contentType,size}`; Content-Length signed into the PUT; 200 photos, 10 MB, jpeg/png/webp |
| H | POST | `/events/:eventId/album/photos` | `{key}`; HEAD-checks size/type before the row is written |
| H | DELETE | `/events/:eventId/album/photos/:photoId` | Deletes the R2 object too |
| H | GET | `/events/:eventId/album.zip` | "Download all": STORE zip streamed one photo at a time |
| P | POST | `/public/events/:slug/potluck/:itemId/claim` | `{token, quantity}` (0 releases); row-locked, 409 `not_enough_left` |
| P | POST | `/public/events/:slug/poll/vote` | `{token, votes:[{optionId, answer:yes\|maybe\|no}]}` |
| P | GET | `/public/events/:slug/album` | Published + album on; `?t=` marks the caller's own photos; first names only |
| P | POST | `/public/events/:slug/album/presign` | Token required, guest uploads on, same caps |
| P | POST | `/public/events/:slug/album/photos` | `{token,key}` |
| P | DELETE | `/public/events/:slug/album/photos/:photoId` | `?t=`; own photos only |

`GET /public/events/:slug` gains `calendar.outlookUrl` and `extras` (`publicExtras()`): co-host first names, registry,
playlist, chip-in deep links, questions, waitlist/approval mode, potluck, open poll, album summary, and the caller's own
answers / waitlist state. `POST /public/events/:slug/rsvp` accepts `answers` and may answer `status: "waitlisted"` with
`waitlistReason` (`capacity` | `approval`); errors `request_declined`, `answer_required`, `invalid_answer`.

Day-before reminder: `jobs/reminders.ts`, hourly, events starting 2–30 h ahead with reminders on, guests going (and maybe
if ticked) with an email and `reminder_sent_at` null; marked from the send result; stops at `quota_exceeded`.

## Public invitation

| | Method | Path | Notes |
|---|---|---|---|
| P | GET | `/public/events/:slug` | `?t=<inviteToken>` personalises. Published events only; records a view (deduped hourly) |
| P | POST | `/public/events/:slug/rsvp` | Token → updates that guest. No token → creates one, but only if the event allows public RSVP, and never over an existing invitee's email (409 `guest_list_full` at the free guest cap, paid upgrades only). When the event's `askMailingAddress` is on (`rsvp.askMailingAddress` on GET), takes optional address fields: blank keeps what is stored, partial = 400. The stored address is never returned |
| P | GET | `/public/events/:slug/calendar.ics` | RFC 5545, CRLF + folded (Outlook rejects LF) |
| P | GET | `/public/events/:slug/guestbook` | Visible posts only, with presigned photo URLs |
| P | POST | `/public/events/:slug/guestbook` | Image key must be under this event's guestbook prefix |

## Ops

| | Method | Path | Notes |
|---|---|---|---|
| P | GET | `/health` | |
| — | GET | `/metrics` | Bearer `METRICS_TOKEN`; 503 when unconfigured so a missing ops secret can't fail a deploy |

## Business cards (admin only, whatever `PRINT_US` says; 404 for everyone else)

`routes/businessCards.ts`, rules in `lib/print/businessCard.ts`, see PRINTING.md "Business cards". Real admins and an admin's test host (test mode: 50 cents, Gelato draft). `/auth/me` returns `features.businessCards`. Orders are `print_orders` rows with `source = business_card`; payment, job, Gelato webhooks and emails are the "Printed cards" ones.

| | Method | Path | Notes |
|---|---|---|---|
| A | GET | `/print/business-cards` | `{available, reason (not_configured \| payments_off), testMode, today, defaults, templates, quantities, limits, markupBps, hostAddress, orders}` |
| A | POST | `/print/business-cards/logo/presign-upload` | `{contentType: image/png \| image/jpeg}` → `{key, uploadUrl}` under `business-cards/<userId>/logo/` |
| A | POST | `/print/business-cards/upload/presign-upload` | "Upload my own": `{contentType: image/png \| image/jpeg \| application/pdf, size}` (≤ 10 MB, signed into the PUT) → `{key, uploadUrl}` under `business-cards/<userId>/upload/`. 400 `upload_too_large` |
| A | POST | `/print/business-cards/upload/inspect` | `{key, side: front \| back}` → `{kind, pages, sides: [{widthPx/heightPx or widthPt/heightPt, warnings: [vertical \| aspect \| low_resolution \| no_bleed]}]}`. Type from the bytes; PNG, JPEG or PDF on either side. 400 `upload_invalid`, `upload_wrong_type`, `upload_too_large`, `pdf_pages` (front not 1-2 pages, back PDF not 1 page) |
| A | POST | `/print/business-cards/quote` | `{quantity (50/100/250/500/1000), shipTo, shipmentMethodUid?}` → Gelato live quote + markup: `{totalCents, retailCents, unitCents, providerCostCents, productCostCents, shippingCostCents, markupBps, shipmentMethodUid, shippingOptions[{shipmentMethodUid, name, priceCents, minDays, maxDays, type, retailCents}], delivery}`. 502 `quote_failed`, 503 `print_unavailable` |
| A | POST | `/print/business-cards/checkout` | `{design?: template \| upload, card?: {name, title?, company, email?, phone?, website?, addressLine?, template}, logoKey?, upload?: {frontKey, backKey?}, quantity, shipTo, shipmentMethodUid?}` (upload: 400 `upload_required`, `back_with_pdf`, `pdf_pages`, `upload_*`) → re-quotes, builds the 2-page PDF, `pending_payment` order + Stripe Checkout → `{checkoutUrl, orderId, quote}`. 400 `name_required`, `company_required`, `bad_email`, `bad_phone`, `bad_website`, `too_long`, `logo_invalid`, `logo_too_large`, address errors |
| A | GET | `/print/business-cards/orders/:orderId` | The caller's own order |
| A | POST | `/print/business-cards/orders/:orderId/cancel` | Same rules as print orders (before production at Gelato; refund flagged) |

## India free-only market (migration 0032, `lib/market`)

`users.market` (ISO-2, default US). For an event OWNER whose market is IN (`freeOnlyMarket`), every paid check answers "off": video invites show and accept only a free tier (a paid tier is `false` in `tiers` and checkout answers 404; no free tier = the whole feature 404s), cash gifts / paid upgrades / printed + holiday cards / contacts / business cards 404, no guest cap (no 402 `guest_cap`, no 409 `guest_list_full`), and the public invitation gets `gifts: null`, `extras.moneyLinks: false` with `extras.chipIn: []`, and `rsvp.askMailingAddress: false` (the RSVP route ignores address fields).

## Referrals and nudges (migration 0034, `lib/referrals`)

| | Method | Path | Notes |
|---|---|---|---|
| H | GET | `/me/nudge` | `{show}`: true when the account is 14+ days old, has no event created in 30 days and hasn't dismissed the nudge in 30 days. A show stamps `users.nudged_at` (once per 30 days) |
| H | POST | `/me/nudge/dismiss` | 204. Hides the banner for 30 days |

- `POST /auth/register` stores `ref_code` + `ref_tagged_at` once (never later), `device_hash` and `signup_net_hash` (salted hash of the IPv4 /24 or IPv6 /48), then flags `same_device` / `ip_burst`.
- `POST /events` sets `activated_at` (`activated_via = event`) once and `nudge_converted_at` when it follows a nudge within 14 days.
- `POST /public/events/:slug/rsvp` accepts an optional `deviceId`; the answer's device hash and signed-in account go to `guest_responders` (never returned by any route), and a signed-in guest (or an account with the reply's email) is activated (`activated_via = rsvp`), never for their own event.
- Every authenticated request writes `last_seen_at` at most once a UTC day (and `ref_returned_at` on day 23-37 for a referred user).
- `jobs/referralFlags.ts` (every 6 h) flags `no_real_guests`.
- `GET /metrics` adds `referrals: [{code, signups, activated, qualified, flagged}]` and `nudges: {due, nudged, converted}` (real customers only, aggregate).
