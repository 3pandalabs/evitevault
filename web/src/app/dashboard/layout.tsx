"use client";

import { CircleUserRound, House, Mail } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { clearTokens, getTokens } from "@/lib/api/host";
import { WordmarkName, WordmarkTag } from "@/components/Wordmark";
import { geistSans } from "@/lib/fonts";
import { cn } from "@/lib/utils";
import { AdminBar } from "./admin-bar";
import { CreateMenu } from "./create-menu";
import { MeProvider } from "./me-context";
import { HEADER_BG, HUES, KIND_HUE, PAGE_BG, type Hue } from "./palette";

// localStorage is an external store, so it is read with useSyncExternalStore
// rather than copied into state inside an effect. Two things fall out of that
// for free: the server snapshot is always "signed out", so prerender and
// hydration agree, and signing out in one tab redirects the others, because the
// `storage` event is a real subscription rather than a one-shot read on mount.
function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();

  // null = not known yet. The server snapshot (also used for the hydration
  // render on the client) can't see localStorage, so it must not claim
  // "signed out": effects from the hydration render run with that value, and
  // redirecting on it bounced every signed-in reload of /dashboard to /login
  // before the real client snapshot arrived on the next render.
  const signedIn = useSyncExternalStore<boolean | null>(
    subscribe,
    () => getTokens().access !== null,
    () => null,
  );

  // A gate on what renders, NOT a security boundary. Every dashboard request
  // carries a bearer token the API validates with requireAuth — that is what
  // actually protects the data. See CLAUDE.md for why there's no middleware.
  useEffect(() => {
    if (signedIn === false) router.replace("/login");
  }, [signedIn, router]);

  if (!signedIn) return null;

  return (
    <MeProvider>
      {/* Colourful but tidy: a bold drifting colour mesh (.rv-mesh), a frosted
          glass header, solid white cards. All colour comes from ./palette.ts; no
          blurred blobs (that was the "too festive" look). */}
      <div className={cn("flex min-h-screen flex-col text-zinc-900", PAGE_BG, geistSans.className)}>
        <header className={cn("sticky top-0 z-30 border-b border-white/60", HEADER_BG)}>
          <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
            <span className="inline-flex shrink-0 items-center">
              <Link href="/dashboard" className="inline-flex min-h-11 items-center text-lg font-semibold">
                <WordmarkName />
              </Link>
              <span className="hidden sm:inline">
                <WordmarkTag />
              </span>
            </span>
            <DashboardNav className="ml-4 hidden md:flex" />
            <div className="ml-auto flex items-center gap-1">
              <CreateMenu />
              <button
                type="button"
                onClick={() => {
                  clearTokens();
                  router.replace("/login");
                }}
                className="min-h-11 rounded-full px-3 text-sm font-medium text-zinc-700 transition-colors hover:bg-white/70 hover:text-zinc-900"
              >
                Sign out
              </button>
            </div>
          </div>
          {/* Phones: the section nav gets its own row. */}
          <div className="border-t border-white/70 md:hidden">
            <DashboardNav className="mx-auto flex max-w-6xl px-2" />
          </div>
        </header>
        {/* Admin tools: test-mode / test-host banners and the Admin link. */}
        <AdminBar />
        <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-6 sm:px-4 sm:py-10">
          {/* Frosted sheet over the colour mesh: the colour shows round and
              through it, headings and summary text stay readable. */}
          <div className="rounded-3xl bg-white/50 p-4 shadow-xl shadow-violet-500/10 ring-1 ring-white/70 backdrop-blur-md sm:p-8">{children}</div>
        </main>
      </div>
    </MeProvider>
  );
}

const NAV: { href: string; label: string; icon: typeof House; hue: Hue; match: string[] }[] = [
  { href: "/dashboard", label: "Home", icon: House, hue: KIND_HUE.invitation, match: ["/dashboard", "/dashboard/events"] },
  { href: "/dashboard/greetings", label: "Greetings", icon: Mail, hue: KIND_HUE.greeting, match: ["/dashboard/greetings"] },
  { href: "/dashboard/account", label: "Account", icon: CircleUserRound, hue: KIND_HUE.account, match: ["/dashboard/account"] },
];

function DashboardNav({ className }: { className?: string }) {
  const pathname = usePathname() ?? "";
  const active = (match: string[]) =>
    match.some((m) =>
      m === "/dashboard" ? pathname === "/dashboard" : pathname === m || pathname.startsWith(`${m}/`),
    );
  return (
    <nav aria-label="Sections" className={cn("items-center gap-1", className)}>
      {NAV.map((n) => {
        const on = active(n.match);
        const h = HUES[n.hue];
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm font-medium transition-colors",
              on ? cn(h.border, "text-zinc-900") : "border-transparent text-zinc-700 hover:text-zinc-900",
            )}
          >
            <n.icon className={cn("size-4", h.icon)} aria-hidden />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
