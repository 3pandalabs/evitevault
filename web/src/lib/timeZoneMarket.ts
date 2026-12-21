// A signed-out visitor's market, guessed from the device timezone (see
// visitorMarket.ts). Pure, so it can be tested without React.

const INDIA_ZONES = new Set(["Asia/Kolkata", "Asia/Calcutta"]);

/** "IN" for a device set to Indian time, else "US". */
export function marketFromTimeZone(tz: string | undefined | null): "IN" | "US" {
  return tz && INDIA_ZONES.has(tz) ? "IN" : "US";
}
