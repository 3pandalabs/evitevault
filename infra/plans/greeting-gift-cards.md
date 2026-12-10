# Plan: add a gift card to a greeting (Quick share + Greetings)

Status: PLAN, not built. Written 2026-12-05. Owner: RsvpVault session.

> **HARD BLOCKER (Anil, 2026-12-05):** nothing that sells gift cards or sends
> cash with a greeting merges, deploys or gets switched on until Stripe AND the
> provider approve in writing, even on a "merge and deploy all". Approvals
> requested 2026-12-05. The free Venmo/Cash App/PayPal links are not affected.

## The idea

A sender makes a greeting (card or video, e.g. via Quick share), taps
**+ Add a gift**, picks an amount, pays by card, and shares it on WhatsApp. The
recipient opens the greeting and gets a **redeem link** for a gift card. They
don't need an account, ID or bank details.

## Why not reuse cash gifts

Cash gifts (live for admins) go guest → host. The host has done Stripe Express
onboarding first. A greeting goes sender → anyone. Making every recipient
onboard to collect $20 kills the gift. Holding unclaimed money for them would
make us look like a money transmitter. We hold no customer money (same
stance as PennyVault).

## Provider research (2026-12-05)

| Provider | Lets customers pay for the gift (sender-funded)? | Fees | Verdict |
|---|---|---|---|
| **Tremendous** | Business-only by default. Its **Platform Client Terms** (§2.b, §4.b) allow end users to fund, with KYB. Kudoboard, an e-card site, sells gifts "powered by Tremendous" | Face value; bank funding free; card funding 3% | **Recommended**: needs written OK |
| Reloadly | Built for resale; puts KYB/AML duties on us; bars unlicensed "stored value" sellers | Per-brand discounts (could give us a margin); fees unverified | Runner-up |
| Giftbit | Rewards programs only; customer-funded use unclear | 2.9% card funding, bank free | Ask |
| Tango Card (BHN) | **No** consumer-facing use without written BHN approval | Card funding 3.5% | Poor fit |
| Runa | Buyer must be a business; brand approval needed to sell | Unverified | Poor fit |
| Amazon Incentives API | **No** selling without Amazon's written OK | n/a | Poor fit |

Sources: tremendous.com/terms, tremendous.com/platform-client-terms,
tremendous.com/pricing, reloadly.com/platform-client-terms,
reloadly.com/prohibited-clients, tangocard.com/legal/acceptable-use-policy,
giftbit.com/terms, runa.io/terms-of-use-platform.

## Blockers: get these approvals BEFORE building

1. **Stripe**: "gift cards" and "stored value issued by anyone other than the
   seller" are on Stripe's **restricted** list (stripe.com/legal/restricted-businesses).
   We need explicit approval on the org account, or the whole account,
   including AdVault and SpendVault payments, is at risk. Ask Stripe support in writing.
2. **Tremendous**: written approval for sender-funded gifting on our
   platform (Platform Client Terms path), and their KYB of the LLC.
3. **Legal sanity check** (NJ money transmission): unverified. Our design
   keeps us out of it: one payment buys one card right away, we never hold a
   balance for a user, and we sell **closed-loop brand cards** (and Tremendous's
   recipient's-choice link, where Tremendous is the issuer). **No prepaid
   Visa/Mastercard at launch**: open-loop resale brings more FinCEN and state exposure.

## Design (once approved)

- **Flow:** greeting → "+ Add a gift" → amount ($10 / $25 / $50 / custom,
  $10–$100 at launch) + "Recipient's choice" (default) or a brand → Stripe
  Checkout (sender pays amount + service fee) → webhook `paid` → **hold**
  → create Tremendous order (link delivery) → redeem link stored on the gift →
  shown on the greeting's share page `/p/<id>` (and in the email send).
- **Fee:** sender pays face value + flat fee (e.g. $1.49 + card cost). We
  fund Tremendous by **ACH from Mercury** (no 3% fee).
- **Data:** new `greeting_gifts` table (sender user, greeting or panda video id,
  amount, fee, stripe ids, status `pending_payment → paid → held → issued |
  failed | refunded`, provider order id, redeem URL). Migration in the next free number.
- **Recipient page:** the greeting plus "🎁 You got a $25 gift card from X → Redeem".
  The redeem link opens only from the greeting's unguessable URL.
- **Feature flag:** `GREETING_GIFTS=admins|on|off`, same shape as `CASH_GIFTS`.

## Fraud controls (gift cards are the #1 way to cash out stolen cards)

- Issue only after the charge clears Radar + 3-D Secure, plus a **hold**
  (start at 24h for new accounts, shorter once the account has history).
- Caps: first gift ≤ $25; ≤ $100 per user per day; ≤ 3 gifts per user per day; per-card and
  per-IP velocity limits; new accounts < 24h old cannot send gifts.
- A dispute before issue = cancel, refund, no card. After issue = loss we
  absorb; log "GREETING GIFT DISPUTED" + `/metrics` count (should be 0).
- Admins can see and cancel held gifts.

## Phases

0. **Approvals** (Anil/Prachi: Stripe support ticket, Tremendous sales call,
   optional lawyer 30 min). Nothing is built before Stripe says yes.
1. **Sandbox build** behind `GREETING_GIFTS=admins`: Tremendous testflight +
   Stripe test mode, Quick share "+ Add a gift", recipient page, emails.
2. **Live for admins:** fund Tremendous $100 by ACH, send yourself a real $10
   gift, redeem it.
3. **Public** with the caps above; terms/privacy updated (gift cards
   non-refundable once issued, issuer terms apply).

## Effort

About 2–3 days of build after approvals; approvals likely 1–3 weeks.

## Option B: Stripe cash with a greeting (reuse cash gifts)

Possible without a new provider. But the sender pays BEFORE the recipient has
a connected account, so it needs **separate charges and transfers**: the money
waits in our platform balance until the recipient signs up and finishes Express
onboarding (ID + bank), then we transfer it. Auto-refund the sender if it is
unclaimed after 30 days.

Risks:
- "Anyone sends money to anyone" reads as **peer-to-peer money
  transmission**, which Stripe restricts. An event gift is more like a
  wedding cash fund (Zola, Honeyfund).
- Classic stolen card → accomplice claims fraud. The 7-day payout delay and
  recipient KYC help.
- Recipients drop off: few people give an SSN and bank details to claim $20.

Ask Stripe in the SAME ticket as gift cards. If Stripe approves it, B may beat
gift cards: no third party, and the pieces are already built.

## Meanwhile (free, no approvals)

Quick share can offer **"Also send money directly"**: Venmo / Cash App /
PayPal deep links the sender pays through themselves, like the existing
"Chip in directly". We have no money or liability involved.
