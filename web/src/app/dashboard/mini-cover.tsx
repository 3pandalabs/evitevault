"use client";

import { CoverArt } from "@/lib/coverArt";
import { fontStack, googleFontsHrefFor } from "@/lib/fontStacks";
import { cn } from "@/lib/utils";
import type { Look } from "./studio";

/**
 * A mini version of an invitation or greeting card: the design's own
 * background + cover artwork (or the uploaded cover photo), with the title on
 * the design's own surface colour in its heading font, exactly as the guest
 * page pairs them, so the title stays as readable as on the real thing.
 * `children` are the stickers pinned to the corners.
 */
export function MiniCover({
  look,
  coverUrl,
  title,
  subtitle,
  className,
  size = "md",
  children,
}: {
  look: Look;
  coverUrl?: string | null;
  title: string;
  subtitle?: React.ReactNode;
  className?: string;
  /** "lg" = the event page's header: the title is the page's h1. */
  size?: "md" | "lg";
  children?: React.ReactNode;
}) {
  const p = look.palette;
  const font = look.headingFont ? fontStack(look.headingFont) : undefined;
  return (
    <div className={cn("relative overflow-hidden", className)} style={{ backgroundColor: p.bg }}>
      {/* The font allowlist makes this URL safe; React dedupes and hoists it. */}
      {look.headingFont ? <link rel="stylesheet" href={googleFontsHrefFor([look.headingFont])} precedence="default" /> : null}
      <div className="absolute inset-0">
        {coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={coverUrl} alt="" className="size-full object-cover" />
        ) : (
          <CoverArt art={look.art} palette={p} />
        )}
      </div>
      <div className={cn("relative flex h-full min-h-[inherit] flex-col justify-end p-3", size === "lg" && "pt-14 sm:p-5 sm:pt-16")}>
        <div
          className={cn(
            "max-w-[92%] self-start rounded-xl border-2 border-zinc-900 px-3 py-2 shadow-[3px_3px_0_0_rgb(24_24_27)]",
            size === "lg" && "sm:px-5 sm:py-4",
          )}
          style={{ backgroundColor: p.surface, color: p.text }}
        >
          {size === "lg" ? (
            <h1 className="text-2xl leading-tight font-bold tracking-tight break-words sm:text-4xl" style={{ fontFamily: font }}>
              {title}
            </h1>
          ) : (
            <p className="line-clamp-2 text-lg leading-tight font-bold break-words" style={{ fontFamily: font }}>
              {title}
            </p>
          )}
          {subtitle ? (
            <div className={cn("mt-1 font-medium", size === "lg" ? "text-sm" : "truncate text-xs")} style={{ color: p.text }}>
              {subtitle}
            </div>
          ) : null}
        </div>
      </div>
      {children}
    </div>
  );
}
