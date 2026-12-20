"use client";

import { RotateCcw } from "lucide-react";
import { useId } from "react";
import { Label } from "@/components/ui/input";
import { FONT_SCALE_MAX, FONT_SCALE_MIN, FONT_SCALE_STEP, clampFontScale } from "@/lib/card/spec";

/**
 * "Heading size" / "Body size" on the card designers (invitation and
 * greeting): a 70%–150% slider in 5% steps with a reset back to the design's
 * own size. The value is a multiple of that size (CardFonts.headingScale /
 * bodyScale), so 1 = unchanged.
 */
export function FontSizeControl({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number) => void;
}) {
  const id = useId();
  const v = clampFontScale(value);
  return (
    <div className="space-y-1">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <div className="flex items-center gap-1">
          <span className="text-sm tabular-nums text-slate-500">{Math.round(v * 100)}%</span>
          {v !== 1 ? (
            <button
              type="button"
              onClick={() => onChange(1)}
              className="inline-flex h-11 items-center gap-1 rounded-lg px-2 text-xs text-slate-600 hover:bg-slate-100"
              aria-label={`Reset ${label.toLowerCase()} to 100%`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          ) : null}
        </div>
      </div>
      <input
        id={id}
        type="range"
        min={FONT_SCALE_MIN}
        max={FONT_SCALE_MAX}
        step={FONT_SCALE_STEP}
        value={v}
        onChange={(e) => onChange(clampFontScale(Number(e.target.value)))}
        className="h-6 w-full accent-slate-900"
      />
    </div>
  );
}
