"use client";

import { BookUser, CircleUserRound, House, Send } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { clearTokens, getTokens } from "@/lib/api/host";
import { WordmarkName, WordmarkTag } from "@/components/Wordmark";
import { geistSans } from "@/lib/fonts";
import { cn } from "@/lib/utils";
import { AdminBar } from "./admin-bar";
import { CreateMenu } from "./create-menu";
import { MeProvider, useMe } from "./me-context";
import { HEADER_BG, HUES, INK, KIND_HUE, type Hue } from "./palette";
import { StudioBackdrop } from "./studio";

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
      {/* Party studio: a pastel sunset with drifting confetti behind
          everything (StudioBackdrop), a white poster-top header with an ink
          rule, and content as ink-outlined sticker cards straight on the
          colour. All colour comes from ./palette.ts. */}
      <div className={cn("relative isolate flex min-h-screen flex-col text-zinc-900", geistSans.className)}>
        <StudioBackdrop />
        <header className={cn("sticky top-0 z-30", HEADER_BG)}>
          <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
            <span className="inline-flex shrink-0 items-center">
              <Link href="/dashboard" className="inline-flex min-h-11 items-center text-lg font-semibold">
                <WordmarkName />
              </Link>
              <span className="hidden sm:inline md:hidden xl:inline">
                <WordmarkTag />
              </span>
            </span>
            {/* Four tabs since 2026-12-08: Home, Quick share, Create (menu), Contacts. */}
            <DashboardNav className="ml-2 hidden md:flex" />
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <AccountLink />
              <button
                type="button"
                onClick={() => {
                  clearTokens();
                  router.replace("/login");
                }}
                className="min-h-11 whitespace-nowrap rounded-full px-3 text-sm font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
              >
                Sign out
              </button>
            </div>
          </div>
          {/* Phones: the section nav gets its own row; it scrolls sideways
              rather than pushing the page wide once it outgrows 360px. */}
          <div className="border-t border-zinc-200 md:hidden">
            <DashboardNav className="mx-auto flex max-w-6xl overflow-x-auto px-2 [-ms-overflow-style:none] [scrollbar-width:none]" />
          </div>
        </header>
        {/* Admin tools: test-mode / test-host banners and the Admin link. */}
        <AdminBar />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-10">
          {children}
        </main>
      </div>
    </MeProvider>
  );
}

// Anil, 2026-12-08: Home, Quick share, Create, Contacts. Create is a menu
// (create-menu.tsx) holding the three "new" flows and the lists that used to
// be tabs (Invitations, Greetings, Videos); Account moved next to Sign out.
const NAV: { href: string; label: string; icon: typeof House; hue: Hue; match: string[]; printOnly?: boolean }[] = [
  { href: "/dashboard", label: "Home", icon: House, hue: KIND_HUE.invitation, match: ["/dashboard"] },
  { href: "/dashboard/quick", label: "Quick share", icon: Send, hue: "emerald", match: ["/dashboard/quick"] },
  // Holiday cards: the address book, only while printing is on for the account (PRINT_US).
  { href: "/dashboard/contacts", label: "Contacts", icon: BookUser, hue: KIND_HUE.greeting, match: ["/dashboard/contacts"], printOnly: true },
];

function AccountLink() {
  const pathname = usePathname() ?? "";
  const on = pathname === "/dashboard/account" || pathname.startsWith("/dashboard/account/");
  return (
    <Link
      href="/dashboard/account"
      aria-label="Account"
      aria-current={on ? "page" : undefined}
      className={cn(
        "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-semibold transition-colors lg:px-3",
        on ? "bg-zinc-100 text-zinc-900" : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900",
      )}
    >
      <CircleUserRound className={cn("size-5", HUES[KIND_HUE.account].icon)} aria-hidden />
      <span className="hidden lg:inline">Account</span>
    </Link>
  );
}

function DashboardNav({ className }: { className?: string }) {
  const pathname = usePathname() ?? "";
  const me = useMe();
  const printCards = Boolean(me?.features?.printCards);
  const active = (match: string[]) =>
    match.some((m) =>
      m === "/dashboard" ? pathname === "/dashboard" : pathname === m || pathname.startsWith(`${m}/`),
    );
  return (
    <nav aria-label="Sections" className={cn("items-center gap-1", className)}>
      {NAV.filter((n) => !n.printOnly || printCards).flatMap((n) => {
        const on = active(n.match);
        const h = HUES[n.hue];
        const link = (
          <Link
            key={n.href}
            href={n.href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "my-1 inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border-2 md:my-0 px-3 text-sm font-semibold transition-colors",
              on ? cn(INK.border, h.sticker, INK.shadowSm) : "border-transparent text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900",
            )}
          >
            <n.icon className={cn("size-4", on ? "text-zinc-900" : h.icon)} aria-hidden />
            {n.label}
          </Link>
        );
        return n.href === "/dashboard/quick" ? [link, <CreateMenu key="create" />] : [link];
      })}
    </nav>
  );
}
