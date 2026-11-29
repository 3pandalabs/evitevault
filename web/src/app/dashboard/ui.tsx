import { ArrowLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { HUES, RSVP_HUE, RSVP_LABEL, type Hue, type RsvpStatus } from "./palette";

// Shared building blocks for the signed-in pages, so every page has the same
// header, panel, empty state and stat tile. COLOURFUL BUT TIDY: white cards
// with dark zinc text on a faint tinted page, and colour carried by small
// things (icon tiles, pills, tab icons, tinted "new" cards), all from the one
// palette in ./palette.ts. No blurred blobs, no ad-hoc colours.

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center gap-1.5 text-sm text-zinc-500 transition-colors hover:text-zinc-900"
    >
      <ArrowLeft className="size-4" />
      {children}
    </Link>
  );
}

export function PageHeader({
  back,
  eyebrow,
  title,
  description,
  actions,
  children,
}: {
  back?: { href: string; label: string };
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-8">
      {back ? <BackLink href={back.href}>{back.label}</BackLink> : null}
      <div className={cn("flex flex-wrap items-end justify-between gap-4", back && "mt-4")}>
        <div className="min-w-0">
          {eyebrow ? (
            <p className="text-xs font-medium text-zinc-500">{eyebrow}</p>
          ) : null}
          <h1 className="mt-1 bg-gradient-to-r from-violet-700 via-fuchsia-600 to-rose-600 bg-clip-text text-3xl font-bold tracking-tight text-transparent sm:text-4xl">{title}</h1>
          {description ? <p className="mt-1.5 max-w-2xl text-sm leading-6 text-zinc-600">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </header>
  );
}

/** A titled white panel. Use for every block of a page so they line up. */
export function Panel({
  title,
  icon: Icon,
  hue = "violet",
  description,
  actions,
  className,
  tone = "default",
  children,
}: {
  title?: React.ReactNode;
  icon?: LucideIcon;
  hue?: Hue;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  tone?: "default" | "danger";
  children?: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border bg-white p-5 shadow-sm shadow-zinc-900/[0.03] sm:p-6 max-sm:[&_button]:min-h-11",
        tone === "danger" ? "border-red-200" : "border-zinc-200",
        className,
      )}
    >
      {title ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              className={cn(
                "flex items-center gap-2 text-base font-semibold",
                tone === "danger" ? "text-red-900" : "text-zinc-900",
              )}
            >
              {Icon ? (
                <span
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-lg",
                    tone === "danger" ? "bg-red-600 text-white" : HUES[hue].tile,
                  )}
                >
                  <Icon className="size-4" aria-hidden />
                </span>
              ) : null}
              {title}
            </h2>
            {description ? <p className="mt-1 text-sm text-zinc-500">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  hue = "violet",
  title,
  body,
  action,
}: {
  icon?: LucideIcon;
  hue?: Hue;
  title: string;
  body?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-zinc-300 bg-white px-6 py-10 text-center">
      {Icon ? (
        <span className={cn("mx-auto mb-3 flex size-11 items-center justify-center rounded-xl", HUES[hue].tile)}>
          <Icon className="size-5" />
        </span>
      ) : null}
      <p className="font-medium text-zinc-900">{title}</p>
      {body ? <p className="mx-auto mt-1 max-w-md text-sm text-zinc-500">{body}</p> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function StatTile({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "default" | "good" | "warn";
}) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4">
      <p className="text-[11px] font-medium tracking-wide text-zinc-500 uppercase">{label}</p>
      <p
        className={cn(
          "mt-1 text-2xl font-semibold tabular-nums",
          tone === "good" ? "text-emerald-700" : tone === "warn" ? "text-amber-700" : "text-zinc-900",
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-zinc-500">{hint}</p> : null}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  published: HUES.emerald.pill,
  draft: HUES.amber.pill,
  cancelled: "bg-red-100 text-red-800",
  archived: "bg-zinc-100 text-zinc-600",
  past: "bg-zinc-100 text-zinc-600",
};

const STATUS_LABELS: Record<string, string> = {
  published: "Live",
  draft: "Draft",
  cancelled: "Cancelled",
  archived: "Archived",
  past: "Ended",
};

/** Event status as a pill. `past` is derived (a published event whose day is over). */
export function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
        STATUS_STYLES[status] ?? STATUS_STYLES.archived,
      )}
    >
      {status === "published" ? <span className={cn("size-1.5 rounded-full", HUES.emerald.dot)} /> : null}
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function PageSpinner() {
  return (
    <div className="flex justify-center py-16">
      <Loader2 className="size-5 animate-spin text-zinc-400" />
    </div>
  );
}

/** Pill-style segmented choice (filters, tabs). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  hue = "violet",
}: {
  value: T;
  /** An option's own `hue` (e.g. an RSVP state) overrides the group's. */
  options: { value: T; label: string; count?: number; hue?: Hue }[];
  onChange: (v: T) => void;
  label: string;
  hue?: Hue;
}) {
  return (
    <div role="tablist" aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {options.map((o) => {
        const active = o.value === value;
        const h = HUES[o.hue ?? hue];
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors",
              active
                ? cn("border-transparent", h.solid)
                : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:text-zinc-900",
            )}
          >
            {o.hue && !active ? <span className={cn("size-2 rounded-full", h.dot)} aria-hidden /> : null}
            {o.label}
            {o.count !== undefined ? (
              <span
                className={cn(
                  "rounded-full px-1.5 text-xs tabular-nums",
                  active ? "bg-white/20 text-white" : "bg-zinc-100 text-zinc-600",
                )}
              >
                {o.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** A guest's reply as a soft coloured chip (going green, maybe amber, ...). */
export function RsvpChip({ status, className }: { status: RsvpStatus; className?: string }) {
  const h = HUES[RSVP_HUE[status]];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        h.pill,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", h.dot)} aria-hidden />
      {RSVP_LABEL[status]}
    </span>
  );
}
