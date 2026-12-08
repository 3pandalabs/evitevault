"use client";

import { useEffect } from "react";
import { isInAndroidApp } from "@/lib/appPayments";

/**
 * Runs Android-app detection on the first page of every visit, so the answer
 * (from ?source=twa or the TWA launch referrer) is remembered for the session
 * before in-app navigation drops both. Renders nothing. See lib/appPayments.ts.
 */
export function AppSourceMarker() {
  useEffect(() => {
    isInAndroidApp();
  }, []);
  return null;
}
