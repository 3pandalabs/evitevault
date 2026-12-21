import { CalendarDays, Clock, Images, MapPin, Users } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AddToCalendar } from "./add-to-calendar";
import { DatePoll } from "./date-poll";
import { EnvelopeIntro } from "./envelope-intro";
import { ChipIn, RegistryAndPlaylist } from "./guest-links";
import { PotluckList } from "./potluck-list";
import { SharedAlbum } from "./shared-album";
import { Guestbook } from "./guestbook";
import { RsvpForm } from "./rsvp-form";
import { SendGift } from "./send-gift";
import { fetchGuestbook, fetchPublicEvent } from "@/lib/api/public";
import { CoverArt } from "@/lib/coverArt";
import { hindiFontsHref } from "@/lib/fontStacks";
import { hasDevanagari } from "@/lib/hindi/script";
import { googleFontsHref, themeStyle } from "@/lib/theme";
import { cn, formatEventDate, formatEventTime, formatTimeZoneLabel } from "@/lib/utils";

// Next 15+ passes params and searchParams as promises.
type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ t?: string; p?: string; gift?: string }>;
};

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const { p: previewToken } = await searchParams;
  // No guest token here on purpose — metadata is what gets embedded in a link
  // preview when the invitation is forwarded, and a personalised card would
  // leak the original recipient's name into a group chat. The preview token IS
  // passed: without it a host previewing a draft gets "Invitation not found" in
  // their browser tab while looking at the invitation itself.
  const event = await fetchPublicEvent(slug, undefined, previewToken);
  if (!event) return { title: "Invitation not found" };

  // The designed card first: it is the composition the host approved, with the
  // title and date burned in, so a WhatsApp preview says something even before
  // anyone taps. The bare cover photo is the fallback for events whose host
  // never opened the designer.
  //
  // Both are presigned URLs and expire in ten minutes. That is survivable here
  // and only here: a crawler fetches the image within seconds of following the
  // link and caches its own copy, so the expiry outlives the one request that
  // matters. Do not reuse this pattern for a URL a person is expected to keep.
  const previewImage = event.cardImageUrl ?? event.coverImageUrl;
  // Without a description the WhatsApp preview is a bare title. Say when it is
  // and what to do instead, so the bubble reads as an invitation.
  const description =
    event.description ??
    `${formatEventDate(event.startsAt, event.timezone)} · ${formatEventTime(event.startsAt, event.timezone)} — tap to RSVP`;

  return {
    // Just the event name: the root layout's title template appends " — RsvpVault"
    // for us. Spelling the suffix out here too would render "Birthday — RsvpVault
    // — RsvpVault" in the tab and in every link preview.
    title: event.title,
    description,
    // A page-level openGraph replaces the root one wholesale, so the shared
    // fields (site name, type, url) are restated here. Falls back to the
    // generic /og.png share card when the event has no image of its own.
    openGraph: {
      type: "website",
      siteName: "RsvpVault by 3PandaLabs",
      url: `/e/${slug}`,
      title: event.title,
      description,
      images: previewImage ? [previewImage] : ["/og.png"],
    },
    twitter: {
      card: "summary_large_image",
      title: event.title,
      description,
      images: previewImage ? [previewImage] : ["/og.png"],
    },
    // An invitation is unlisted by design: the slug is the only credential, so
    // it must never end up in a search index.
    robots: { index: false, follow: false },
  };
}

export default async function InvitationPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const { t: token, p: previewToken, gift } = await searchParams;

  const event = await fetchPublicEvent(slug, token, previewToken);
  if (!event) notFound();

  const posts = event.guestbook.enabled ? await fetchGuestbook(slug) : [];
  // The photo hero (title over the cover) gives way to the host's own card when there is one.
  const isPhotoLayout = event.theme.layout === "photo" && event.coverImageUrl && !event.ownCardImageUrl;
  // Free host features (migration 0017). Optional so an older API still renders.
  const extras = event.extras;
  const cohosts = extras?.cohostNames ?? [];
  const hostLine = event.hostName && cohosts.length ? `${event.hostName} & ${cohosts.join(" & ")}` : event.hostName;
  const words = [event.title, hostLine, event.location.name, event.description].filter(Boolean).join(" ");
  const style = themeStyle(event.theme, words);
  // Only when the host wrote Hindi; an English invitation asks for no more fonts than before.
  const hindiFonts = hindiFontsHref([event.theme.fonts.heading, event.theme.fonts.body], words);
  // Marks above and below Hindi letters need more line than "tight" gives.
  const titleLines = hasDevanagari(event.title) ? "leading-normal sm:leading-normal" : null;

  return (
    <>
      {/* Only the two families this event actually uses are requested. */}
      <link rel="stylesheet" href={googleFontsHref(event.theme)} />
      {hindiFonts ? <link rel="stylesheet" href={hindiFonts} /> : null}

      {/* Sits above the invitation rather than inside it: the page below has to
          look exactly like what a guest gets, and a banner woven into the
          layout would be part of what the host is trying to judge. */}
      {event.preview ? (
        <div className="sticky top-0 z-50 bg-amber-500 px-4 py-2.5 text-center text-sm font-semibold text-amber-950">
          Preview — this invitation is a {event.preview.status}. Guests who open the link get
          nothing until you publish it.
        </div>
      ) : null}

      <main className="ev-themed relative min-h-screen" style={style}>
        {/* A looping backdrop behind the whole page — only for templates curated
            "animated" (api/src/db/seed.ts), one clip per occasion category. Muted
            and fixed so it never competes with content or scrolls oddly; a dark
            wash keeps it from fighting the page's own text contrast. */}
        {event.animatedBackgroundUrl ? (
          <div className="fixed inset-0 -z-10 overflow-hidden" aria-hidden>
            <video
              src={event.animatedBackgroundUrl}
              autoPlay
              muted
              loop
              playsInline
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-black/20" />
          </div>
        ) : null}
        {/* Envelope opening on first visit; never on a host preview, never with reduced motion. */}
        {!event.preview ? <EnvelopeIntro slug={event.slug} title={event.title} /> : null}
        {/* Cover art. Deliberately a plain <img>, not next/image: the src is a
            presigned R2 URL that expires in ten minutes, and the optimizer
            would cache it and then serve a dead link. */}
        {event.ownCardImageUrl ? (
          /* The host's own uploaded card IS the invitation's picture: shown
             whole, at its own aspect ratio (never cropped), with the normal
             details and RSVP buttons below it. */
          <div className="mx-auto w-full max-w-xl px-4 pt-6 sm:pt-10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={event.ownCardImageUrl}
              alt={`Invitation: ${event.title}`}
              className="block h-auto w-full rounded-xl shadow-lg"
            />
          </div>
        ) : event.coverImageUrl ? (
          <div
            className={
              isPhotoLayout
                ? "relative h-[60vh] min-h-[320px] w-full"
                : "relative h-56 w-full sm:h-72 md:h-96"
            }
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={event.coverImageUrl}
              alt=""
              className="h-full w-full object-cover"
            />
            {isPhotoLayout ? (
              <div className="absolute inset-0 flex items-end bg-gradient-to-t from-black/70 to-transparent p-6 sm:p-10">
                <div className="text-white">
                  <h1 className={cn("ev-heading text-3xl font-semibold sm:text-5xl", titleLines)}>{event.title}</h1>
                  {hostLine ? (
                    <p className="mt-2 text-sm opacity-90">Hosted by {hostLine}</p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          /* No photograph uploaded — the design's own artwork fills the hero
             instead of leaving the invitation to open on bare text. Drawn from
             the same palette, so it can never clash with the template. */
          <div className="relative h-40 w-full sm:h-56">
            <CoverArt
              art={event.theme.art}
              palette={event.theme.palette}
              className="absolute inset-0"
            />
          </div>
        )}

        <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
          {/* The host's paid video invite (9:16). A plain <video>: the src is a
              presigned R2 URL, same expiry caveat as the cover image above. */}
          {event.videoInviteUrl ? (
            <div className="mb-8 flex justify-center">
              <video
                src={event.videoInviteUrl}
                controls
                playsInline
                preload="metadata"
                className="max-h-[70vh] w-full max-w-xs rounded-xl bg-black shadow-lg"
              />
            </div>
          ) : null}
          {!isPhotoLayout ? (
            <header className="text-center">
              {hostLine ? (
                <p className={cn("ev-muted text-xs uppercase", hasDevanagari(hostLine) ? "leading-normal" : "tracking-[0.2em]")}>
                  {hostLine} {cohosts.length ? "invite" : "invites"} you
                </p>
              ) : null}
              <h1 className={cn("ev-heading mt-3 text-3xl font-semibold leading-tight sm:text-5xl", titleLines)}>
                {event.title}
              </h1>
            </header>
          ) : null}

          <section className="ev-surface mt-8 rounded-2xl p-5 shadow-sm sm:p-8">
            <dl className="space-y-4 text-sm sm:text-base">
              <div className="flex gap-3">
                <CalendarDays className="mt-0.5 size-5 shrink-0" style={{ color: "var(--ev-accent)" }} />
                <div>
                  <dt className="font-medium">{formatEventDate(event.startsAt, event.timezone)}</dt>
                  <dd className="ev-muted flex items-center gap-1.5 text-sm">
                    <Clock className="size-3.5" />
                    {formatEventTime(event.startsAt, event.timezone)}
                    {event.endsAt ? ` – ${formatEventTime(event.endsAt, event.timezone)}` : ""}
                  </dd>
                  {/* On its own line, once, rather than stamped onto both ends
                      of the range. A guest reading from another country needs
                      to know which clock this is. */}
                  <dd className="ev-muted mt-0.5 text-xs">
                    {formatTimeZoneLabel(event.startsAt, event.timezone)}
                  </dd>
                </div>
              </div>

              {event.location.name || event.location.address ? (
                <div className="flex gap-3">
                  <MapPin className="mt-0.5 size-5 shrink-0" style={{ color: "var(--ev-accent)" }} />
                  <div>
                    {event.location.name ? (
                      <dt className="font-medium">{event.location.name}</dt>
                    ) : null}
                    {event.location.address ? (
                      <dd className="ev-muted text-sm">{event.location.address}</dd>
                    ) : null}
                    {event.location.mapUrl ? (
                      <dd className="mt-1 text-sm">
                        <a
                          href={event.location.mapUrl}
                          target="_blank"
                          // noreferrer as well as noopener: the map link is
                          // host-supplied and shouldn't receive the invitation
                          // URL — which is the guest's credential — as a
                          // referrer.
                          rel="noopener noreferrer"
                          className="underline underline-offset-4"
                          style={{ color: "var(--ev-accent)" }}
                        >
                          View map
                        </a>
                      </dd>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {event.attending.count > 0 ? (
                <div className="flex gap-3">
                  <Users className="mt-0.5 size-5 shrink-0" style={{ color: "var(--ev-accent)" }} />
                  <div>
                    <dt className="font-medium">
                      {event.attending.headcount} going
                    </dt>
                    {event.attending.attendees?.length ? (
                      <dd className="ev-muted text-sm">
                        {event.attending.attendees
                          .slice(0, 8)
                          .map((a) => a.name)
                          .join(", ")}
                        {event.attending.attendees.length > 8
                          ? ` and ${event.attending.attendees.length - 8} more`
                          : ""}
                      </dd>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </dl>

            {event.description ? (
              <p className="mt-6 whitespace-pre-line border-t border-black/5 pt-6 text-sm leading-relaxed sm:text-base">
                {event.description}
              </p>
            ) : null}

            <div className="mt-6">
              <AddToCalendar icsUrl={event.calendar.icsUrl} googleUrl={event.calendar.googleUrl} outlookUrl={event.calendar.outlookUrl} />
            </div>
          </section>

          <section className="mt-8">
            <RsvpForm
              slug={event.slug}
              token={token}
              rsvp={event.rsvp}
              you={event.you}
              calendar={event.calendar}
              timezone={event.timezone}
              giftsAvailable={Boolean(event.gifts)}
              extras={extras}
              // Guests only: never on a host preview link (and the line
              // itself hides for anyone signed in, i.e. host and co-hosts).
              hostingCta={!event.preview}
            />
          </section>

          {/* Date poll: shown while the host is still choosing the date. */}
          {extras?.poll ? <DatePoll slug={event.slug} token={token} timezone={event.timezone} initial={extras.poll} /> : null}

          {/* What to bring (potluck / sign-up list). */}
          {extras?.potluck ? <PotluckList slug={event.slug} token={token} initial={extras.potluck} /> : null}

          {extras ? <RegistryAndPlaylist extras={extras} /> : null}

          {/* Cash gifts: only when the host turned them on and their payouts
              are set up (the API decides; amounts are never shown here). */}
          {event.gifts ? (
            <SendGift slug={event.slug} hostName={event.hostName} gifts={event.gifts} thanks={gift === "thanks"} />
          ) : null}

          {/* The host's own Venmo / Cash App / PayPal: a separate, plainly
              labelled box, never mixed with the Stripe gift above. */}
          {extras ? <ChipIn extras={extras} hostName={event.hostName} /> : null}

          {/* Shared album stored with the invitation (guests add with their link). */}
          {extras?.album ? <SharedAlbum slug={event.slug} token={token} album={extras.album} /> : null}

          {/* Only once the host has an album to point at — which is usually
              after the day, so most invitations never render this. */}
          {event.photoAlbumUrl ? (
            <section className="ev-surface mt-8 rounded-2xl p-5 shadow-sm sm:p-8">
              <h2 className="ev-heading text-xl font-semibold">Photos</h2>
              <p className="ev-muted mt-1 text-sm">
                The pictures from the day live in a shared album — add yours to it too.
              </p>
              <a
                href={event.photoAlbumUrl}
                target="_blank"
                // noreferrer as well as noopener, for the same reason as the map
                // link: the invitation URL is the guest's credential and must
                // not travel to the album host as a referrer.
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold"
                style={{ backgroundColor: "var(--ev-accent)", color: "var(--ev-accent-text)" }}
              >
                <Images className="size-4" />
                Open the photo album
              </a>
            </section>
          ) : null}

          {event.guestbook.enabled ? (
            <section className="mt-10">
              <Guestbook
                slug={event.slug}
                token={token}
                initialPosts={posts}
                photosEnabled={event.guestbook.photosEnabled}
                knownName={event.you?.name ?? null}
                knownEmail={event.you?.email ?? null}
              />
            </section>
          ) : null}

          {/* No product footer here by design. The invitation belongs to the
              host, and a guest arriving from a personal link is not an audience
              to market to — the branding sat between them and the page's
              actual purpose. */}
        </div>
      </main>
    </>
  );
}
