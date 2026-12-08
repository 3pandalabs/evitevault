// Request-log redaction (org infra README rule 3: no PII or credentials in
// logs — container logs ship to the central Loki, which may sit in another
// region than this app).
//
// Fastify's default request serializer logs the full URL and the client IP.
// Here the URL carries guest credentials: `?t=<invite token>` on the public
// RSVP routes and `/cohost-invites/<token>` on the co-host flow, plus admin
// search terms (`?q=<email>`). So query values and token path segments are
// replaced, and the client address is dropped. Pure and dependency-free so it
// is unit-tested (logRedact.test.ts).

// /webhooks/gelato/<token>: the Gelato webhook secret lives in its URL (printed cards).
const TOKEN_PATH = /^(\/cohost-invites\/|\/webhooks\/gelato\/)[^/?#]+/;

export function redactUrl(url: string | undefined): string {
  if (!url) return "";
  const q = url.indexOf("?");
  const path = (q === -1 ? url : url.slice(0, q)).replace(TOKEN_PATH, "$1[redacted]");
  if (q === -1) return path;
  const keys = url
    .slice(q + 1)
    .split("&")
    .filter(Boolean)
    .map((pair) => {
      const k = pair.split("=")[0];
      return `${k}=[redacted]`;
    });
  return keys.length ? `${path}?${keys.join("&")}` : path;
}

type ReqLike = { method?: string; url?: string; hostname?: string };

// Replaces Fastify's default `req` serializer: method, redacted url and the
// Host header only. No remoteAddress/remotePort — behind Cloudflare with
// trustProxy those are the visitor's real IP.
export function serializeRequest(req: ReqLike): { method?: string; url: string; hostname?: string } {
  return { method: req.method, url: redactUrl(req.url), hostname: req.hostname };
}
