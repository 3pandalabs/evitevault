# Plan: printed cards and invites (Gelato + Lob, Printo later)

Status: PLAN ONLY (2026-12-07). US only. Nothing built. Waiting for Anil's approval and the
decisions at the end. Owner: RsvpVault session.

## What the repo has today (facts that shape the plan)

- **No postal addresses anywhere.** `guests` has name/email/phone only; `users` (hosts)
  has no address or country; the event venue is free text (`locationAddress`).
- **No print-ready render.** Cards render only in the browser (Canvas 2D,
  `web/src/lib/card/render.ts`) at social sizes: 4:5 (1080x1350), 1:1, 9:16. No 5x7,
  no bleed, no DPI handling, and no PDF library anywhere in the repo.
- **Payments** are raw-fetch Stripe Checkout with `metadata.kind`, one webhook
  (`POST /webhooks/stripe`) that tries routers in turn (gift, upgrade, video invite),
  conditional-UPDATE idempotency, a 50-cent test mode for admins, and
  `featureMode()` flags (`on|admins|off`). USD only and US only.
- **Jobs** are `setInterval` workers in the API container (`api/src/jobs/`);
  `videoInvites.ts` (claim `paid` → `generating`, retry, `refund_needed`) is the
  template for a print-submit worker.
- Next migration is `0025`.

## What the providers actually offer (checked 2026-12-07)

| | Lob (US, mail to each guest) | Gelato (US + India, bulk to host) |
|---|---|---|
| Product | **Postcards only** (4x6, 6x9, 6x11). No folded card or envelope product | Real cards: flat and folded, envelopes, 350gsm |
| Cost | 4x6 First Class: $0.909 (Developer), $0.649 (Startup $260/mo). 6x9: $1.03 / $0.71 | Needs a quote call (not published); one address per order |
| Files | PDF/PNG/JPG by URL, 0.125" bleed, 300 DPI, ink-free address zone | File URL per item; ~3mm bleed, 300 DPI (to confirm) |
| Test mode | `test_` keys; tracking webhooks fire only in live (use the Debugger) | `orderType: "draft"` (not produced); no separate sandbox found |
| Webhooks | Signed (HMAC-SHA256, `Lob-Signature` + timestamp) | **No signature found**: secret token in the URL, then re-check with GET |
| Scheduling | `send_date` up to 180 days ahead; cancel until it passes | None: our own job holds the order until the send date |
| Speed | First Class 4–6 business days | From the quote (min/max days); express ~3 days claimed |

**Printo** has no public API, only corporate purchase-order accounts. Stub only.

Consequence: "mail to each guest" in the US is a **postcard** (the invitation on the
front, address + message on the back). Mailing a real card in an envelope to each guest
would mean one Gelato order per guest at full card prices, which is not viable at $2.49.

## Plan

### 1. Guest addresses (needed before anything else)
- New nullable columns on `guests`: `address_line1`, `address_line2`, `city`, `region`,
  `postal_code`, `country` (ISO-2), `address_verified_at`, `address_deliverable`.
- Hosts get them in three ways: type them in on the guest row; CSV import gets address
  columns; and an optional **"Ask guests for a mailing address"** switch on the RSVP
  form (off by default, labelled why).
- Host shipping address: a small `host_addresses` table (one per user, editable at
  checkout).
- Privacy: addresses are shown only to the event's hosts. They are sent only to the
  provider fulfilling that order, and they are never in exports to co-hosts unless
  the co-host has edit rights. Privacy policy gets a "printed mail" paragraph.
- US addresses are checked with Lob's verify API at checkout ($0.05 each on
  Developer; free when sent inline with a mail piece, so we verify only on save).

### 2. Print-ready artwork
- Add print sizes to `CARD_SIZES`: `print-5x7` (1575x2175 px = 5.25x7.25" at 300 DPI
  with 0.125" bleed) and `print-6x9-postcard` (front 1875x2775 px, landscape or
  portrait). `drawCard` is already size-driven; text and frames get a safe-area inset.
- The browser renders the print PNG (animated cards use their still frame), uploads to
  R2 (`print/<orderId>/front.png`).
- The API wraps it into a PDF with **pdf-lib** (pure JS, no native deps) at exact trim +
  bleed, and builds the postcard back (address zone left blank, host message, small
  RsvpVault mark) the same way.
- Preview screen shows the trim line and the safe area, so hosts see what gets cut.

### 3. Provider layer (`api/src/lib/print/`)
```
providers/types.ts   PrintProvider { getQuote, createOrder, getOrderStatus,
                                     cancelOrder, parseWebhook }
providers/lob.ts     postcards; Idempotency-Key = print order id + guest id
providers/gelato.ts  bulk cards to host; draft orders in test mode
providers/printo.ts  stub, throws "not configured", behind PRINT_PROVIDER_PRINTO
select.ts            (country, deliveryMode) → provider (pure, tested)
policy.ts            pricing, markup, cutoffs, status transitions (pure, tested)
```
- Flags: `PRINT_US`, `PRINT_IN` (`on|admins|off`, default off), and
  `PRINT_PROVIDER_LOB|GELATO|PRINTO` (`on|off`).
- Keys: `LOB_API_KEY_TEST`, `LOB_API_KEY_LIVE`, `LOB_WEBHOOK_SECRET`, `GELATO_API_KEY`,
  `GELATO_WEBHOOK_TOKEN`. Test keys are used when the order is in test mode (the same
  rule as the 50-cent payments).

### 4. Pricing, delivery estimates and cutoffs
- Table `print_prices` (product, country, delivery_mode, retail_cents, markup_bps,
  active). Seeded: mail-to-guest US postcard **$2.49**; ship-to-host 5x7 flat card +
  envelope priced from a Gelato quote plus markup (proposed $1.99/card, minimum 10).
- Checkout shows one total: cards + shipping + tax, plus the delivery window from the
  provider quote (Lob: send date + 4–6 business days; Gelato: quote min/max days).
- Cutoffs (env-configurable): `PRINT_CUTOFF_MAIL_DAYS=7`, `PRINT_CUTOFF_SHIP_DAYS=5`.
  When the estimated latest arrival is after the event, the order is blocked, with a
  "Send the digital invite now" button.

### 5. Orders, payment, submission
- Tables `print_orders` (host, event, provider, mode, product, qty, retail/cost/tax
  cents, currency, status, send_date, stripe ids, test_mode, artwork keys,
  provider_order_id, refund_needed) and `print_order_items` (one per guest for Lob:
  guest_id, provider_piece_id, status, tracking).
- Statuses: `pending_payment → paid → submitting → submitted → printed → shipped →
  delivered`, plus `failed`, `cancelled`, `returned`, `refund_needed`.
- Stripe Checkout with `kind=print` and a new `routePrintEvent` router in the
  existing webhook. **Nothing goes to a provider until the signed Stripe webhook marks
  it paid.**
- Job `api/src/jobs/printOrders.ts` (copies the videoInvites job): claims `paid` rows
  whose send date has arrived (Lob: submit at once with `send_date`), submits with an
  idempotency key, retries transient errors with backoff, max 5 attempts, then
  `failed` + `refund_needed` and an admin alert.
- Cancel: allowed while the provider says it is cancellable (Lob before `send_date`;
  Gelato before production). Cancel → Stripe refund (admin clicks it, as with video
  invites today).

### 6. Tracking and email
- `POST /webhooks/lob` (signature checked, 5-minute clock skew) and
  `POST /webhooks/gelato/:token` (token checked, then status re-read with GET).
  Each event updates by provider id with a conditional UPDATE, so replays are no-ops.
- Host page: order status with per-guest status for mailed cards (mailed, in transit,
  delivered, returned + "fix address").
- Emails: order confirmed, sent to print, shipped (tracking link), delivered, problem
  (returned or failed + refund).

### 7. Admin and revenue
- `/dashboard/admin` gets a Print section: orders, cards, retail, provider cost,
  margin per order, attach rate (events with a paid print order ÷ events created),
  cards per order, and monthly totals by country and provider. Test orders are
  excluded. `/metrics` gets `print_revenue_cents`, `print_margin_cents`.
- A "Planning vs actual" box shows the planning model (attach 5%, 60 cards, $2.49,
  $0.91) next to the real numbers.
- Costs view gets Lob and Gelato; admin timeline gets a row when it ships.

### 8. India: OUT for now (Anil, 2026-12-07)
Not built. The provider interface keeps a country field so India can be added later
(Gelato India production, Printo, an INR gateway). No `PRINT_IN` flag, no Printo stub yet.

## PRs (small, each behind the flags)
1. Addresses: migration, guest/host address UI, CSV columns, RSVP switch, privacy text.
2. Print artwork: print sizes, safe area, PNG export, pdf-lib PDF + postcard back.
3. Provider layer: interface, Lob adapter, selection, pricing, cutoffs (mocked-HTTP tests).
4. Orders: Stripe `kind=print`, worker, webhooks, host order page, emails.
5. Gelato adapter + ship-to-host flow.
6. Admin print dashboard + metrics.
7. `PRINTING.md` (setup, env vars, switching providers, how to add India/Printo later).

Then: Lob test key end-to-end (test pieces appear in the Lob dashboard), Gelato draft
order end-to-end, then `PRINT_US=admins` and one real 50-cent order to Anil's own address.

## Decisions needed from Anil

1. ~~India~~: DECIDED, leave India for now (2026-12-07).
2. ~~India gateway~~: not needed yet.
3. **Postcard, not card, for mail-to-guest.** OK to sell US mail-to-guest as a 6x9
   postcard at $2.49? (6x9 costs $1.03 on Developer, so the margin is $1.46; 4x6 is
   $0.909 but small for an invitation.)
4. **Lob plan.** Start on Developer ($0, cap 500 or 6,000 pieces a month; Lob's own
   pages conflict) and move to Startup ($260/mo) at roughly 1,000 cards a month?
5. **Sales tax.** Printed cards are taxable goods in most US states. Use Stripe Tax
   (0.5% per transaction; needs state registrations as we cross thresholds), or price
   tax-inclusive and absorb it for now?
6. **Ship-to-host price.** Proposed $1.99 per 5x7 card with envelope, minimum 10,
   pending a real Gelato quote. Need a Gelato account (Anil signs up; I never type
   passwords) and an API key.
7. **Lob account + keys.** Anil creates the Lob account; I add the keys on Coolify.
8. Should the Event upgrade ($9.99) include anything printed (e.g. 10% off)? Default: no.

## Decisions (Anil, 2026-12-07): defaults accepted
- US only; India out for now.
- US mail-to-guest = 6x9 postcard via Lob at $2.49.
- Lob Developer (free) plan first; Startup ($260/mo) at ~1,000 cards/month.
- Sales tax: price tax-inclusive and absorb it for now (no Stripe Tax yet).
- Ship-to-host: $1.99 per 5x7 card with envelope, minimum 10, until a real Gelato quote.
- Anil creates the Lob and Gelato accounts; build against mocked HTTP until keys arrive.
- No print discount in the Event upgrade.

## Not verified
- Gelato docs site returned 403. Its facts come from the OpenAPI copy and help articles.
  Product UIDs for 5x7 flat + envelope, bleed, price and India delivery times all
  need a logged-in quote.
- Gelato webhook signing (none found).
- Lob's free-tier monthly cap (500 vs 6,000) and default cancel window (5 min vs 4 h).
- Lob `returned_to_sender` event name.

## Guard rails
- Never paywall RSVPs or the digital invite. Print is an add-on.
- Android app takes no payments: print checkout is website-only.
- Unrelated to the greeting gift-card blocker (no money or gift cards in the mail).
