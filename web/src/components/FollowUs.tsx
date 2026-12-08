// "Follow us" row for the footer. Icons are inline SVG in the footer's own text
// colour. An empty href hides the icon: fill one in once the account is live.
const SOCIAL = [
  { label: "Facebook", href: "https://www.facebook.com/rsvpvault", d: "M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" },
  {
    label: "Get it on Google Play",
    href: "https://play.google.com/store/apps/details?id=com.threepandalabs.rsvpvault",
    d: "M22.018 13.298l-3.919 2.218-3.515-3.493 3.543-3.521 3.891 2.202a1.49 1.49 0 0 1 0 2.594zM1.337.924a1.486 1.486 0 0 0-.112.568v21.017c0 .217.045.419.124.6l11.155-11.087L1.337.924zm12.207 10.065l3.258-3.238L3.45.195a1.466 1.466 0 0 0-.946-.179l11.04 10.973zm0 2.067l-11 10.933c.298.036.612-.016.906-.183l13.324-7.54-3.23-3.21z",
  },
  { label: "X", href: "https://x.com/3pandalabs", d: "M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" },
].filter((s) => s.href);

export function FollowUs({ className = "" }: { className?: string }) {
  return (
    <span className={`flex items-center gap-3 text-sm ${className}`}>
      Follow us
      {SOCIAL.map((s) => (
        <a
          key={s.label}
          href={s.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={s.label}
          title={s.label}
          className="p-1 hover:opacity-70"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="size-5">
            <path fillRule="evenodd" d={s.d} />
          </svg>
        </a>
      ))}
    </span>
  );
}
