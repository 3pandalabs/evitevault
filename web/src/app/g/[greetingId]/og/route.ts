import { fetchPublicGreeting } from "@/lib/api/public";

// The greeting's link-preview picture, served from our own host (2026-12-31).
// The photo itself lives in private R2 behind a long presigned URL that expires
// and that WhatsApp's crawler would not show as a thumbnail; a short, stable
// URL on rsvpvault.3pandalabs.com is what every chat app reliably unfurls.
// No photo = the site card.
export async function GET(request: Request, { params }: { params: Promise<{ greetingId: string }> }) {
  const { greetingId } = await params;
  const fallback = new URL("/og.png", request.url);
  const greeting = await fetchPublicGreeting(greetingId).catch(() => null);
  if (!greeting?.photoUrl) return Response.redirect(fallback, 302);

  const photo = await fetch(greeting.photoUrl).catch(() => null);
  const type = photo?.headers.get("content-type") ?? "";
  if (!photo?.ok || !photo.body || !type.startsWith("image/")) return Response.redirect(fallback, 302);

  return new Response(photo.body, {
    headers: {
      "content-type": type,
      // Changing the photo gives a new R2 key, but this URL stays the same:
      // keep the cache short so a new photo shows up within the hour.
      "cache-control": "public, max-age=3600",
      "x-robots-tag": "noindex",
    },
  });
}
