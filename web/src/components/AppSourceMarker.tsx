"use client";

import { useEffect } from "react";
import { isInAndroidApp } from "@/lib/appPayments";
import { captureUtm } from "@/lib/attribution";

/**
 * Runs Android-app detection on the first page of every visit, so the answer
 * (from ?source=twa or the TWA launch referrer) is remembered for the session
 * before in-app navigation drops both. Also remembers the first visit's
 * utm_* tags for sign-up attribution (lib/attribution.ts). Renders nothing.
 */
export function AppSourceMarker() {
  useEffect(() => {
    isInAndroidApp();
    captureUtm();
  }, []);
  return null;
}
