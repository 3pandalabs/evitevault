import { featureMode, type FeatureViewer } from "../videoInvites/policy.js";
import type { DeliveryMode, PrintProviderName } from "./providers/types.js";

// Which print provider fulfils an order (pure; env passed in).
//
//   US + mail_to_guests -> lob     (6x9 postcard to each guest)
//   US + ship_to_host   -> gelato  (box of 5x7 cards to the host)
//
// Gates, in order: the country's feature flag (PRINT_US = on | admins | off,
// default off, the same shape as VIDEO_INVITES), then the provider's own
// switch (PRINT_PROVIDER_LOB / PRINT_PROVIDER_GELATO = on | off, default off,
// so a provider is only used once its keys are in place). US only: India is
// out for now (infra/plans/printed-cards.md).

const ROUTES: Record<string, Partial<Record<DeliveryMode, PrintProviderName>>> = {
  US: { mail_to_guests: "lob", ship_to_host: "gelato" },
};

const COUNTRY_FLAG: Record<string, string> = { US: "PRINT_US" };

const PROVIDER_FLAG: Record<PrintProviderName, string> = {
  lob: "PRINT_PROVIDER_LOB",
  gelato: "PRINT_PROVIDER_GELATO",
};

export type SelectResult =
  | { ok: true; provider: PrintProviderName }
  | { ok: false; reason: "unsupported_country" | "unsupported_mode" | "feature_off" | "provider_off" };

export function providerEnabled(name: PrintProviderName, env: Record<string, string | undefined>): boolean {
  return (env[PROVIDER_FLAG[name]] ?? "").trim().toLowerCase() === "on";
}

/** Whether printing is visible to this viewer in this country at all. */
export function printVisibleTo(country: string, viewer: FeatureViewer, env: Record<string, string | undefined>): boolean {
  const flag = COUNTRY_FLAG[country.trim().toUpperCase()];
  if (!flag) return false;
  const mode = featureMode(env[flag]);
  if (mode === "on") return true;
  if (mode === "admins") return viewer.realAdmin || viewer.adminTestHost;
  return false;
}

export function selectProvider(args: {
  country: string;
  deliveryMode: DeliveryMode;
  viewer: FeatureViewer;
  env?: Record<string, string | undefined>;
}): SelectResult {
  const env = args.env ?? process.env;
  const country = args.country.trim().toUpperCase();
  const routes = ROUTES[country];
  if (!routes) return { ok: false, reason: "unsupported_country" };
  const provider = routes[args.deliveryMode];
  if (!provider) return { ok: false, reason: "unsupported_mode" };
  if (!printVisibleTo(country, args.viewer, env)) return { ok: false, reason: "feature_off" };
  if (!providerEnabled(provider, env)) return { ok: false, reason: "provider_off" };
  return { ok: true, provider };
}

export type SelectManyResult =
  | { ok: true; providers: Partial<Record<DeliveryMode, PrintProviderName>> }
  | { ok: false; mode: DeliveryMode; reason: Extract<SelectResult, { ok: false }>["reason"] | "no_parts" };

/**
 * A mixed order (postcards + cards to hand out) needs a provider for EACH of
 * its parts, through the same gates as one mode. The first part that can't be
 * served decides the answer, so the host never pays for half an order.
 */
export function selectProviders(args: {
  country: string;
  modes: readonly DeliveryMode[];
  viewer: FeatureViewer;
  env?: Record<string, string | undefined>;
}): SelectManyResult {
  if (args.modes.length === 0) return { ok: false, mode: "mail_to_guests", reason: "no_parts" };
  const providers: Partial<Record<DeliveryMode, PrintProviderName>> = {};
  for (const mode of args.modes) {
    const r = selectProvider({ country: args.country, deliveryMode: mode, viewer: args.viewer, env: args.env });
    if (!r.ok) return { ok: false, mode, reason: r.reason };
    providers[mode] = r.provider;
  }
  return { ok: true, providers };
}
