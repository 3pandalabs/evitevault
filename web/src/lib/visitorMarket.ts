"use client";

import { useSyncExternalStore } from "react";
import { useMe } from "@/app/dashboard/me-context";
import { marketFromTimeZone } from "./timeZoneMarket";

// The market a page should order occasions for. A signed-in account's own
// market (/auth/me) always wins; for a signed-out visitor (the /try and /new
// pages) we guess India from the device's timezone, so Indian occasions come
// first there too. Display order only: nothing is gated on this guess, the
// API decides what an account may buy from users.market.

const noop = () => () => {};
function deviceMarket(): "IN" | "US" {
  try {
    return marketFromTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return "US";
  }
}

/** The account's market, or the signed-out visitor's guessed one. */
export function useMarket(): string | undefined {
  const me = useMe();
  // Server render (and hydration) use undefined, so the first paint matches.
  const guess = useSyncExternalStore(noop, deviceMarket, () => undefined);
  return me?.features?.market ?? me?.market ?? guess;
}
