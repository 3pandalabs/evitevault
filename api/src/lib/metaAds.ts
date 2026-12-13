import { parseInsightRow, type MetaCampaignStats, type MetaInsightRow } from "./metaAdsPolicy.js";

// Meta ads stats for the admin "Marketing" card, read-only: Marketing API
// insights for our ad account (lifetime, per campaign). Optional:
//   META_AD_ACCOUNT_ID    digits only, e.g. 3124496937948848 ("RsvpVault Ads")
//   META_ADS_ACCESS_TOKEN a system-user token with ads_read on that account
// Unset = the card shows sign-ups by source only. Cached 15 minutes.

const GRAPH = "https://graph.facebook.com/v21.0";
const CACHE_MS = 15 * 60 * 1000;

export type MetaAdsReport =
  | { configured: false }
  | { configured: true; accountId: string; campaigns: MetaCampaignStats[]; error: string | null; checkedAt: string };

let cache: { at: number; report: MetaAdsReport } | null = null;

export async function metaAdsReport(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): Promise<MetaAdsReport> {
  const accountId = (env.META_AD_ACCOUNT_ID ?? "").trim();
  const token = (env.META_ADS_ACCESS_TOKEN ?? "").trim();
  if (!/^\d+$/.test(accountId) || !token) return { configured: false };
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.report;
  const checkedAt = new Date().toISOString();
  let report: MetaAdsReport;
  try {
    const url = new URL(`${GRAPH}/act_${accountId}/insights`);
    url.searchParams.set("level", "campaign");
    url.searchParams.set("date_preset", "maximum");
    url.searchParams.set("fields", "campaign_id,campaign_name,spend,impressions,reach,clicks,inline_link_clicks,actions");
    url.searchParams.set("limit", "50");
    const res = await fetchImpl(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
    const body = (await res.json().catch(() => ({}))) as { data?: MetaInsightRow[]; error?: { message?: string } };
    if (!res.ok) throw new Error(body.error?.message ?? `HTTP ${res.status}`);
    report = { configured: true, accountId, campaigns: (body.data ?? []).map(parseInsightRow), error: null, checkedAt };
  } catch (err) {
    // Never the token in the message: the Graph error text doesn't carry it.
    report = { configured: true, accountId, campaigns: [], error: err instanceof Error ? err.message.slice(0, 200) : "failed", checkedAt };
  }
  cache = { at: Date.now(), report };
  return report;
}
