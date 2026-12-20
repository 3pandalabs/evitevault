# RsvpVault simple flow + India free-only: approved spec (Anil, 2026-12-19: "all yes")

Proposal page: https://claude.ai/artifact/H1YwTnBmjMXd5mnf92Krr5

## Approved decisions
1. A new invite is four guided steps: Details → Card → Guests → Send. One big "Next: …" button per screen, with a progress bar.
2. No separate Publish. Send makes the event live. A draft can still be previewed through a preview link.
3. Hosts can add guests before the event is live. Nobody is contacted until Send.
4. Try first, sign up at Send. This folds in the parked PRs #202/#203 (feat/try-before-signup, feat/try-invite-anon): watermark preview, a localStorage draft, replay after sign-up. The login page opens in Create account mode when arriving from a create button.
5. India is decided per account (`users.market`, ISO-2) from the sign-up country (CF-IPCountry), and the host can change it. India never sees anything paid. The server is the source of truth, and the rules follow the EVENT OWNER.
6. An optional UPI link for Indian hosts comes AFTER launch (a separate later PR; we never hold money).

## Today's friction (audit)
- Share on WhatsApp sits inside a collapsed "Share it yourself" box on the Guests tab (events/[eventId]/page.tsx:~992). It appears only after publishing and only with a saved card. That's 4 clicks.
- Design is split across 3 places: the template picker in event-form.tsx (create/edit), the card look on /design (card-editor.tsx), and the cover on the Invitation tab. The animated background can only be changed through Edit details. That's 5 clicks.
- The Guests tab is blocked until you publish (page.tsx:~882).
- The login page opens in Sign in mode (login/page.tsx:22).
- The new-event form has about 25 controls (event-form.tsx, 591 lines).
- The video names collide: Video greeting (/dashboard/panda-video, plus a panel in event Settings), Video invite (the Invitation tab), and Quick share's video.
- Optional features are scattered between Invitation, Settings and Extras.
- "Save card" doesn't return you to the event. "Save draft" doesn't say what comes next.
- The top bar's "Quick share" competes with event sharing.

## Target screens
- **Step 1, Details:** occasion chips, name, when (date, time, timezone), where. Everything else goes under a collapsed "More options" (end time, plus-ones, capacity, guestbook, album link, RSVP toggles) and is also editable later in Extras or Invite. Button: "Next: pick a card".
- **Step 2, Card:** a live card preview on top, then tabs.
  - **Designs:** the template picker with occasion tabs; animated designs are marked and selectable here.
  - **Upload my own:** the own-card editor.
  - **Style:** text size, fonts, colours, photo, shape, background art.
  - Button: "Next: add guests".
- **Step 3, Guests (optional):** paste names/phones/emails, import CSV or contacts, or "Skip, I'll share one link". Guests are saved and NOT contacted. Button: "Next: send".
- **Step 4, Send:**
  - A full screen with one big green "Share on WhatsApp" button. It uses the existing Share invitation: card picture or animated MP4 plus the tap-to-RSVP link, through inviteShare.ts / animatedCard.
  - Then Copy link, Email N guests (the existing mailer path and quota), Text (sms:) and QR.
  - Sending (any of these) makes the event live. Do it explicitly on the first Send action, with a confirmation.
  - Then "Go to my event".
- **Event page after sending:** 3 tabs.
  - **Replies:** big counts (coming / maybe / can't / no reply), one filterable list, nudge non-repliers on WhatsApp, and a pinned "Share again".
  - **Invite:** the card (Edit card, Upload my own), event details editable in place, share options, and Video invite and Printed cards (US) as two tiles.
  - **Extras:** ONE list of switches, each with a one-line description: plus-ones, questions, what to bring, date poll, waitlist, day-before reminder, photo album, registry/playlist, co-hosts, chip-in, cash gifts (flagged). Delete event goes at the bottom.
  - Old ?tab= values must map (web/src/lib/eventTabs.ts, tested).
- **Top bar:** Home, a big "New invite" button, "Cards & greetings" (greeting cards, holiday cards, Quick greeting, Video greetings), Account.
  - "Quick share" is renamed "Quick greeting" and moves inside Cards & greetings.
  - The "My …" lists live on Home and in Cards & greetings, not under a Create menu.
- **Names:** "Video invite" = the event video (Invite tab only). "Video greeting" = the greeting video (Cards & greetings only). Remove the Video greeting panel from event Settings. Keep the routes; just make the copy consistent.
- **Buttons:** "Next: …" in the steps, "Save" on edit pages.
- **Look:** keep the party studio look (CLAUDE.md "Signed-in pages"): palette.ts tokens, 44px tap targets, no horizontal scroll at 360px.

## Redesign PRs (stacked, in order)
- **R1:** the steps shell plus the Details step. Sign-up at Send. Login opens on Create account. Fold in try-first (#202/#203 code). Commit this spec as infra/plans/simple-flow.md.
- **R2:** the Card step (designs + animated + upload own + style in one place).
- **R3:** the Guests step allowed before live. The Send screen, WhatsApp first. Drop the separate Publish.
- **R4:** the event page down to Replies / Invite / Extras, with one list of switches.
- **R5:** the top bar and names (New invite, Cards & greetings, video names), plus a greeting form tidy-up.

## India PRs
- **I1:** `users.market` (an idempotent migration in correct journal order; backfill US), CF-IPCountry at register, editable on Account, a server-side `freeOnlyMarket` rule inside each access.ts (videoInvites paid tiers, gifts, upgrades incl. FREE_GUEST_CAP 402/409, print, business cards), and `features.payments` + `features.market` in /auth/me, with tests.
- **I2:** web `usePaymentsAllowed()` (generalises useInAndroidApp; India renders nothing rather than the app message). Hide Venmo/Cash App/PayPal chip-in, Quick share "send money" and the mailing-address toggle/RSVP address form for IN owners (guest side: follow the host's market through toPublicEvent). +91 handling in whatsappNumber() (share.tsx:34) for 10-digit 6-9 numbers.
- **I3:** Indian designs (Haldi, Roka/Engagement, Garba, Mundan, Annaprashan, Lohri, Pongal, Onam, Eid and Rakhi invitations) in seed.ts, plus videoWishes. Indian occasions ordered first for IN. Free Simple video for IN with the edge-tts hi-IN/en-IN voices, keeping daily caps.
- **I4:** privacy/terms text for India (DPDP 2023 consent notice, a grievance officer contact, data processed outside India (Hetzner Germany, R2 US), Microsoft edge-tts as a processor, India consumer-law saving in §13, India-free wording). Flag it for a lawyer's review in the PR.
- **I5 (Anil, Play Console):** add India + an en-IN listing. Checklist only.
- **I6 (later, after launch):** an optional UPI link.
