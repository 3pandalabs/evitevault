// Meta (Facebook/Instagram) ads stats for the admin "Marketing" card: pure
// parsing of the Marketing API insights rows (tested). Fetching: metaAds.ts.

export type MetaInsightRow = {
  campaign_id?: string;
  campaign_name?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  inline_link_clicks?: string;
  actions?: { action_type: string; value: string }[];
  date_start?: string;
  date_stop?: string;
};

export type MetaCampaignStats = {
  id: string | null;
  name: string;
  spendCents: number;
  impressions: number;
  reach: number;
  linkClicks: number;
  landingPageViews: number;
  /** Spend per landing page view, null when there were none. */
  costPerLandingPageViewCents: number | null;
  from: string | null;
  to: string | null;
};

const int = (v: string | undefined) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? Math.round(n) : 0;
};

export function parseInsightRow(r: MetaInsightRow): MetaCampaignStats {
  const spendCents = Math.round(Number(r.spend ?? 0) * 100) || 0;
  const lpv = int(r.actions?.find((a) => a.action_type === "landing_page_view")?.value);
  return {
    id: r.campaign_id ?? null,
    name: r.campaign_name ?? "All campaigns",
    spendCents,
    impressions: int(r.impressions),
    reach: int(r.reach),
    linkClicks: int(r.inline_link_clicks ?? r.clicks),
    landingPageViews: lpv,
    costPerLandingPageViewCents: lpv > 0 ? Math.round(spendCents / lpv) : null,
    from: r.date_start ?? null,
    to: r.date_stop ?? null,
  };
}

/** Spend per sign-up attributed to Facebook/Instagram, null without sign-ups. */
export function costPerSignupCents(spendCents: number, signups: number): number | null {
  return signups > 0 ? Math.round(spendCents / signups) : null;
}

/** Sources Meta ads arrive with (utm_source). */
export const META_SOURCES = ["facebook", "instagram", "fb", "ig", "meta"] as const;
