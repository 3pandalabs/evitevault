import { env } from "../env.js";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

type SiteverifyResponse = {
  success?: boolean;
  hostname?: string;
  action?: string;
  "error-codes"?: string[];
};

/**
 * Verify a Cloudflare Turnstile token against the siteverify endpoint.
 *
 * Fails CLOSED on any error (network, non-2xx, non-JSON) so a bot can't slip
 * through by making verification unreachable. The ONE exception is a missing
 * secret: when TURNSTILE_SECRET is empty, verification is disabled and this
 * returns true — the same repo convention every other ops secret follows, so a
 * missing secret never breaks a deploy or local dev.
 *
 * @param expectedAction if given, the token's action must match it too.
 */
export async function verifyTurnstile(
  token: string | undefined | null,
  remoteip: string,
  expectedAction?: string,
): Promise<boolean> {
  // Verification disabled when no secret is configured (see note above).
  if (!env.TURNSTILE_SECRET) return true;

  // A token is required once verification is on, and Turnstile tokens are well
  // under 2 KB — anything outside that range is not a real token.
  if (typeof token !== "string" || token.length < 1 || token.length > 2048) {
    return false;
  }

  let result: SiteverifyResponse;
  try {
    const form = new URLSearchParams();
    form.set("secret", env.TURNSTILE_SECRET);
    form.set("response", token);
    if (remoteip) form.set("remoteip", remoteip);

    const res = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return false;
    result = (await res.json()) as SiteverifyResponse;
  } catch {
    // Network error, timeout, or non-JSON body — fail closed.
    return false;
  }

  if (result.success !== true) return false;

  // When an allowlist is configured, the token's hostname must be on it.
  if (env.TURNSTILE_HOSTNAMES.length > 0) {
    if (!result.hostname || !env.TURNSTILE_HOSTNAMES.includes(result.hostname)) {
      return false;
    }
  }

  // Optional action binding: a token minted for one widget can't be replayed
  // against another surface.
  if (expectedAction && result.action !== expectedAction) return false;

  return true;
}
