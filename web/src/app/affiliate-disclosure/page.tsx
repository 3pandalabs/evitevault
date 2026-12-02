import type { Metadata } from "next";
import { LegalPage, Mail, Section, UL } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Affiliate Disclosure",
  description:
    "Some links on RsvpVault are affiliate links — when you buy through them, we may earn a commission at no extra cost to you.",
  alternates: { canonical: "/affiliate-disclosure" },
};

export default function AffiliateDisclosurePage() {
  return (
    <LegalPage
      title="Affiliate Disclosure"
      updated="2026-12-02"
      intro={
        <>
          RsvpVault is free to use. One of the ways we keep it that way is by recommending
          products and services relevant to your event — gifts, party supplies, photo books and
          the like — through affiliate links.
        </>
      }
    >
      <Section id="what" title="What an affiliate link is">
        <p>
          Some links on RsvpVault — for example gift suggestions beside an RSVP, party-supply
          ideas on an event page, or a photo-book offer under a shared album — are affiliate
          links. If you click one and buy something from that retailer, the retailer pays us a
          small commission.
        </p>
        <UL>
          <li>
            <strong>It never costs you more.</strong> You pay exactly the price the retailer
            shows; the commission comes out of their side.
          </li>
          <li>
            <strong>It never changes what your host or guests pay each other.</strong> Cash
            gifts between guests and hosts are a separate feature with its own fees, shown
            before anyone pays — affiliate links play no part in them.
          </li>
          <li>
            <strong>We only link to things that fit the occasion.</strong> Placements are picked
            for relevance to your event, not by whoever pays the most.
          </li>
        </UL>
      </Section>
      <Section id="partners" title="Who we partner with">
        <p>
          We take part in affiliate programmes run by retailers and affiliate networks (such as
          impact.com, CJ Affiliate, Awin and FlexOffers) on behalf of brands in gifting, party
          supplies, flowers, photo printing and event services. The exact partners change over
          time.
        </p>
      </Section>
      <Section id="privacy" title="What they learn about you">
        <p>
          Clicking an affiliate link takes you to the retailer&apos;s own site, where their
          privacy policy applies. The network sets a cookie in your browser so the retailer
          knows the visit came from RsvpVault; we don&apos;t send them your name, your email,
          or anything about your event. See our Privacy Policy for how RsvpVault itself handles
          your data.
        </p>
      </Section>
      <Section id="contact" title="Questions">
        <p>
          Ask us anything about this at <Mail />.
        </p>
      </Section>
    </LegalPage>
  );
}
