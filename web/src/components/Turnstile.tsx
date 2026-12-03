"use client";

import Script from "next/script";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

// PUBLIC sitekey, inlined at build time (see web/.env.production). When unset —
// e.g. local dev without the var — the widget renders nothing and forms submit
// with no token; the API skips verification when its own TURNSTILE_SECRET is
// also unset, so the flow still works end to end.
export const TURNSTILE_SITEKEY = process.env.NEXT_PUBLIC_TURNSTILE_SITEKEY ?? "";

// The subset of the Turnstile JS API we use (loaded from Cloudflare's script).
type TurnstileApi = {
  render: (
    el: HTMLElement,
    opts: {
      sitekey: string;
      action?: string;
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    },
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export type TurnstileHandle = {
  /** Clear the current token and ask Turnstile for a fresh challenge. */
  reset: () => void;
};

/**
 * A single Turnstile widget, rendered explicitly (render=explicit on the
 * script URL disables Cloudflare's implicit auto-render, so this never
 * double-renders even when two widgets share a page). Reports the token through
 * `onToken` (null while absent/expired) and exposes `reset()` via a ref.
 *
 * Renders nothing when no sitekey is configured.
 */
export const Turnstile = forwardRef<
  TurnstileHandle,
  { action: string; onToken: (token: string | null) => void }
>(function Turnstile({ action, onToken }, ref) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  // Kept in a ref so the render effect doesn't depend on the callback identity.
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  useImperativeHandle(
    ref,
    () => ({
      reset() {
        if (widgetId.current && window.turnstile) {
          window.turnstile.reset(widgetId.current);
          onTokenRef.current(null);
        }
      },
    }),
    [],
  );

  useEffect(() => {
    if (!TURNSTILE_SITEKEY) return;
    let cancelled = false;

    // The Cloudflare script may not have loaded yet when this mounts; poll
    // briefly until window.turnstile appears, then render once.
    function tryRender() {
      if (cancelled || widgetId.current !== null) return;
      if (!containerRef.current || !window.turnstile) {
        window.setTimeout(tryRender, 150);
        return;
      }
      widgetId.current = window.turnstile.render(containerRef.current, {
        sitekey: TURNSTILE_SITEKEY,
        action,
        callback: (token: string) => onTokenRef.current(token),
        "expired-callback": () => onTokenRef.current(null),
        "error-callback": () => onTokenRef.current(null),
      });
    }
    tryRender();

    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetId.current);
        } catch {
          // Widget already gone — nothing to clean up.
        }
        widgetId.current = null;
      }
    };
  }, [action]);

  if (!TURNSTILE_SITEKEY) return null;

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
      />
      <div ref={containerRef} className="cf-turnstile" />
    </>
  );
});
