import { adminStanding } from "../testMode/index.js";
import { printVisibleTo, selectProvider, selectProviders } from "./select.js";
import { createGelatoProvider } from "./providers/gelato.js";
import { createLobProvider } from "./providers/lob.js";
import type { DeliveryMode, PrintProviderName } from "./providers/types.js";

// Printed cards: who sees them, computed on the SERVER from PRINT_US and the
// database role (never the JWT), the same way as VIDEO_INVITES. US only.

export const PRINT_COUNTRY = "US";

export async function printVisible(userId: string, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  const flag = (env.PRINT_US ?? "").trim().toLowerCase();
  if (flag !== "on" && flag !== "admins") return false;
  if (flag === "on") return true;
  return printVisibleTo(PRINT_COUNTRY, await adminStanding(userId), env);
}

/** Provider for a mode, for a viewer already known to see printing. */
export async function providerFor(userId: string, mode: DeliveryMode) {
  return selectProvider({ country: PRINT_COUNTRY, deliveryMode: mode, viewer: await adminStanding(userId) });
}

let lob: ReturnType<typeof createLobProvider> | null = null;
let gelato: ReturnType<typeof createGelatoProvider> | null = null;

export function lobProvider() {
  return (lob ??= createLobProvider());
}
export function gelatoProvider() {
  return (gelato ??= createGelatoProvider());
}
export function providerByName(name: PrintProviderName) {
  return name === "lob" ? lobProvider() : gelatoProvider();
}

/** Providers for every part of a mixed order (selectProviders). */
export async function providersFor(userId: string, modes: readonly DeliveryMode[]) {
  return selectProviders({ country: PRINT_COUNTRY, modes, viewer: await adminStanding(userId) });
}
