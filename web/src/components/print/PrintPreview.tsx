"use client";

import { useEffect, useRef } from "react";
import type { CardInput } from "@/lib/card/render";
import {
  PRINT_PRODUCT_LABELS,
  drawPrintCanvas,
  printGeometry,
  rectAsFraction,
  type PrintProduct,
} from "@/lib/card/print";

/**
 * The card as it will be printed: the full file (bleed included), with the
 * trim line the printer cuts on and the safe area the words stay inside, so a
 * host sees what gets cut before paying for it. The picture is drawn by the
 * same print renderer that makes the uploaded PNG (drawPrintCanvas), at full
 * print resolution and scaled down by CSS — the preview cannot differ from
 * the file. Used by the "Order printed cards" panel (print-order.tsx).
 */
export function PrintPreview({
  card,
  product,
  showGuides = true,
  className,
}: {
  card: CardInput;
  product: PrintProduct;
  showGuides?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const g = printGeometry(product);
  const trim = rectAsFraction(g.trim, g.bleed);
  const safe = rectAsFraction(g.safe, g.bleed);

  useEffect(() => {
    if (ref.current) drawPrintCanvas(card, product, ref.current);
  }, [card, product]);

  const pct = (f: number) => `${f * 100}%`;

  return (
    <figure className={className}>
      <div
        className="relative w-full overflow-hidden rounded-md bg-white shadow-sm"
        style={{ aspectRatio: `${g.bleed.w} / ${g.bleed.h}` }}
      >
        <canvas
          ref={ref}
          className="absolute inset-0 h-full w-full"
          role="img"
          aria-label={`Print preview: ${PRINT_PRODUCT_LABELS[product]}`}
        />
        {showGuides && (
          <>
            {/* Outside the trim: dimmed, because it is cut off. */}
            <div
              aria-hidden
              className="pointer-events-none absolute border-dashed border-rose-600"
              style={{
                left: pct(trim.left),
                top: pct(trim.top),
                width: pct(trim.width),
                height: pct(trim.height),
                borderWidth: 1.5,
                boxShadow: "0 0 0 9999px rgba(255,255,255,0.45)",
              }}
            />
            <div
              aria-hidden
              className="pointer-events-none absolute border border-dotted border-sky-600"
              style={{
                left: pct(safe.left),
                top: pct(safe.top),
                width: pct(safe.width),
                height: pct(safe.height),
              }}
            />
          </>
        )}
      </div>
      {showGuides && (
        <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600">
          <span>{PRINT_PRODUCT_LABELS[product]}</span>
          <span>
            <span aria-hidden className="mr-1 inline-block w-4 border-t-2 border-dashed border-rose-600 align-middle" />
            Cut line (the pale edge is trimmed off)
          </span>
          <span>
            <span aria-hidden className="mr-1 inline-block w-4 border-t-2 border-dotted border-sky-600 align-middle" />
            Safe area (words stay inside)
          </span>
        </figcaption>
      )}
    </figure>
  );
}
