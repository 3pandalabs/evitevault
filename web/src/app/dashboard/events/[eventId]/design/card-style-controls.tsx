"use client";

import { ImageUp, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FontSizeControl } from "@/components/FontSizeControl";
import { Input, Label } from "@/components/ui/input";
import { HindiField } from "@/components/hindi/HindiField";
import { HindiSwitch } from "@/components/hindi/HindiSwitch";
import { HindiWordings } from "@/components/hindi/HindiWordings";
import type { CardFonts } from "@/lib/card/render";
import {
  FRAME_LABELS,
  RATIO_LABELS,
  type CardDesign,
  type CardFrame,
  type CardRatio,
  type TextAlign,
} from "@/lib/card/spec";
import { ART_CHOICES, ART_LABELS } from "@/lib/coverArt";
import { ALL_FONTS } from "@/lib/fontStacks";
import { cn } from "@/lib/utils";

// The card editor's controls, one component per Style section, so the Card
// step and the event's design page (one shared editor) and the own-card
// editor draw the same buttons. Each control is a 44px tap target.

type Patch = (next: Partial<CardDesign>) => void;

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-4 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-600">{title}</h2>
      {children}
    </section>
  );
}

export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
  capitalize = false,
}: {
  label: string;
  options: [T, string][];
  value: T;
  onChange: (v: T) => void;
  capitalize?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([key, text]) => (
          <button
            key={key}
            type="button"
            aria-pressed={value === key}
            onClick={() => onChange(key)}
            className={cn(
              "min-h-11 rounded-lg border px-3 py-1.5 text-sm transition-colors",
              capitalize && "capitalize",
              value === key
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50",
            )}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        <span className="text-sm tabular-nums text-zinc-600">{format(value)}</span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-11 w-full accent-violet-600"
      />
    </div>
  );
}

/** A checkbox row with an optional hint; the whole row is the tap target. */
export function CheckRow({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label
      className={cn(
        "flex min-h-11 items-start gap-2 py-1 text-sm",
        disabled ? "text-zinc-400" : "text-zinc-700",
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5 h-5 w-5 shrink-0 rounded border-zinc-300"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {label}
        {hint ? <span className="block text-xs text-zinc-500">{hint}</span> : null}
      </span>
    </label>
  );
}

export function PhotoControls({
  hasPhoto,
  busy,
  zoom,
  onUpload,
  onRemove,
  onZoom,
}: {
  hasPhoto: boolean;
  busy: boolean;
  zoom: number;
  onUpload: () => void;
  onRemove: () => void;
  onZoom: (zoom: number) => void;
}) {
  return (
    <Section title="Photo">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11" onClick={onUpload} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <ImageUp />}
          {hasPhoto ? "Replace photo" : "Add a photo"}
        </Button>
        {hasPhoto ? (
          <Button type="button" variant="ghost" className="min-h-11" onClick={onRemove} disabled={busy}>
            <Trash2 />
            Remove
          </Button>
        ) : null}
      </div>
      {hasPhoto ? (
        <Slider
          label="Zoom"
          value={zoom}
          min={1}
          max={4}
          step={0.05}
          format={(v) => `${v.toFixed(2)}×`}
          onChange={onZoom}
        />
      ) : (
        <p className="text-xs text-zinc-500">No photo: the design&apos;s artwork fills the frame.</p>
      )}
    </Section>
  );
}

export function TextControls({
  design,
  patch,
  description,
  onDescription,
  descriptionDirty,
  occasion,
}: {
  design: CardDesign;
  patch: Patch;
  description: string;
  onDescription: (v: string) => void;
  descriptionDirty: boolean;
  /** The chosen design's category: the ready-made Hindi words follow it. */
  occasion?: string | null;
}) {
  const hasMessage = Boolean(description.trim());
  return (
    <Section title="Words">
      <HindiSwitch />
      <HindiWordings
        kind="invite"
        occasion={occasion}
        current={{ eyebrow: design.eyebrow, message: description }}
        onPick={(w) => {
          patch({ eyebrow: w.eyebrow ?? "" });
          onDescription(w.message ?? "");
        }}
      />
      <div className="space-y-1.5">
        <Label htmlFor="card-eyebrow">Label above the title</Label>
        <HindiField
          id="card-eyebrow"
          className="min-h-11"
          value={design.eyebrow}
          maxLength={40}
          placeholder="You're invited"
          onValue={(eyebrow) => patch({ eyebrow })}
        />
        <p className="text-xs text-zinc-500">
          The title, date and place come from the event&apos;s details; the card follows them.
        </p>
      </div>

      {/* The event's own description, editable in place: it is the field
          hosts most often write for the card. Saved to the event itself. */}
      <div className="space-y-2">
        <Label htmlFor="card-message">Message</Label>
        <HindiField
          id="card-message"
          value={description}
          maxLength={5000}
          rows={3}
          placeholder="Join us for an evening of…"
          onValue={onDescription}
        />
        <CheckRow
          label="Show the message on the card"
          checked={design.showMessage && hasMessage}
          disabled={!hasMessage}
          onChange={(showMessage) => patch({ showMessage })}
        />
        {descriptionDirty ? (
          <p className="text-xs text-amber-700">Not saved yet. Saving the card updates the invitation page too.</p>
        ) : (
          <p className="text-xs text-zinc-500">Also shown on the invitation page.</p>
        )}
      </div>

      <Choices
        label="Alignment"
        options={[
          ["left", "Left"],
          ["center", "Centre"],
          ["right", "Right"],
        ] as [TextAlign, string][]}
        value={design.align}
        onChange={(align) => patch({ align })}
      />

      <CheckRow
        label="Show a QR code"
        hint="Scanning it opens the invitation and the RSVP form. Worth keeping if the card gets printed or forwarded as a screenshot."
        checked={design.showQr}
        onChange={(showQr) => patch({ showQr })}
      />
    </Section>
  );
}

export function FontControls({
  fonts,
  onFonts: update,
}: {
  fonts: CardFonts;
  onFonts: (update: (f: CardFonts) => CardFonts) => void;
}) {
  const options = ALL_FONTS.map((f) => [f, f.replace(/-/g, " ")] as [string, string]);
  return (
    <Section title="Text size & fonts">
      <FontSizeControl
        label="Heading size"
        value={fonts.headingScale}
        onChange={(headingScale) => update((f) => ({ ...f, headingScale }))}
      />
      <FontSizeControl
        label="Body size"
        value={fonts.bodyScale}
        onChange={(bodyScale) => update((f) => ({ ...f, bodyScale }))}
      />
      <Choices
        label="Heading font"
        capitalize
        options={options}
        value={fonts.heading}
        onChange={(heading) => update((f) => ({ ...f, heading }))}
      />
      <Choices
        label="Body font"
        capitalize
        options={options}
        value={fonts.body}
        onChange={(body) => update((f) => ({ ...f, body }))}
      />
    </Section>
  );
}

export function ColourArtControls({
  art,
  onArt,
  accent,
  onAccent,
  design,
  patch,
}: {
  art: string;
  onArt: (art: string) => void;
  accent: string;
  onAccent: (accent: string) => void;
  design: CardDesign;
  patch: Patch;
}) {
  return (
    <Section title="Colours & background art">
      <div className="space-y-1.5">
        <Label htmlFor="card-accent">Accent &amp; text colour</Label>
        <div className="flex items-center gap-2">
          <input
            id="card-accent"
            type="color"
            value={accent}
            onChange={(e) => onAccent(e.target.value)}
            className="h-11 w-14 shrink-0 cursor-pointer rounded-lg border border-zinc-300 bg-white p-1"
          />
          <Input
            aria-label="Accent colour code"
            value={accent}
            onChange={(e) => onAccent(e.target.value)}
            // The API rejects anything that isn't a hex colour: themes are
            // interpolated into CSS custom properties on every guest's page.
            pattern="^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$"
            className="min-h-11 min-w-0 font-mono"
          />
        </div>
      </div>
      <Choices
        label="Background art"
        options={ART_CHOICES.map((a) => [a, ART_LABELS[a]] as [string, string])}
        value={art}
        onChange={onArt}
      />
      {design.frame !== "full" ? (
        <CheckRow
          label="Extend the pattern across the whole card"
          hint="Off: the pattern fills just the photo frame. On: it becomes the card's background, with the frame as an outline on top."
          checked={design.artPlacement === "full"}
          onChange={(on) => patch({ artPlacement: on ? "full" : "hero" })}
        />
      ) : null}
    </Section>
  );
}

export function ShapeControls({ design, patch }: { design: CardDesign; patch: Patch }) {
  return (
    <Section title="Card shape">
      <Choices
        label="Size"
        options={Object.entries(RATIO_LABELS) as [CardRatio, string][]}
        value={design.ratio}
        onChange={(ratio) => patch({ ratio })}
      />
      <Choices
        label="Photo frame"
        options={Object.entries(FRAME_LABELS) as [CardFrame, string][]}
        value={design.frame}
        onChange={(frame) => patch({ frame })}
      />
      {design.frame === "full" ? (
        <Slider
          label="Darken photo"
          value={design.overlay}
          min={0}
          max={0.85}
          step={0.05}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(overlay) => patch({ overlay })}
        />
      ) : null}
    </Section>
  );
}
