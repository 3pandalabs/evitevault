"use client";

import { History, Loader2, Lock, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { WordmarkName } from "@/components/Wordmark";
import { getTokens } from "@/lib/api/host";
import { markDraftSeen, restoredDraftSavedAt, setPendingTry, startOverDraft, type TryKind } from "@/lib/tryDraft";
import { cn } from "@/lib/utils";
import { HUES, STICKER } from "../dashboard/palette";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/**
 * null until the client knows (the server can't see localStorage), then
 * whether a host token is present. Same pattern as the dashboard layout.
 */
export function useSignedIn(): boolean | null {
  return useSyncExternalStore<boolean | null>(
    subscribe,
    () => getTokens().access !== null,
    () => null,
  );
}

/**
 * Renders the signed-out editor only for signed-out visitors. A signed-in
 * host has no use for a watermarked copy of their own studio: they go to the
 * real editor instead. Nothing renders until the token check is known, so
 * children may read localStorage while rendering.
 */
export function SignedOutOnly({
  signedInHref,
  ssr = false,
  children,
}: {
  signedInHref: string;
  /** Also render before the token check (server HTML for crawlers). Only for
   *  children that don't touch browser storage while rendering. */
  ssr?: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const signedIn = useSignedIn();
  useEffect(() => {
    if (signedIn === true) router.replace(signedInHref);
  }, [signedIn, signedInHref, router]);
  return signedIn === false || (ssr && signedIn === null) ? <>{children}</> : null;
}

/**
 * The sign-up gate: Download, Share, Send and Save on a /try editor open this
 * instead of exporting anything. Both buttons remember which draft to replay
 * (lib/tryDraft), so after sign-up or login the host lands back in the same
 * design, saved to their account and without the watermark.
 */
export function useSignUpGate(kind: TryKind) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const modal = open ? <SignUpModal kind={kind} onClose={() => setOpen(false)} /> : null;
  return { show, modal };
}

function SignUpModal({ kind, onClose }: { kind: TryKind; onClose: () => void }) {
  const router = useRouter();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function go(mode: "register" | "login") {
    setPendingTry(kind);
    router.push(mode === "register" ? "/login?mode=register" : "/login?mode=login");
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-zinc-900/50 p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="try-gate-title"
        className={cn(STICKER, "relative w-full max-w-sm p-6 text-zinc-900 shadow-xl")}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Keep editing"
          className="absolute top-2 right-2 inline-flex size-11 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
        >
          <X className="size-5" />
        </button>
        <span className={cn("inline-flex size-10 items-center justify-center rounded-full", HUES.violet.tile)}>
          <Lock className="size-5" aria-hidden />
        </span>
        <h2 id="try-gate-title" className="mt-3 text-xl font-bold">
          Sign up free to download &amp; send
        </h2>
        <p className="mt-2 text-sm text-zinc-700">
          Your design is saved. Create your free account and it&apos;s waiting for you, without the
          preview mark, ready to download, share or email.
        </p>
        <button
          type="button"
          autoFocus
          onClick={() => go("register")}
          className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-gradient-to-r from-violet-600 to-rose-600 px-5 text-sm font-bold text-white hover:opacity-90"
        >
          Sign up free
        </button>
        <button
          type="button"
          onClick={() => go("login")}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-full border border-zinc-300 bg-white px-5 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
        >
          I have an account: log in
        </button>
        <p className="mt-3 text-center text-xs text-zinc-500">It&apos;s free. No credit card needed.</p>
      </div>
    </div>
  );
}

/** The light header every /try page shares: wordmark, Log in, Sign up free.
 *  On an editor (`kind`), both links carry its draft through sign-up too. */
export function TryHeader({ kind }: { kind?: TryKind }) {
  const remember = () => {
    if (kind) setPendingTry(kind);
  };
  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
        <Link href="/" className="inline-flex min-h-11 items-center text-lg font-semibold text-zinc-900">
          <WordmarkName />
        </Link>
        <span className="hidden rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 sm:inline">
          Try it free, no sign-up
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Link
            href="/login?mode=login"
            onClick={remember}
            className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
          >
            Log in
          </Link>
          <Link
            href="/login?mode=register"
            onClick={remember}
            className="inline-flex min-h-11 items-center rounded-full bg-violet-600 px-4 text-sm font-bold text-white hover:bg-violet-700"
          >
            Sign up free
          </Link>
        </div>
      </div>
    </header>
  );
}

/**
 * "Continuing your saved draft from <date>" + Start over, for a draft an
 * EARLIER visit left in this browser (lib/tryDraft restoredDraftSavedAt).
 * Renders nothing otherwise. Must mount before the editor writes the draft:
 * the check runs once, in the state initialiser. Start over deletes the draft
 * and reloads `resetHref` with the editor on its defaults.
 */
export function SavedDraftNotice({ kind, resetHref, className }: { kind: TryKind; resetHref?: string; className?: string }) {
  const [savedAt] = useState(() => restoredDraftSavedAt(kind));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (savedAt !== null) markDraftSeen(kind);
  }, [kind, savedAt]);
  if (savedAt === null) return null;
  const when = new Date(savedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-zinc-900",
        className,
      )}
    >
      <History className="size-4 shrink-0 text-amber-700" aria-hidden />
      <span className="min-w-0 flex-1">Continuing your saved draft from {when}.</span>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await startOverDraft(kind);
          window.location.assign(resetHref ?? window.location.pathname + window.location.search);
        }}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-zinc-300 bg-white px-4 font-semibold text-zinc-900 hover:bg-zinc-50 disabled:opacity-60"
      >
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
        Start over
      </button>
    </div>
  );
}
