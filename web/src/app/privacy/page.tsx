import type { Metadata } from "next";
import { A, GRIEVANCE_OFFICER, LAST_UPDATED, LegalPage, Mail, PRIVACY_EMAIL, Section, UL } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "What RsvpVault stores about hosts and guests, why, who processes it, how long it is kept, and how to have it deleted.",
  alternates: { canonical: "/privacy" },
};

const TOC = [
  { id: "who", title: "Who we are" },
  { id: "hosts", title: "What we store about hosts" },
  { id: "guests", title: "What we store about guests" },
  { id: "why", title: "Why we use it" },
  { id: "visible", title: "Who can see what" },
  { id: "processors", title: "Who processes it for us" },
  { id: "retention", title: "How long we keep it" },
  { id: "rights", title: "Deleting your data and your rights" },
  { id: "storage", title: "Cookies and local storage" },
  { id: "children", title: "Children" },
  { id: "security", title: "Security" },
  { id: "changes", title: "Changes" },
  { id: "india", title: "Users in India" },
  { id: "contact", title: "Contact" },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated={LAST_UPDATED}
      toc={TOC}
      intro={
        <p>
          RsvpVault lets a host design a digital invitation, share one link, and track who is coming. Guests open the
          link and respond; they never need an account. This policy explains, in plain English, what information we
          handle to make that work, for both hosts and guests.
        </p>
      }
    >
      <Section id="who" title="1. Who we are">
        <p>
          RsvpVault is run by <strong>3PandaLabs LLC</strong>, a New Jersey (USA) limited liability company
          (&ldquo;3PandaLabs&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;). We decide how the information described here
          is used. Contact us at <Mail /> or, for privacy requests, <Mail to={PRIVACY_EMAIL} />.
        </p>
        <p>
          A host who adds guests to an event decides whose details to enter and why. For that guest list, the host is
          responsible for having a reason to invite those people, and we process the list on the host&apos;s behalf to
          deliver their invitations and collect responses.
        </p>
      </Section>

      <Section id="hosts" title="2. What we store about hosts">
        <UL>
          <li>
            <strong>Your account:</strong> email address, an optional display name, and your password, stored only as a
            one-way hash that we cannot read. Sign-in sessions and, if you ask for one, a single-use password reset link
            (also stored only as a hash). Our staff may also flag an account as one of our own (internal or test), which
            only keeps it out of our usage statistics and changes nothing about how RsvpVault works for you.
          </li>
          <li>
            <strong>Your events:</strong> title, description, the host name you show guests, date, time and time zone,
            location and map link, RSVP settings (deadline, capacity, plus-ones, dietary question, open RSVP), and an
            optional shared photo album link.
          </li>
          <li>
            <strong>Images you upload:</strong> event cover images and the invitation card you export from the designer,
            stored in Cloudflare R2.
          </li>
          <li>
            <strong>Designs:</strong> the template and colour or font choices for each event, and any templates you save.
          </li>
          <li>
            <strong>Video invites (optional):</strong> the occasion and, for a Simple video, the lines you want written
            on screen, which of our panda clips you picked, and the message you want read out (we make the video
            ourselves from our own panda clip); for a Pro video, the words you want it to say,
            the photo you upload and a record that you confirmed it is you or that you have consent from everyone in
            it (with the time). The finished video is stored in Cloudflare R2 and shown on your invitation. We keep
            the order (price, status, Stripe payment reference for paid ones); we never see or store your card
            details.
          </li>
          <li>
            <strong>Announcements</strong> you send to your guests: subject, message, which guests it went to, and when.
          </li>
          <li>
            <strong>Contact form messages:</strong> your name, email and message, which reach us as an email. We
            don&apos;t store them in the RsvpVault database.
          </li>
        </UL>
      </Section>

      <Section id="guests" title="3. What we store about guests">
        <p>
          <strong>Guests never have an RsvpVault account.</strong> A guest reaches an invitation through the
          event&apos;s link, and an invited guest through their own personal link, which is the only thing that lets
          someone respond as them.
        </p>
        <UL>
          <li>
            <strong>Entered by the host:</strong> the guest&apos;s name, and optionally an email address and phone
            number.
          </li>
          <li>
            <strong>Entered by the guest when they respond:</strong> their answer (going, maybe, not going), how many
            people they are bringing and those people&apos;s names, dietary notes if the host asked, and an optional
            message to the host. If the host allows open RSVPs, a guest who responds through the event link gives their
            name and optionally an email and phone number, and that creates their guest record. Each change of answer is kept in a short
            history so the host can see it.
          </li>
          <li>
            <strong>Guestbook:</strong> if the event has a guestbook, the name, message, optional email address and
            optional photo a visitor posts. Photos are stored in Cloudflare R2.
          </li>
          <li>
            <strong>Cash gifts (optional):</strong> if a guest sends the host a gift, the amount, the fees, the
            guest&apos;s optional name and message, and the payment status and Stripe references. Only the host and our
            staff see these; the invitation page never shows who gave or how much. Card details go to Stripe, never to
            us.
          </li>
          <li>
            <strong>Printed mail (optional):</strong> a guest&apos;s mailing address, if the host enters it, imports
            it, or asks for it on the RSVP form (where it is always optional), and a host&apos;s own mailing address if
            they save one. Addresses are used only to mail printed cards the host orders, and are shared only with the
            print company fulfilling that order. Only the host and their co-hosts see a guest&apos;s address; it is
            never shown on the invitation page.
          </li>
          <li>
            <strong>Delivery records:</strong> when an invitation email was sent, and when the guest first and last
            opened their invitation.
          </li>
          <li>
            <strong>Page views:</strong> to show the host how many people viewed an invitation, we record each view with
            a salted, one-way hash of the visitor&apos;s IP address and browser identifier. The IP address itself is not
            stored, and the hash cannot be turned back into it.
          </li>
          <li>
            <strong>Visit counts, in total only:</strong> we count visits to this site ourselves &mdash; the day, the
            section of the site, the kind of place the visit came from (for example Facebook, WhatsApp, or a site that
            links to us), the country and the type of device. We don&apos;t store your IP address, your browser details
            or anything that identifies you, and we keep no record of any one visitor.
          </li>
        </UL>
      </Section>

      <Section id="why" title="4. Why we use it">
        <UL>
          <li>To run host accounts and sign hosts in.</li>
          <li>To show invitations to the people who have the link, and to record their responses for the host.</li>
          <li>
            To send email on the host&apos;s behalf: invitations, RSVP confirmations to guests who give an email,
            announcements and the photo album link. These come from{" "}
            <strong>invitations@rsvpvault.3pandalabs.com</strong>. We also send hosts password reset emails.
          </li>
          <li>To show hosts response counts, headcount and view statistics for their own events.</li>
          <li>To keep the service working and stop abuse, and to answer you when you contact us.</li>
        </UL>
        <p>
          We don&apos;t sell personal information, we don&apos;t use it for advertising, and we don&apos;t email guests
          about anything other than the event they were invited to.
        </p>
      </Section>

      <Section id="visible" title="5. Who can see what">
        <UL>
          <li>
            <strong>The host</strong> sees everything about their own events and guest lists, including guests&apos;
            email addresses, phone numbers, responses, dietary notes and messages, and can export the list as a
            spreadsheet.
          </li>
          <li>
            <strong>Anyone with an event&apos;s link</strong> can view the published invitation and its guestbook. Guest
            email addresses and phone numbers are never shown on the invitation page. The guest list is shown only if the
            host turns that on, and then only names.
          </li>
          <li>
            <strong>Invitation links are unlisted, not secret.</strong> Anyone the link is forwarded to can open it, so
            please treat it like a paper invitation. Invitation pages ask search engines not to index them.
          </li>
        </UL>
      </Section>

      <Section id="processors" title="6. Who processes it for us">
        <p>We use a small number of service providers, only to run RsvpVault:</p>
        <UL>
          <li>
            <strong>Cloudflare</strong> (USA): hosts the website, DNS and network protection, runs 3PandaLabs&apos; shared
            email gateway, and stores uploaded images and our database backups (Cloudflare R2).
          </li>
          <li>
            <strong>Hetzner Online</strong> (Germany): runs our API server and database, where accounts, events and guest
            lists are stored.
          </li>
          <li>
            <strong>Resend</strong> (USA): delivers our emails, so it handles the recipient address and the email
            content.
          </li>
          <li>
            <strong>Google Cloud (Vertex AI and Text-to-Speech)</strong> (USA) and <strong>fal.ai</strong> (USA): only
            if you order a video invite. For a Pro video they receive your photo and the words you typed, and return
            the video. For a Simple video they receive only the message you want read out (never your photo or guest
            list) and return the narrator&apos;s voice; the video itself is made on our own server. Google is tried
            first; fal.ai (which uses ElevenLabs for the voice) only if Google fails.
          </li>
          <li>
            <strong>Microsoft</strong> (USA): its online text-to-speech service (the free &ldquo;edge-tts&rdquo; voices): reads aloud the
            words you type for a video greeting, and for India accounts the message read out on a Simple video invite.
            It receives only that text, never your photo, guest list or account details, and returns the voice
            recording, which we store in Cloudflare R2.
          </li>
          <li>
            <strong>Stripe</strong> (USA): takes payment for video invites and cash gifts. Your card details go to Stripe,
            never to us; we receive the payment status and amount. A host who turns on cash gifts sets up a Stripe
            Express account with Stripe directly: Stripe collects their identity and bank details to pay gifts out, under
            Stripe&apos;s own privacy policy, and we only learn whether the account is ready.
          </li>
          <li>
            <strong>Google Fonts</strong>: some invitation designs load typefaces from Google&apos;s font service, which
            sees the visitor&apos;s IP address when the font is fetched.
          </li>
        </UL>
        <p>
          Your information may therefore be processed in the United States, Germany and wherever these providers operate.
          We may also disclose information if the law requires it, or to protect someone&apos;s safety.
        </p>
      </Section>

      <Section id="retention" title="7. How long we keep it">
        <UL>
          <li>
            <strong>Host accounts and events</strong>: until the host deletes the event or their account.
          </li>
          <li>
            <strong>Guest details and responses</strong>: as long as the event exists. Deleting a guest, an event, or the
            host&apos;s account deletes the guest records with it.
          </li>
          <li>
            <strong>Uploaded images</strong>: deleted when the event or account they belong to is deleted, or when a
            host removes a guestbook post or replaces a cover image.
          </li>
          <li>
            <strong>Backups</strong>: database backups are kept for a limited period and then overwritten, so deleted
            data can survive in a backup until it rotates out. We only restore backups to recover from a failure.
          </li>
          <li>
            <strong>Server logs</strong>: kept briefly to run the service and investigate problems.
          </li>
        </UL>
      </Section>

      <Section id="rights" title="8. Deleting your data and your rights">
        <p>
          <strong>Hosts</strong> can delete a guest, an event, or their whole account at any time. To delete your
          account, sign in and use <A href="/delete-account">Delete account</A>; it removes your account, every event
          you created, all of their guests, responses, guestbook posts and uploaded images, your saved templates, and
          signs you out everywhere. It can&apos;t be undone.
        </p>
        <p>
          <strong>Guests</strong>: the quickest way to have your details changed or removed is to ask the host who
          invited you, who can edit or delete your entry. If you can&apos;t reach the host, or would rather not, email{" "}
          <Mail /> with the invitation link and the details you want removed, and we will remove them.
        </p>
        <p>
          Depending on where you live, you may also have the right to access, correct, export or object to the use of
          your information. Email <Mail to={PRIVACY_EMAIL} /> and we will respond within 30 days. We may need to confirm
          the request comes from you.
        </p>
      </Section>

      <Section id="storage" title="9. Cookies and local storage">
        <p>
          We don&apos;t use advertising or analytics cookies or third-party trackers. When a host signs in, the website
          keeps the sign-in tokens in the browser&apos;s local storage so the host stays signed in; signing out removes
          them. Guests don&apos;t need anything stored to view or respond to an invitation.
        </p>
        <p>
          <strong>Referral links.</strong> If you arrive through a link that carries a referral code (for example
          <code> ?ref=ABC123</code>), the code is stored on your device (a first-party cookie and local storage, for 30
          days) and, if you then create an account, on your account, so we can credit the person who shared the link.
          When such a link is opened, the site sends an anonymous click count for that code to our own counter; no IP
          address is stored with it. To spot misuse we also keep a random identifier for this browser in local storage
          and store only a one-way hash of it, and of your network, with the account. You get no reward for using a
          referral link, and nothing about RsvpVault changes for you.
        </p>
      </Section>

      <Section id="children" title="10. Children">
        <p>
          Host accounts are for adults (18 or older). A host may of course invite children, for example to a birthday
          party, in which case the host, usually a parent, decides what to enter about them. Please enter no more than a
          name. If you believe a child&apos;s information was added without permission, contact <Mail />.
        </p>
      </Section>

      <Section id="security" title="11. Security">
        <p>
          Connections are encrypted (HTTPS), passwords and sign-in tokens are stored only as hashes, invitation and
          personal RSVP links use long random identifiers, and uploaded images are served only through short-lived
          signed links. No system is perfectly secure; if we learn of a breach that affects you, we will tell you as
          the law requires.
        </p>
      </Section>

      <Section id="changes" title="12. Changes">
        <p>
          If we change this policy, we will update the date at the top of this page. For significant changes we will
          also tell hosts by email or in the app before they take effect.
        </p>
      </Section>

      <Section id="india" title="13. Users in India">
        <p>
          This section applies if you use RsvpVault from India, and is our notice under India&apos;s Digital Personal
          Data Protection Act, 2023 (&ldquo;DPDP Act&rdquo;). The rest of this policy also applies to you.
        </p>
        <p>
          <strong>Consent notice.</strong> By creating an account you consent to us processing the personal data
          described in sections 2 and 3 for the purposes in section 4. In short:
        </p>
        <UL>
          <li>
            <strong>Data we collect:</strong> your email address, optional display name and password (stored only as a
            hash); your events, invitation designs, cover and album photos and messages; the guest details you enter
            (names, and optionally email addresses and phone numbers) and their responses; the words you ask us to read
            aloud for a video; and technical data such as your country (used to set up your account) and server logs.
          </li>
          <li>
            <strong>Purposes:</strong> to run your account, create and show your invitations and greetings, send the
            invitations and reminders you ask us to send, collect and show responses, make the videos you request, keep
            the service secure and prevent abuse, and meet our legal obligations. We do not sell your data or use it for
            advertising.
          </li>
          <li>
            <strong>Withdrawing consent:</strong> you can withdraw consent at any time by deleting your account (see
            section 8) or by writing to the Grievance Officer below. Withdrawal does not affect processing already done,
            and without it we can no longer provide the service to you.
          </li>
          <li>
            <strong>Guests you add:</strong> when you add someone to a guest list, you confirm you have a reason to
            invite them and to share their contact details with us for that purpose.
          </li>
        </UL>
        <p>
          <strong>Your rights.</strong> Under the DPDP Act you may ask us for a summary of the personal data we hold
          about you and how we process it (access), to correct, complete or update it, and to erase it; and you may
          nominate another person to exercise these rights for you if you die or become unable to do so. You can also
          raise a grievance with us, and if you are not satisfied with our response, complain to the Data Protection
          Board of India.
        </p>
        <p>
          <strong>Grievance Officer.</strong> {GRIEVANCE_OFFICER.title}. Email{" "}
          <Mail to={GRIEVANCE_OFFICER.email} />. We will acknowledge your request and respond within 30 days, or within
          any shorter time the law requires.
        </p>
        <p>
          <strong>Where your data is processed.</strong> We do not store your data in India. Our API server and
          database run at Hetzner in Germany; uploaded photos, videos and voice recordings are stored in Cloudflare R2
          in the United States; and the website is served through Cloudflare&apos;s global network, which may process
          requests at a location near you. The other providers in section 6 process data in the United States. We
          transfer data outside India only as the DPDP Act allows.
        </p>
        <p>
          <strong>India accounts are free.</strong> Accounts set to India have no paid features and make no payments:
          we never ask for or receive card, bank or UPI details from them, so no payment provider processes their data.
        </p>
      </Section>

      <Section id="contact" title="14. Contact">
        <p>
          3PandaLabs LLC, New Jersey, USA. Email <Mail /> or <Mail to={PRIVACY_EMAIL} />, or use the{" "}
          <A href="/contact">contact form</A>.
        </p>
      </Section>
    </LegalPage>
  );
}
