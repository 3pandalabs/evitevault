// Sign-up attribution: the utm_* tags of the link that brought a browser to
// the site (first touch, kept 30 days in the browser: web/src/lib/attribution.ts),
// stored on the new user row. Values are ours to report on, never shown to
// users: lowercased, limited to [a-z0-9._-], at most 64 characters; anything
// else is dropped rather than stored.

export function cleanTag(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().toLowerCase().replace(/[\s+]+/g, "-");
  if (!t || t.length > 64 || !/^[a-z0-9._-]+$/.test(t)) return null;
  return t;
}

export function signupAttribution(body: Record<string, unknown>): {
  signupSource: string | null;
  signupMedium: string | null;
  signupCampaign: string | null;
} {
  const signupSource = cleanTag(body.utm_source);
  // Medium/campaign without a source mean nothing on their own.
  return {
    signupSource,
    signupMedium: signupSource ? cleanTag(body.utm_medium) : null,
    signupCampaign: signupSource ? cleanTag(body.utm_campaign) : null,
  };
}
