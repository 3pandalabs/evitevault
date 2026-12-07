# Plan: paid upgrades (Pro video, Festival pack, Event upgrade)

Status: PLAN ONLY (2026-12-06). Nothing here is built or switched on yet.
Owner: RsvpVault session. Decision maker: Anil.

## Why

WhatsApp Events (Nov 2026) made plain invite + RSVP free everywhere. RsvpVault keeps
the free core (invitations, RSVPs, Quick share, WhatsApp share) as the way people
find us, and charges for things WhatsApp does not do: designed cards, video, gifts.

Revenue order: (1) cash gifts 1.5% (built; live $5 test then `CASH_GIFTS=on`),
(2) **this plan**, (3) affiliate registry links, (4) greeting gift cards (BLOCKED on
Stripe + Tremendous written approval; see the greeting-gift-cards plan).

## What we sell

| Product | Price | What the buyer gets | Our cost | Status today |
|---|---|---|---|---|
| **Pro video invite** | $5 per video | The host's own photo speaks their invitation (Google Omni, fal fallback) | ~$0.60-1.00 (Omni ~$0.07/s, max 15 s) | Built (PR #71/#76). Off: `VIDEO_INVITES=admins`; needs `GOOGLE_SA_KEY_B64` (or `FAL_KEY`) on the API |
| **Festival pack** | $4.99 per season (60 days) | Unlimited panda video greetings (free = 10/day), the dedicated festival clips, Hindi + English voice, no RsvpVault end card | ~$0 (ffmpeg on our box, edge TTS) | Clips live: Holi, Ganesh, Navratri, Raksha Bandhan, Eid; December set in progress |
| **Event upgrade** | $9.99 per event, or $29/year all events | See list below | ~$0 except SMS | Not built |

**Event upgrade includes:**
- Premium and animated card designs (the animated backdrops and designer templates marked premium).
- No "Made with RsvpVault" footer on the invitation and emails.
- Custom link: `/e/maya-arjun` (slug alias; the random slug still works).
- More than 25 guests (free = 25 guests per event).
- SMS invitations and reminders (Twilio; capped per event to protect cost).
- Full-resolution album download (free = web-size).

Free stays: create and send invitations, RSVPs, Quick share cards and videos (10/day),
WhatsApp share, Venmo/Cash App/PayPal links, co-hosts, potluck, date poll, album.

## How it works (build)

One shared payment path, the same as video invites today:
Stripe Checkout (`metadata.app=rsvpvault`, `kind=…`), and only the signed webhook
marks something paid. Test mode = 50-cent prices for admins testing as host.

1. **Pro video**: no new code. Set `GOOGLE_SA_KEY_B64` on the API (Anil OK for the
   Google spend), one real $5 test plus a refund, then `VIDEO_INVITES=on`.
2. **Entitlements table** (`entitlements`: host_id, kind `festival_pack` |
   `event_upgrade` | `yearly`, event_id nullable, starts_at, ends_at, stripe ids,
   test_mode). One pure helper `hasEntitlement(host, kind, eventId?)` (tested),
   checked by the API, never by the web.
3. **Festival pack**: `/make-video` daily cap reads the entitlement (10 to unlimited,
   with a fair-use ceiling such as 100/day). Checkout from Quick share and Videos
   when the cap is hit ("Get the Festival pack, $4.99").
4. **Event upgrade**: gates in the existing routes (premium template ids, guest cap,
   slug alias, SMS, album original download). The web shows a lock and an "Upgrade
   this event, $9.99" button; the API is the real check.
5. **Admin**: revenue per product on `/dashboard/admin` and `/metrics` counts
   (`upgradeRevenueCents`, `festivalPacksActive`); a timeline row in
   3pandalabs/admin; the Costs view gets Twilio SMS.
6. **Terms/privacy**: paid products, refunds (unused upgrade: 7 days), SMS consent.

Rough size: Pro video = config only; entitlements + Festival pack = 1 PR (~1 day);
Event upgrade = 1-2 PRs (~2 days, SMS is the biggest part and can ship last).

## Targets and guard rails

- Watch conversion on the first 100 real hosts before adding more paid items.
- Never paywall RSVP itself, the guest experience, or WhatsApp sharing.
- Android app takes NO payments (org rule): upgrade buttons show only on the website;
  the TWA hides them (or links out to the site).
- Prices are env-configurable like `VIDEO_INVITE_PRICE_*`, so they can change without a deploy.

## Decisions (Anil, 2026-12-06)

1. Prices APPROVED: Pro video $5, Festival pack $4.99/season, Event upgrade $9.99/event or $29/year.
2. Pro video uses the AdVault Google credit (Omni on Vertex, expires 2027-01-26).
3. SMS is IN the Event upgrade from the start (Twilio, capped per event).
4. **Free guest list = 25 guests per event** (not 100). Existing events already over 25
   keep their guests (grandfathered); the cap applies to adding new guests.
