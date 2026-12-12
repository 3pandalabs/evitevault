import { mailerConfigured, sendMail } from "../mailer.js";
import { newUserAlertTo } from "../newUserAlert.js";
import { gelatoPaymentProblems, lobFundingHolds, newIssues, type FundingIssue, type GelatoOrderLite, type LobPieceLite } from "./fundingPolicy.js";
import { GELATO_API } from "./providers/gelato.js";
import { requestJson } from "./providers/http.js";
import { LOB_API } from "./providers/lob.js";

// Printer accounts check (PRINTING.md "Paying the printers"): live mail held
// because a printer hasn't been paid. Shown on the admin page (GET
// /admin/print/funding) and emailed hourly to PRINT_ALERT_EMAIL by the print
// job, once per held piece/order. Rules in fundingPolicy.ts.

export type ProviderFunding = { configured: boolean; ok: boolean; issues: FundingIssue[]; error: string | null };
export type FundingReport = { checkedAt: string; lob: ProviderFunding; gelato: ProviderFunding };

const CACHE_MS = 5 * 60 * 1000;
let cache: { at: number; report: FundingReport } | null = null;

async function checkLob(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch): Promise<ProviderFunding> {
  const key = env.LOB_API_KEY_LIVE;
  if (!key) return { configured: false, ok: true, issues: [], error: null };
  try {
    const r = await requestJson<{ data?: LobPieceLite[] }>("lob", fetchImpl, `${LOB_API}/postcards?limit=100`, {
      method: "GET",
      headers: { authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`, accept: "application/json" },
    });
    const issues = lobFundingHolds(r.data ?? []);
    return { configured: true, ok: issues.length === 0, issues, error: null };
  } catch (err) {
    return { configured: true, ok: false, issues: [], error: err instanceof Error ? err.message : String(err) };
  }
}

async function checkGelato(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch): Promise<ProviderFunding> {
  const key = env.GELATO_API_KEY;
  if (!key) return { configured: false, ok: true, issues: [], error: null };
  try {
    const r = await requestJson<{ orders?: GelatoOrderLite[] }>("gelato", fetchImpl, `${GELATO_API}/orders:search`, {
      method: "POST",
      headers: { "x-api-key": key, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ limit: 50 }),
    });
    const issues = gelatoPaymentProblems(r.orders ?? [], new Date());
    return { configured: true, ok: issues.length === 0, issues, error: null };
  } catch (err) {
    return { configured: true, ok: false, issues: [], error: err instanceof Error ? err.message : String(err) };
  }
}

export async function printFundingReport(opts: { fresh?: boolean; env?: NodeJS.ProcessEnv; fetch?: typeof fetch } = {}): Promise<FundingReport> {
  if (!opts.fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.report;
  const env = opts.env ?? process.env;
  const f = opts.fetch ?? fetch;
  const [lob, gelato] = await Promise.all([checkLob(env, f), checkGelato(env, f)]);
  const report = { checkedAt: new Date().toISOString(), lob, gelato };
  cache = { at: Date.now(), report };
  return report;
}

const alerted = new Set<string>();

/** Hourly from the print job: emails ops about pieces/orders newly held for payment. Never throws. */
export async function alertOnFundingHolds(log: (m: string) => void): Promise<void> {
  try {
    const r = await printFundingReport({ fresh: true });
    const all = [
      ...r.lob.issues.map((i) => ({ provider: "lob", ...i })),
      ...r.gelato.issues.map((i) => ({ provider: "gelato", ...i })),
    ];
    const fresh = newIssues(all, alerted);
    if (!fresh.length) return;
    log(`PRINT MAIL HELD FOR PAYMENT: ${fresh.join(", ")}`);
    const to = process.env.PRINT_ALERT_EMAIL?.trim() || newUserAlertTo();
    if (!to || !mailerConfigured()) return;
    const lines = all
      .filter((i) => fresh.includes(`${i.provider}:${i.id}`))
      .map((i) => `${i.provider === "lob" ? "Lob" : "Gelato"} ${i.id}${i.orderId ? ` (order ${i.orderId})` : ""}: ${i.detail}`);
    const why = [
      r.lob.issues.length ? "Lob: add Lob Credits (dashboard.lob.com, Settings > Billing) and turn on auto-reload." : null,
      r.gelato.issues.length ? "Gelato: add a payment method or top up the USD wallet (dashboard.gelato.com, Billing > Payment)." : null,
    ].filter(Boolean);
    await sendMail(
      [
        {
          to,
          subject: "RsvpVault PRINT MAIL HELD: printer account needs funds",
          text: `Customers' paid cards are waiting at the printer because we haven't paid it.\n\n${why.join("\n")}\n\n${lines.join("\n")}\n`,
          html: `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1f2937"><p><b>Customers' paid cards are waiting at the printer because we haven't paid it.</b></p><p>${why.join("<br>")}</p><ul>${lines.map((l) => `<li>${l.replace(/[<>&]/g, "")}</li>`).join("")}</ul></div>`,
        },
      ],
      log,
    );
  } catch (err) {
    log(`print funding check failed: ${String(err)}`);
  }
}
