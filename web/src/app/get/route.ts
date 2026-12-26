import { cleanCode, nextRef, parseCookie, refCookie, withPlayReferrer } from "../../lib/referral";

const PLAY_URL = "https://play.google.com/store/apps/details?id=com.threepandalabs.rsvpvault";

// Google Play in one tap from an ambassador's page (go.3pandalabs.com):
// /get?ref=CODE keeps the code in the same cookie ?ref= uses (the Android app
// shares it with Chrome), then goes on to Google Play. The first code still
// wins, also over an older one in localStorage (lib/referral.ts pickStored).
// The click was already counted on the ambassador's page.
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const url = new URL(req.url);
  const now = Date.now();
  const kept = parseCookie(req.headers.get("cookie") ?? "");
  const next = nextRef(kept, cleanCode(url.searchParams.get("ref")), now);
  const headers = new Headers({
    Location: withPlayReferrer(PLAY_URL, next?.code ?? null),
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  });
  if (next && next !== kept) headers.set("Set-Cookie", refCookie(next, now, url.protocol === "https:"));
  return new Response(null, { status: 302, headers });
}
