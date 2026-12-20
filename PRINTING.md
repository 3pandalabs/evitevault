# Printed cards

Hosts can order their invitation on paper. Two ways:

- **Mail to each guest:** a 6x9 postcard to every guest with a US mailing
  address. Card design on the front; address, host message and a small RsvpVault
  mark on the back. Provider: **Lob**. Price $2.49 a postcard.
- **Ship to me:** a box of 5x7 flat cards with envelopes, sent to the host,
  printed on both sides (invitation on the front, host message and a small
  RsvpVault mark on the back). Sold in **packs of 10** (10, 20, 30...).
  Provider: **Gelato**. Price $1.99 a card ($19.90 a pack).

Both in **one order**, chosen per person (see "One order, a choice per
person" below): "5 I hand out myself, the rest mailed, 4 not mailed".

Prices include tax (we absorb sales tax for now). Print is an add-on: RSVPs and
the digital invite are never behind a payment.

**US only.** India is out for now (see "Adding India later").

**Website only.** The Android app takes no payments (org rule). Inside the app
the print panel is not shown at all (`web/src/lib/appPayments.ts`).

Plan and decisions: `infra/plans/printed-cards.md`. Routes: `api/ROUTES.md`
"Printed cards".

## How it works

1. The host opens **Order printed cards** on the event's Invitation tab
   (`web/src/app/dashboard/events/[eventId]/print-order.tsx`).
2. The browser draws the card at print size (300 DPI, 0.125" bleed) and uploads
   a PNG to R2.
3. Checkout: the API turns the PNG into PDFs (Lob: front + postcard back, two
   files; Gelato: ONE 2-page PDF, page 1 front, page 2 card back),
   saves a copy of each guest's address, creates a `pending_payment` order and a
   Stripe Checkout session with `metadata.kind=print`.
4. Stripe's signed webhook marks the order `paid`. **Nothing goes to a printer
   before that.**
5. The order job sends it to the provider: Lob at once (Lob holds each postcard
   until the send date), Gelato on the send date (Gelato has no scheduling).
6. Provider webhooks move the order on: printed, mailed or shipped, delivered,
   returned. The host gets an email at each main step.
7. If sending fails 5 times, the order becomes `failed` + `refund_needed` and
   an alert email goes to `PRINT_ALERT_EMAIL`.

Statuses: `pending_payment → paid → submitting → submitted → printed → shipped →
delivered`, plus `failed`, `cancelled`, `returned`, `refund_needed`.

## Code map

| Where | What |
|---|---|
| `api/src/lib/print/providers/types.ts` | `PrintProvider` interface (`getQuote`, `createOrder`, `getOrderStatus`, `cancelOrder`, `parseWebhook`), shared types and `PrintProviderError` (transient or permanent) |
| `api/src/lib/print/providers/lob.ts` | Lob: one 6x9 First Class postcard per guest, US address check, signed webhooks |
| `api/src/lib/print/providers/gelato.ts` | Gelato: one order of 5x7 card packs to the host (cards / 10 = packs), draft orders in test mode, token webhooks |
| `api/src/lib/print/providers/http.ts` | Shared JSON fetch with error classing |
| `api/src/lib/print/select.ts` | Country + delivery mode → provider, behind the feature flags |
| `api/src/lib/print/policy.ts` | Prices, minimums, cutoffs, delivery windows, status moves |
| `api/src/lib/print/orderPolicy.ts` | Stripe routing (`routePrintEvent`), per-guest roll-up, retries, cancel rules, send dates |
| `api/src/lib/print/pdf.ts` | PNG → print PDF with trim and bleed boxes (pdf-lib); landscape postcard front (`buildPostcardFrontPdf`); postcard back; 5x7 card back (`buildCardBackPdf5x7`); 2-page front + back file (`buildTwoSidedPdf`) |
| `api/src/lib/print/address.ts` | US address validation |
| `api/src/lib/print/access.ts` | Who sees printing (`PRINT_US` + admin role from the database); provider instances |
| `api/src/lib/print/store.ts` | Database writes, host emails, admin alert |
| `api/src/routes/print.ts` | Host routes, `POST /webhooks/lob`, `POST /webhooks/gelato/:token` |
| `api/src/routes/videoInvites.ts` | The shared `POST /webhooks/stripe`; `kind=print` goes to `routePrintEvent` |
| `api/src/jobs/printOrders.ts` | The order job (interval in the API container; not started while `PRINT_US=off`) |
| `web/src/lib/appPayments.ts` | Android app detection: paid things hidden in the app |

Tables: `print_orders`, `print_order_items` (one row per guest for Lob),
migration 0026; `print_orders.parent_order_id` (a mixed order's hand-out pack part), migration 0029; `contacts` and the holiday-card columns, migration 0027. Addresses on `guests` and `host_addresses`, migration 0025.

## One order, a choice per person (mixed orders, migration 0029)

For events AND holiday cards, the print page lists every person (guests, or
contacts) with **Mail it** or **Don't mail**, plus an optional **Also send
me cards to hand out myself** (Gelato packs of 10 to the host). One price
summary (postcards x price, packs x pack price, total), one Stripe Checkout
(`kind=print`).

- **Defaults:** Mail it for everyone with a complete address the post office
  check did not call undeliverable; everyone else is Don't mail. Don't mail
  just means no postcard: this page never sends anything digital, so the host
  can still send them the digital invitation / greeting, or leave them out
  completely (the page says so; renamed from "Digital only" 2026-12-12).
- **Save for later** (2026-12-12): the host's choices (who is mailed, packs,
  dates, back message, ship-to) are kept on the server, one `print_drafts`
  row per host and page (migration 0030, `api/src/lib/print/drafts.ts`,
  PUT/DELETE `.../print/draft`, read back as `draft` in the print info), so
  they work on any device, until the host presses "Start over" or goes to
  checkout. The API stores an opaque object (max 32 KB); only
  `web/src/lib/printDraft.ts` reads it. People added since are Mail it by
  default; past dates move to today. Deleted with the event, greeting or account.
- **Addresses on the list:** each mailable person shows the full address the
  postcard goes to under their name, with "Edit address" (the same inline
  form; saving sets them to Mail it).
- **Add a guest / contact inline** with "Save and add another": holiday cards
  add to My contacts; events add a guest (POST `/events/:id/guests` with
  `sendInvites: false`, so nobody is emailed from the print page; the page
  says the digital invitation is sent from the Guests tab). New mailable
  people start as Mail it.
- **Inline addresses:** a missing or undeliverable address is added on the
  print page, one person at a time: events through the host guest PATCH
  (`/events/:id/guests/:guestId`), greetings by updating the contact (PATCH
  `/me/contacts/:id`, name + email sent back unchanged) or adding a new one
  (POST `/me/contacts`). Rules: `lib/print/address.ts` /
  `web/src/lib/mailingAddress.ts` (`inlineAddressProblem`: blank is not
  enough here). Once complete the person is set to Mail it.
- **Data model:** a mixed order is TWO `print_orders` rows: the postcards
  order (Lob, `mail_to_guests`, one item per mailed person, holds the Stripe
  session; its id is what the host sees) and its **part** (Gelato,
  `ship_to_host`, quantity = cards, `ship_to` = the host) with
  `parent_order_id` = the order (migration 0029: FK cascade, at most one part
  per order, a part never has its own session). Each row keeps its own
  `charge_cents` share (test mode: the whole 50 cents on the order, 0 on the
  part), retail, cost, status, attempts, idempotency key and provider ids.
  Postcards only or packs only = a plain single-mode order, as before.
- **Payment:** the webhook checks the session amount against order + part
  (`groupChargeCents`) and moves BOTH to `paid` in one conditional UPDATE;
  `expired` cancels both and deletes both sets of PDFs; paid after cancel
  flags both for a refund.
- **Job:** unchanged. Each row is claimed and sent on its own: Lob pieces at
  once (`orderId:guestId` keys), the Gelato part on the send date
  (`rsvpvault-<partId>`), same retries and webhooks. A part that fails for
  good is `failed` + `refund_needed`; the alert's "Part" row says which part
  (`mixedPartLabel`) and "Charged for this part" is its share to refund.
- **Status:** each part keeps its own; the host sees one roll-up
  (`rollupPartsStatus`: unpaid while any part is, else the slowest live part,
  a dropped part only decides when nothing is live), the per-person postcard
  statuses and the pack's own status + tracking (`orderView().pack`).
- **Cancel:** each part by the existing rules (`mixedCancelPlan`: 409
  `try_again` while a part is being sent; the parts that can still be
  cancelled are; the answer lists `parts.postcards` / `parts.pack`).
- **Cutoffs:** each part by its own mode's rules (Lob cutoff and closed days
  unchanged); the worst one (`worstCutoff`) blocks or warns, naming the part.
- **Emails:** "confirmed" (once, from the order) covers both parts and the one
  total; "at the printer" / "shipped" / "problem" come per part, the pack's
  say "to hand out". Links always go to the order.
- **Admin report / metrics:** money and cards add up per row; order counts
  use `coalesce(parent_order_id, id)`, so a mixed order counts once. The
  recent list shows the part as "hand-out pack (mixed)" (`partOf`).
- Code: rules `orderPolicy.ts` (`priceMixedOrder`, `mixedOrderProblem`,
  `rollupPartsStatus`, `mixedHostState`, `mixedCancelPlan`, `worstCutoff`,
  `groupChargeCents`, `mixedPartLabel`) and `select.ts` (`selectProviders`:
  every part needs its provider), tested in `mixedOrder.test.ts`; routes
  `mixedQuote` / `mixedCheckout` in `routes/print.ts`; web
  `components/print/MixedOrder.tsx` (`PeopleChooser`, `HandOutPacks`,
  `PriceSummary`, `PackLine`), helpers in `web/src/lib/printOrder.ts`.

## Holiday cards (greetings mailed to an address book)

The same two modes, for a greeting instead of an event: the host keeps an
address book (**My contacts**, `/dashboard/contacts`, `contacts` table,
migration 0027) and mails a greeting card to it. Same flags, prices,
providers, Stripe checkout, order job and emails; no new env vars.

- `print_orders.source` is `event` or `greeting`; a greeting order has
  `event_id` null and `greeting_id` set. Its Lob pieces are
  `print_order_items` with `contact_id` (guest orders use `guest_id`).
- Contacts: `api/src/lib/print/contacts.ts` (validation, dedupe by name + ZIP,
  copy guests from an event, order items), routes `api/src/routes/contacts.ts`.
  Host-only data, like guest addresses.
- Admin report: holiday orders count in revenue and margin and are listed on
  their own; the attach rate stays events-only.

How a host orders (`web/src/app/dashboard/greetings/[greetingId]/print/page.tsx`):

1. Greetings → **Mail as printed cards** on a saved greeting.
2. The browser draws the greeting at print size (same renderer, no QR) and
   uploads the PNG under `greetings/<id>/print/art/`.
3. Mail to each contact: pick contacts (select all / search; those missing an
   address are listed with a link to fix them). Ship to me: address + packs.
4. Send date and an optional **arrive by** date: a window that can't make it
   is blocked (`checkArriveBy`). One total, then Stripe Checkout
   (`metadata.greeting_id`). Webhook, job, provider webhooks and emails are
   the event ones ("mailed to your contacts", links to the greeting's order page).
5. The order page lists every contact's postcard status.

**Holiday calendar (estimate, not verified with Lob):** delivery windows skip
Lob's closed days (Dec 24-25, Dec 31-Jan 1) during the first 2 business days
(production) and the fixed-date USPS holidays (Jan 1, Jul 4, Nov 11, Dec 25)
throughout (`addDeliveryDays` in `policy.ts`; event orders use it too). The
Greetings page banner "Mail Happy New Year cards: order by X to arrive by Jan 1
(estimate)" takes X from that calendar (`holidaySeason`): Dec 21 for 2026-27
with Lob's 6-business-day maximum.

A greeting with an order not yet at the provider can't be deleted (its PDFs
live under its R2 prefix, which a delete sweeps).

## Business cards (admin only)

3PandaLabs' own printed business cards, through the same pipeline. Not a
product: only real admins (and an admin's test host, in test mode) see it,
**whatever `PRINT_US` says**; everyone else gets 404 and no menu entry.

- Web: Cards & greetings → **Business cards** (`features.businessCards` from
  `/auth/me`; never in the Android app) → `/dashboard/print/business-cards`:
  3 designs (Classic, Bold, Minimal) with a live front/back preview, name,
  title, company, email, phone, website, optional address line and logo
  (PNG/JPEG, uploaded to `business-cards/<userId>/logo/`), prefilled with the
  3PandaLabs defaults. Quantity 50, 100, 250, 500 or 1000; one US ship-to
  address; every Gelato shipping method with its total; Stripe Checkout.
- API: `routes/businessCards.ts`, rules in `lib/print/businessCard.ts`
  (tested), PDF `buildBusinessCardPdf` in `lib/print/pdf.ts` (tested): ONE
  2-page vector PDF, 3.75 x 2.25in (3.5 x 2in trim + 0.125in bleed, TrimBox
  set), page 1 the person (name, title, contact lines), page 2 the brand
  (logo or company name, website). Stored at
  `business-cards/<userId>/<orderId>/front.pdf`.
- **Upload my own** (instead of a template): a front (PNG/JPEG or a 1-page
  PDF) and an optional back (PNG/JPEG or a 1-page PDF), or ONE PDF of 2 pages
  (page 2 = the back; then no separate back).
  Files go straight to R2 under `business-cards/<userId>/upload/` (presigned
  PUT with the exact size signed, 10 MB cap); the API checks the type from
  the BYTES (`uploadKind`), on inspect and again at checkout.
  `buildUploadedBusinessCardPdf` scales each side to COVER the 3.75 x 2.25in
  bleed page, centred, over white; no back = a plain white page 2.
  `uploadWarnings` (tested) warns, never blocks: a vertical side, a shape
  more than 12% off 3.5:2 (with the % cropped), a raster under 250 dpi at
  print size (1125 x 675 px is 300 dpi with bleed), a PDF at bare trim size
  (enlarged ~7%). The page shows each side at bleed size with the trim line
  dashed and "keep text 1/8 in from the edges". The order snapshot is
  `{design: "upload", template: "upload", uploadFrontKey, uploadBackKey}`
  (no migration: the same jsonb column).
- Order: a normal `print_orders` row, `source = business_card` (migration
  0028 adds it to the CHECK, plus a `business_card` jsonb snapshot), mode
  `ship_to_host`, provider `gelato`, send date = today. Stripe (`kind=print`,
  `source=business_card`), the webhook, the order job, Gelato webhooks,
  tracking, host emails and cancel are the shared code. With `PRINT_US=off`
  the order job still runs, but only for business-card orders.
- Price: Gelato's **live quote** (cards + the chosen shipping; no estimate
  fallback, a failed quote blocks the order) plus
  `PRINT_BUSINESS_CARD_MARKUP_BPS` (default 2500 = +25%), rounded up to the
  cent (`retailFromCost`), tax included. Test mode = 50 cents + a Gelato draft.
- Admin report (`GET /admin/print`): listed on their own in `businessCards`
  (our own spend; admins are never in revenue).

**Gelato product** (catalog `business-cards`, checked with our key
2026-12-09):

```
cards_pf_bx_pt_130-lb-cover-coated-silk_cl_4-4_ct_matt-protection_prt_1-1_hor
```

- Format `BX` = 88.91 x 50.81 mm (3.5 x 2in), landscape, 130 lb cover silk,
  printed both sides (`4-4`), matte protection both sides. US/CA/PR only.
- `quantity` counts **single cards** (not packs). Live quote to a NY
  address: 50 = $17.02, 100 = $21.90, 250 = $37.43, 500 = $52.08 (USD,
  before shipping). Shipping from $5.73 (USPS Ground Advantage, 100 cards) /
  $6.96 (ShipX ground, 250); express from $9.59.
- Not verified: Gelato's bleed for this product (the catalog API gives only
  the trim size; we send 0.125in) and that the 2-page PDF prints page 2 on
  the back. Check with the first real order.

## Environment variables (API, on Coolify)

All optional: the API starts without any of them, and printing stays off.

| Variable | Meaning | Default |
|---|---|---|
| `PRINT_US` | Printing in the US: `on`, `admins` (real admins and an admin's test host only) or `off`. Off = every print route answers 404 and the order job does not start | `off` |
| `PRINT_PROVIDER_LOB` | `on` to allow "mail to each guest" (Lob) | `off` |
| `PRINT_PROVIDER_GELATO` | `on` to allow "ship to me" (Gelato) | `off` |
| `LOB_API_KEY_TEST` | Lob test key (`test_...`), used for test-mode orders. Without it a test order fails: it never falls back to the live key | none |
| `LOB_API_KEY_LIVE` | Lob live key (`live_...`), used for real orders | none |
| `LOB_WEBHOOK_SECRET` | Secret of the Lob webhook, checks the `Lob-Signature` header | none (webhooks refused) |
| `LOB_POSTCARD_COST_CENTS` | What Lob charges us per 6x9 postcard, for margin numbers | `103` |
| `GELATO_API_KEY` | Gelato API key (header `X-API-KEY`). Same key for test (draft) and real orders | none |
| `GELATO_WEBHOOK_TOKEN` | Secret token at the end of the Gelato webhook URL (Gelato does not sign webhooks) | none (webhooks refused) |
| `GELATO_PRODUCT_UID_5X7` | Gelato product UID: the pack of 10 two-sided 5R cards with envelopes (see "Gelato product" below). Env only, no default in code | none (Gelato orders fail) |
| `GELATO_PACK_COST_CENTS` | What Gelato charges us per pack of 10 before shipping, for margin numbers (a live quote's product price wins when it has one; shipping comes from the quote) | `584` |
| `PRINT_PRICE_MAIL_CENTS` | Price per mailed postcard, tax included (50–10000, else default) | `249` |
| `PRINT_PRICE_SHIP_CENTS` | Price per shipped card, tax included (50–10000, else default). Cards are sold in packs of 10 | `199` |
| `PRINT_CUTOFF_MAIL_DAYS` | Mailed postcards must arrive this many days before the event, else the order is blocked (0–90) | `7` |
| `PRINT_CUTOFF_SHIP_DAYS` | Same for cards shipped to the host (0–90) | `5` |
| `GELATO_PRODUCT_UID_BUSINESS_CARD` | Gelato product UID for admin business cards (see "Business cards"). Unset = business cards off. Ignores `PRINT_US` and `PRINT_PROVIDER_GELATO` | none |
| `PRINT_BUSINESS_CARD_MARKUP_BPS` | Markup on Gelato's business card quote (cards + shipping), basis points (0–50000, else default) | `2500` |
| `PRINT_ALERT_EMAIL` | Where "PRINT ORDER FAILED, REFUND NEEDED" goes | `NEW_USER_ALERT_EMAIL`, else 3pandas@3pandalabs.com |

Stripe uses the existing `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. R2
uses the existing bucket (providers get 7-day presigned links to the PDFs).

## Setup

### Lob (mail to each guest)

1. Anil creates the Lob account (Developer plan, free). Claude never types
   passwords.
2. Settings → API Keys: copy the **test** key and the **live** key. Put them in
   Coolify as `LOB_API_KEY_TEST` and `LOB_API_KEY_LIVE` on the API.
3. Webhooks → create one for postcard events, URL
   `https://api.rsvpvault.3pandalabs.com/webhooks/lob`. Copy its secret into
   `LOB_WEBHOOK_SECRET`.
4. Set `PRINT_PROVIDER_LOB=on` and redeploy the API.

Lob only sends tracking webhooks for live pieces. To test the webhook, use the
Debugger in Lob's webhook page.

### Gelato (ship to me)

1. Anil creates the Gelato account and adds a payment method there (Gelato
   charges us per order).
2. Developer → API keys: create a key, put it in `GELATO_API_KEY`.
3. Make a long random token (for example `openssl rand -hex 24`) and put it in
   `GELATO_WEBHOOK_TOKEN`. In Gelato's webhook settings add the URL
   `https://api.rsvpvault.3pandalabs.com/webhooks/gelato/<token>` for order
   status events. The token is hidden in our logs.
4. Put the product UID (below) in `GELATO_PRODUCT_UID_5X7`.
5. Set `PRINT_PROVIDER_GELATO=on` and redeploy the API.

### Gelato product

Chosen and checked against the live Gelato API with our key on 2026-12-07
(catalog `cards-us`):

```
pack_of_cards_qt_10_pcs_pf_5r_upt_350-gsm-130lb-coated-silk_cl_4-4_ct_none_prt_none_sft_none_set_none_ver_ept_standard
```

- A **pack of 10** flat 5R (5 x 7 in) portrait cards, 350 gsm coated silk,
  printed on **both sides** (`cl_4-4`), with 10 standard envelopes.
- Gelato's order `quantity` counts **packs**, not cards. Hosts pick cards in
  steps of 10 (`CARD_STEP` in `policy.ts`, checked by the API and the web
  panel); the provider sends `cards / 10` (`gelatoPacks` in `gelato.ts`).
- Price: US $5.84 a pack (quantity 1), $11.68 for 2, before shipping. We sell
  at $1.99 a card = $19.90 a pack.
- File size: Gelato's product dimensions are 133.4 x 182.4 mm including bleed;
  5R trim is 127 x 178 mm. Our 5x7 file is 5.25 x 7.25 in = 133.35 x 184.15 mm
  (trim 5 x 7 in = 127 x 177.8 mm, 0.125 in bleed). The widths match; Gelato's
  height is 1.75 mm shorter (about 2.3 mm bleed top and bottom instead of our
  3.2 mm). The trim is the same, so the web canvas is unchanged; the API crops
  each page's MediaBox to 133.4 x 182.4 mm (capped at our 133.35 mm width),
  centred, keeping the 5 x 7 in TrimBox (`GELATO_5X7_FILE_MM` in `pdf.ts`).
- File: one **2-page PDF** (page 1 front, page 2 back) sent as
  `files: [{type: "default", url}]`, per Gelato's docs for multi-page PDFs on
  2-sided products.

## Test mode

An admin using "test as host" is in test mode (the same rule as all other
payments here):

- Stripe charges **50 cents**, whatever the order size.
- Lob orders use `LOB_API_KEY_TEST`: postcards show up in Lob's dashboard but
  are never printed or mailed.
- Gelato orders are sent as **draft** orders: Gelato stores them and never
  makes them.
- Test orders are left out of revenue numbers.

## Rollout

1. Keys and webhooks in place (above), `PRINT_PROVIDER_LOB=on`.
2. `PRINT_US=admins`. Run a test-mode order end to end: the postcards appear in
   Lob's test dashboard; a Gelato draft order appears in Gelato.
3. One **real** order (not test mode) to our own address. Check the print, the
   back side, the delivery time and the emails.
4. `PRINT_US=on`.

To turn printing off fast: `PRINT_US=off` (or one provider's flag `off`) and
redeploy. Paid orders already in the system stay as they are.

## Paying the printers (2026-12-13)

Customers pay us (Stripe); we pay the printers separately, and a printer we
haven't paid holds the mail:

- **Lob** bills from prepaid **Lob Credits**. Our first live postcard sat on
  `lob_credits_funding_status: "funding_hold"` (and Lob emailed "Mail in
  Funding Hold") because the balance was empty. Keep auto-reload on
  (dashboard.lob.com, Billing > Auto Pay, "Threshold"). Set 2026-12-13 to
  **below $20, add $25** (Anil: start low); a 60-card event order is ~$62,
  more than one refill, so its extra pieces wait for the next nightly refill.
  Raise it (e.g. below $75, add $150) once orders grow.
- **Gelato** charges each API order to the account's default payment method
  (Billing > Payment > Methods), in EUR unless a wallet in the order's
  currency has money ("We do not dispatch in case of insufficient balance").
  Keep a card on file; a USD wallet with automated top-up avoids currency
  conversion.
- Neither API exposes the balance. `lib/print/funding.ts` lists what is held:
  Lob pieces on a funding hold, Gelato orders refused / on hold / pending over
  2 hours (Gelato's shape for an unpaid order is NOT verified yet). Admin page
  "Printer accounts" (GET `/admin/print/funding`, cached 5 min, `?fresh=1`),
  and the print job emails `PRINT_ALERT_EMAIL` hourly, once per held piece
  ("RsvpVault PRINT MAIL HELD").

## Refunds

Refunds are manual, in the Stripe dashboard, as with video invites. Orders
needing one are marked `refund_needed` and trigger the alert email. Cancelling
an order (host or admin) cancels at the provider while it still can (Lob: before
the send date; Gelato: before production) and flags the refund.

## Switching or adding a provider

1. Write `api/src/lib/print/providers/<name>.ts` that implements
   `PrintProvider` from `types.ts`. Map its statuses to `ProviderStatus`; throw
   `PrintProviderError` with `transient` for retryable errors and `permanent`
   for the rest. Use the order id as its idempotency key or reference.
2. Add the name to `PRINT_PROVIDERS` in `types.ts`.
3. In `select.ts`: add its switch to `PROVIDER_FLAG` (`PRINT_PROVIDER_<NAME>`)
   and point the country + mode in `ROUTES` at it.
4. In `access.ts`: create it in `providerByName`. Handle it in
   `jobs/printOrders.ts` (submit) and add a webhook route in `routes/print.ts`
   (verify the signature or a URL token, then update with the same conditional
   updates).
5. Tests with mocked HTTP, like `lob.test.ts` and `gelato.test.ts`. Add its env
   vars to the comment in `api/src/env.ts` and to this file.

## Adding India later

Not built. What it needs:

- A provider that prints and delivers in India: Gelato's India production, or
  Printo once it has an API (today it only takes corporate purchase orders).
- An INR payment gateway (Stripe India or Razorpay); checkout is USD only.
- A `PRINT_IN` flag (`on | admins | off`) in `select.ts` (`COUNTRY_FLAG`,
  `ROUTES`), and Indian addresses in `address.ts` (PIN code, states).
- Prices and cutoffs per country (today they are per mode only).

## Checked against the real APIs (2026-12-07)

With our own code building the files (`pdf.ts`), the Lob TEST key and one
Gelato **draft** order (cancelled and deleted after):

- **Lob:** a portrait 6x9 front page is accepted by `POST /postcards` (200,
  `status: processed`) and then FAILS when Lob renders it: `status: failed`,
  "We cannot render rotated pages. Page 1 is rotated", event
  `postcard.failed`. So the front is always a landscape page
  (`buildPostcardFrontPdf`: a portrait design is turned 90 degrees clockwise,
  top at the right edge); that renders (`status: rendered`) with our
  landscape back and the address zone clear. `use_type` is required (422
  `mail_use_type_can_not_be_null` without it); `operational` is accepted.
  Event types (`GET /v1/event_types`) include `postcard.failed`,
  `postcard.rejected` (both now fail the piece) and
  `postcard.returned_to_sender`; there is no `postcard.mailed`.
- **Gelato:** `orderType: "draft"` creates the order (`fulfillmentStatus` and
  `financialStatus` `draft`, item status `created`); `POST
  /orders/{id}:cancel` makes it `canceled`; `DELETE /orders/{id}` then removes
  it (404 after). `orders:search` with `orderReferenceIds` finds it. A quote's
  product price is for the whole line (2 packs = $11.68). Gelato copies the
  file at create but a draft runs no preflight (no page count, DPI or
  previews), and the order shows a first-order promo discount.

## Not verified yet

Check these before `PRINT_US=on`:

- **Gelato:** that our 2-page PDF (cropped MediaBox 133.35 x 182.4 mm) as
  `{type: "default"}` is accepted without scaling and prints page 2 on the
  back. The draft above used Gelato's own sample file: R2 is private and
  presigning needs the API's R2 keys, so our PDF had no public URL. Tracking
  is read from `shipment.packages[].trackingUrl` (empty on a draft) or
  `items[].fulfillments[]`; the package fields are not yet seen on a real
  order.
- **Lob:** whether the webhook signature timestamp is in seconds or
  milliseconds (both are accepted for now; Lob sends no webhooks for test
  pieces, use the Debugger).
