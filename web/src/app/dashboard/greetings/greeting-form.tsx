"use client";

import { ChevronDown, Loader2, Printer } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  listTemplates,
  updateGreeting,
  uploadGreetingPhoto,
  type GreetingInput,
  type SentRecipient,
  type Template,
} from "@/lib/api/host";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/input";
import { HindiField } from "@/components/hindi/HindiField";
import { HindiSwitch } from "@/components/hindi/HindiSwitch";
import { HindiWordings } from "@/components/hindi/HindiWordings";
import { greetingOccasionCategory } from "@/lib/hindi/occasions";
import { FontSizeControl } from "@/components/FontSizeControl";
import {
  clampFontScale,
  fontScaleOverrides,
  resolveCardDesign,
  type CardContent as CardContentData, type CardFrame, type CardPalette } from "@/lib/card/spec";
import { type MotionKind } from "@/lib/card/motion";
import { ART_CHOICES, ART_LABELS, CoverArt, type ArtPalette } from "@/lib/coverArt";
import { ALL_FONTS } from "@/lib/fontStacks";
import { ANIMATED_PRINT_MESSAGE } from "@/lib/printOrder";
import { cn } from "@/lib/utils";
import { TemplatePicker } from "../events/template-picker";
import { clipAccentInk, clipAccentSoft, findAnimatedBg, type AnimatedBgChoice } from "@/lib/animatedBg";
import { GreetingCard } from "./greeting-card";

// Offered in the form; stored as free text so a host is never stuck when their
// occasion isn't here. Matches the seeded card categories where they overlap.
const OCCASIONS = [
  "Thanksgiving",
  "Christmas",
  "New Year",
  "Birthday",
  "Anniversary",
  "Thank you",
  "Congratulations",
  "Get well soon",
  "Just because",
];

// Example words in the boxes, following the Occasion dropdown.
const GREETING_PLACEHOLDERS: Record<string, { title: string; message: string }> = {
  Thanksgiving: { title: "Happy Thanksgiving from all of us!", message: "Wishing you a warm and happy holiday…" },
  Christmas: { title: "Merry Christmas!", message: "Wishing you joy, peace and lots of cocoa…" },
  "New Year": { title: "Happy New Year!", message: "Here's to a bright year ahead…" },
  Birthday: { title: "Happy birthday!", message: "Wishing you a wonderful year ahead…" },
  Anniversary: { title: "Happy anniversary!", message: "Here's to many more years together…" },
  "Thank you": { title: "Thank you!", message: "We really appreciate everything you did…" },
  Congratulations: { title: "Congratulations!", message: "So proud of you, well deserved…" },
  "Get well soon": { title: "Get well soon!", message: "Thinking of you and wishing you a speedy recovery…" },
};
const DEFAULT_GREETING_PLACEHOLDERS = { title: "Warm wishes from all of us!", message: "Thinking of you and sending our best…" };

export type GreetingFormValues = {
  title: string;
  message: string;
  hostDisplayName: string;
  occasion: string;
  templateId: string | null;
  /** Cover artwork override; null keeps whatever the design ships with. */
  art: string | null;
  /** Typography override; null follows the chosen design's fonts. */
  headingFont: string | null;
  bodyFont: string | null;
  /** Text sizes (themeOverrides.fonts.headingScale / bodyScale); absent = 100%. */
  headingScale?: number;
  bodyScale?: number;
  /** Accent-colour override; null keeps the design's own accent. */
  accent: string | null;
  /** Card shape (frame) override; null keeps the design's own shape. */
  frame: string | null;
  /** Where the cover pattern sits: inside the frame, or across the whole
   *  card. null keeps the design's own choice. */
  artPlacement: "hero" | "full" | null;
  /** Where a cover-fit photo sits inside its shape (themeOverrides.card.photo),
   *  dragged on the preview. 0 = centred. */
  photoOffsetX?: number;
  photoOffsetY?: number;
  /** Explicit background clip (themeOverrides.animatedBg): undefined =
   *  design's own, null = no animation, object = that clip. */
  animatedBg?: AnimatedBgChoice;
  /** Per-line text colours (stored as themeOverrides.card.inks). null keeps
   *  the design's own ink for that line. */
  titleColor: string | null;
  fromColor: string | null;
  messageColor: string | null;
  /** Fill behind the artwork inside the shape (themeOverrides.card.shapeFill);
   *  null keeps the design's own background. */
  shapeColor: string | null;
  /** The card's motion layer (themeOverrides.motion); undefined follows the
   *  art's own default, a value is an explicit host pick. */
  motion?: MotionKind;
};

/** Form values from a saved greeting, or from a /try draft's request body
 *  (the same shape): the edit screen and the signed-out editor both reopen
 *  through this, so a field can't restore on one and not the other. */
export function greetingFormValues(g: GreetingInput): GreetingFormValues {
  const o = g.themeOverrides ?? undefined;
  return {
    title: g.title,
    message: g.message ?? "",
    hostDisplayName: g.hostDisplayName ?? "",
    occasion: g.occasion ?? "",
    templateId: g.templateId ?? null,
    art: o?.art ?? null,
    headingFont: o?.fonts?.heading ?? null,
    bodyFont: o?.fonts?.body ?? null,
    headingScale: o?.fonts?.headingScale,
    bodyScale: o?.fonts?.bodyScale,
    accent: o?.palette?.accent ?? null,
    frame: o?.card?.frame ?? null,
    artPlacement: o?.card?.artPlacement ?? null,
    photoOffsetX: o?.card?.photo?.offsetX ?? 0,
    photoOffsetY: o?.card?.photo?.offsetY ?? 0,
    // Keep undefined (design's own) and null (no animation) apart.
    animatedBg: o?.animatedBg,
    titleColor: o?.card?.inks?.title ?? null,
    fromColor: o?.card?.inks?.host ?? null,
    messageColor: o?.card?.inks?.message ?? null,
    shapeColor: o?.card?.shapeFill ?? null,
    // undefined (the art's own default) and an explicit pick stay apart.
    motion: o?.motion,
  };
}

// The card shapes a host can pick, mapped to the renderer's frames. "No
// shape" drops the frame (and with it the artwork) entirely — just the words
// on the card; a photo needs one of the real shapes, so it disables while a
// photo is on the card and uploading while it's on flips to "Full photo".
const SHAPES: { frame: CardFrame; label: string }[] = [
  { frame: "arch", label: "Arch" },
  { frame: "circle", label: "Oval" },
  { frame: "rounded", label: "Rounded" },
  { frame: "full", label: "Full photo" },
  { frame: "none", label: "No shape" },
];

// Preset accent swatches — a curated row so a host recolours a design in one
// tap, the way Evite offers colourways per card.
// Named colours for the per-line text dropdowns. White and near-black first:
// on an animated backdrop they're the two a host actually reaches for.
const TEXT_COLORS: { value: string; label: string }[] = [
  { value: "#ffffff", label: "White" },
  { value: "#1f2937", label: "Black" },
  { value: "#6b7280", label: "Grey" },
  { value: "#a62b25", label: "Red" },
  { value: "#c05621", label: "Orange" },
  { value: "#d4af37", label: "Gold" },
  { value: "#4e7a51", label: "Green" },
  { value: "#0f766e", label: "Teal" },
  { value: "#2456e6", label: "Blue" },
  { value: "#e58aa5", label: "Pink" },
  { value: "#c86dd7", label: "Purple" },
];

const ACCENTS = [
  "#b45309",
  "#c05621",
  "#a62b25",
  "#d4af37",
  "#4e7a51",
  "#0f766e",
  "#2456e6",
  "#e58aa5",
  "#c86dd7",
  "#ff5964",
  "#1f2937",
];

// Fills for the shape's own background (themeOverrides.card.shapeFill) — a
// different range from the accents: soft tints a motif reads well on, plus the
// deep tones a host reaches for when they want the shape to pop off a light
// card. Pair with the title/from/message colour pickers for legible text.
const SHAPE_FILLS = [
  "#ffffff",
  "#faf7f2",
  "#f3f4f6",
  "#fde8e8",
  "#fef3c7",
  "#dcfce7",
  "#dbeafe",
  "#ede9fe",
  "#1f2937",
  "#2a1b3d",
  "#0f2e2e",
  "#3b0d0d",
];

/**
 * Create and edit over the same fields, like the event form — one component so
 * a field can't go missing from one screen. A greeting is deliberately the
 * small version: a title, a message, who it's from, an occasion, and a design.
 * No timing, location, RSVP or photos, because a greeting has no public page
 * and no guests. The card preview on the right is the thing you actually send.
 */
export function GreetingForm({
  initial,
  submitLabel,
  cancelHref,
  failureMessage,
  onSubmit,
  greetingId,
  initialRecipients,
  initialPhotoUrl,
  print,
  loadTemplates = listTemplates,
  onSignUpGate,
  onDraftChange,
  onPhotoFile,
}: {
  initial?: Partial<GreetingFormValues>;
  submitLabel: string;
  cancelHref: string;
  failureMessage: string;
  onSubmit: (input: GreetingInput) => Promise<void>;
  /** Set on the edit screen — enables emailing the card (a saved greeting). */
  greetingId?: string;
  /** Addresses this greeting has already been emailed to (edit screen only). */
  initialRecipients?: SentRecipient[];
  /** A read URL for the greeting's saved photo, so it reopens with it (edit). */
  initialPhotoUrl?: string | null;
  /** Print & mail box, shown from the start when printing is on for the
   *  account (and never in the Android app). New card: a "go to print after
   *  saving" tick (`checked`/`onChange`). Saved card: `href` to its print page. */
  print?: { checked?: boolean; onChange?: (v: boolean) => void; href?: string };
  /** Where the design list comes from. The signed-out /try editor passes
   *  listPublicTemplates (system designs, no token). */
  loadTemplates?: () => Promise<{ templates: Template[] }>;
  /** Signed-out (/try): the preview is watermarked and every export opens the
   *  sign-up modal through this. Also unlocks Save without a "dirty" edit, so
   *  a restored draft can go straight to sign-up. */
  onSignUpGate?: () => void;
  /** Called with the would-be request body whenever a field changes (the
   *  /try editor keeps it as the local draft). */
  onDraftChange?: (input: GreetingInput) => void;
  /** Called with the picked photo (null on remove) when there is no saved
   *  greeting to upload it to (the /try editor keeps it in IndexedDB). */
  onPhotoFile?: (file: File | null) => void;
}) {
  const signedOut = Boolean(onSignUpGate);
  const [templates, setTemplates] = useState<Template[]>([]);

  const [title, setTitle] = useState(initial?.title ?? "");
  const [message, setMessage] = useState(initial?.message ?? "");
  const [hostDisplayName, setHostDisplayName] = useState(initial?.hostDisplayName ?? "");
  const [occasion, setOccasion] = useState(initial?.occasion ?? "");
  const [templateId, setTemplateId] = useState<string | null>(initial?.templateId ?? null);
  const [art, setArt] = useState<string | null>(initial?.art ?? null);
  const [accent, setAccent] = useState<string | null>(initial?.accent ?? null);
  const [frame, setFrame] = useState<string | null>(initial?.frame ?? null);
  const [artPlacement, setArtPlacement] = useState<"hero" | "full" | null>(initial?.artPlacement ?? null);
  // The explicit background clip: undefined = design's own, null = none,
  // object = that clip, picked from the clip cards in the design browser.
  const [animatedBg, setAnimatedBg] = useState<AnimatedBgChoice | undefined>(initial?.animatedBg);
  // Where a cover-fit photo sits inside the card shape, dragged on the
  // preview. Frame-relative ±1 offsets, same as the invitation designer.
  const [photoPan, setPhotoPan] = useState<{ offsetX: number; offsetY: number }>({
    offsetX: initial?.photoOffsetX ?? 0,
    offsetY: initial?.photoOffsetY ?? 0,
  });
  const [titleColor, setTitleColor] = useState<string | null>(initial?.titleColor ?? null);
  const [fromColor, setFromColor] = useState<string | null>(initial?.fromColor ?? null);
  const [messageColor, setMessageColor] = useState<string | null>(initial?.messageColor ?? null);
  // The fill behind the artwork inside the shape (themeOverrides.card.shapeFill);
  // null keeps the design's own background. Separate from the card body.
  const [shapeColor, setShapeColor] = useState<string | null>(initial?.shapeColor ?? null);
  // The card's motion layer. undefined until the host changes the picker, which
  // is when it starts persisting; the card seeds its own default from the art.
  const [motion, setMotion] = useState<MotionKind | undefined>(initial?.motion);
  // Concrete fonts the card uses. Defaults to the chosen design's pairing and
  // follows it when the design changes, until the host overrides it here.
  // The sizes ride along but are independent of the font choice: changing
  // them doesn't stop the fonts following the design.
  const [fonts, setFonts] = useState<{ heading: string; body: string; headingScale?: number; bodyScale?: number }>({
    heading: initial?.headingFont ?? "playfair",
    body: initial?.bodyFont ?? "inter",
    ...fontScaleOverrides({ headingScale: initial?.headingScale, bodyScale: initial?.bodyScale }),
  });
  const fontsTouched = useRef(Boolean(initial?.headingFont || initial?.bodyFont));

  // The card photo. On the edit screen it is uploaded to R2 the moment it is
  // picked (so it persists and the greeting reopens with it); `photoSrc` holds
  // either the saved read URL or a local object URL for instant preview. On the
  // create screen there is no greeting id to scope the upload to yet, so it
  // stays a local preview until the greeting is saved and reopened — the same
  // "upload after it exists" rule as the event cover.
  const [photoSrc, setPhotoSrc] = useState<string | null>(initialPhotoUrl ?? null);
  // The picked file's name, shown under "Your photo" so the host can tell
  // which file is on the card. Stored keys are random UUIDs (the original
  // name never reaches the server), so a reopened greeting shows a generic
  // "Saved photo" instead.
  const [photoName, setPhotoName] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Free only blob: object URLs on change/unmount — an https read URL isn't
    // one and must not be revoked.
    return () => {
      if (photoSrc?.startsWith("blob:")) URL.revokeObjectURL(photoSrc);
    };
  }, [photoSrc]);

  async function onPhotoPick(file: File | undefined) {
    if (!file) return;
    setPhotoError(null);
    if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type)) {
      setPhotoError("Use a JPG, PNG, WebP or AVIF image.");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setPhotoError("That image is over 12MB — pick a smaller one.");
      return;
    }
    // Show it from the local file at once; don't make the host wait on R2.
    setPhotoSrc((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    setPhotoName(file.name);
    // A photo can't show without a shape: uploading while "No shape" is on
    // flips to the full-bleed card, where the photo IS the card.
    if (frame === "none") setFrame("full");

    if (!greetingId) {
      // create screen: preview only, saved on reopen (/try: kept locally)
      onPhotoFile?.(file);
      return;
    }
    setPhotoBusy(true);
    try {
      await uploadGreetingPhoto(greetingId, file);
      // The photo has its own save path (it's already in R2 by the time this
      // resolves) — it never touches the text-field snapshot that `dirty`
      // tracks, so without this the Save button kept reading "Save changes"
      // (disabled) with no sign anything had happened. Flipping justSaved
      // here is what turns it into "Saved" and surfaces the green banner,
      // as long as no text field is independently still unsaved (dirty wins
      // over justSaved in the banner below).
      setJustSaved(true);
    } catch {
      setPhotoError("The photo couldn't be saved. Try again.");
    } finally {
      setPhotoBusy(false);
    }
  }

  async function onPhotoRemove() {
    setPhotoError(null);
    setPhotoName(null);
    setPhotoSrc((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return null;
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!greetingId) {
      onPhotoFile?.(null);
      return;
    }
    setPhotoBusy(true);
    try {
      await updateGreeting(greetingId, { photoKey: null });
      setJustSaved(true);
    } catch {
      setPhotoError("The photo couldn't be removed. Try again.");
    } finally {
      setPhotoBusy(false);
    }
  }

  const selectedTemplate = templates.find((t) => t.id === templateId) ?? null;

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadTemplates()
      .then((d) => {
        setTemplates(d.templates);
        setTemplateId((current) =>
          current && d.templates.some((t) => t.id === current) ? current : (d.templates[0]?.id ?? null),
        );
      })
      .catch(() => setError("Couldn't load card designs."));
  }, [loadTemplates]);

  // Keep the fonts following the chosen design until the host overrides them.
  useEffect(() => {
    if (fontsTouched.current) return;
    const t = templates.find((x) => x.id === templateId);
    if (t) setFonts((f) => ({ ...f, heading: t.theme.fonts.heading, body: t.theme.fonts.body }));
  }, [templates, templateId]);

  // Unsaved-changes tracking. A snapshot of the saveable fields; it starts as
  // the loaded values and is refreshed after every successful save, so the
  // banner shows only once the host has changed something since. The photo is
  // excluded — it saves to R2 the moment it's picked, so it is never "unsaved".
  const currentSnapshot = JSON.stringify({
    title: title.trim(),
    message: message.trim(),
    hostDisplayName: hostDisplayName.trim(),
    occasion: occasion.trim(),
    templateId,
    art,
    accent,
    frame,
    artPlacement,
    photoPan,
    animatedBg: animatedBg === undefined ? "__design__" : animatedBg,
    titleColor,
    fromColor,
    messageColor,
    shapeColor,
    // undefined (design's own default) and a chosen motion must read differently.
    motion: motion ?? "__default__",
    // Until the host actually picks a font, `fonts` just follows whichever
    // template is selected (the effect above) — that auto-sync fires after
    // this snapshot's first capture (templates load async), and including
    // the raw value here made every greeting look permanently "unsaved" the
    // moment templates arrived, blocking Send/Schedule for no real edit.
    fonts: fontsTouched.current ? { heading: fonts.heading, body: fonts.body } : null,
    sizes: [clampFontScale(fonts.headingScale), clampFontScale(fonts.bodyScale)],
  });
  const [savedSnapshot, setSavedSnapshot] = useState(currentSnapshot);
  const [justSaved, setJustSaved] = useState(false);
  const dirty = currentSnapshot !== savedSnapshot;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      await onSubmit(buildInput());
      // Saved — this is now the clean baseline. The edit screen stays put, so
      // the banner clears in place rather than the page navigating away.
      setSavedSnapshot(currentSnapshot);
      setJustSaved(true);
    } catch {
      setError(failureMessage);
    } finally {
      setSubmitting(false);
    }
  }

  // The request body for the current fields: what Save sends, and what the
  // /try editor keeps as its local draft.
  function buildInput(): GreetingInput {
    return {
      title: title.trim(),
      message: message.trim() || null,
      hostDisplayName: hostDisplayName.trim() || null,
      occasion: occasion.trim() || null,
      templateId,
      // An empty object rather than null: null would clear every override.
      // Fonts are always included (they're a concrete choice); artwork only
      // when overridden.
      themeOverrides: {
        ...(art ? { art } : {}),
        // undefined = design's own, so the key is simply absent; null is a
        // real choice ("no animation") and must be stored.
        ...(animatedBg !== undefined ? { animatedBg } : {}),
        // The clip-derived accent persists too, so the public page and emails
        // recolour the same way the preview did.
        ...(accent || clipAccent
          ? {
              palette: {
                accent: accent ?? clipAccent!,
                text: accent ?? clipAccent!,
                ...(!accent && clipMuted ? { muted: clipMuted } : {}),
              },
            }
          : {}),
        ...(frame ||
        artPlacement ||
        shapeColor ||
        titleColor ||
        fromColor ||
        messageColor ||
        photoPan.offsetX ||
        photoPan.offsetY
          ? {
              card: {
                ...(frame ? { frame: frame as CardFrame } : {}),
                ...(artPlacement ? { artPlacement } : {}),
                ...(shapeColor ? { shapeFill: shapeColor } : {}),
                // Always both offsets once either is set, so dragging back
                // to one axis's centre still overwrites the stored value.
                ...(photoPan.offsetX || photoPan.offsetY
                  ? { photo: { offsetX: photoPan.offsetX, offsetY: photoPan.offsetY } }
                  : {}),
                ...(titleColor || fromColor || messageColor
                  ? {
                      inks: {
                        ...(titleColor ? { title: titleColor } : {}),
                        ...(fromColor ? { host: fromColor } : {}),
                        ...(messageColor ? { message: messageColor } : {}),
                      },
                    }
                  : {}),
              },
            }
          : {}),
        fonts: { heading: fonts.heading, body: fonts.body, ...fontScaleOverrides(fonts) },
        // Only once the host picked a motion: absent lets the public page use
        // the art's own default, the same value the preview seeds.
        ...(motion !== undefined ? { motion } : {}),
      },
    };
  }

  // The card preview reads the chosen template's look plus the live form
  // fields. showQr is forced off — a greeting has no link to encode.
  // With a video clip chosen, the artwork and accents recolour to the clip's
  // own colour (its poster average, darkened for ink) so they sit naturally
  // on the video — unless the host picked an accent themselves, which wins.
  const chosenClip = findAnimatedBg(animatedBg);
  const clipAccent = chosenClip ? clipAccentInk(chosenClip.accent) : null;
  // The artwork draws with accent AND muted, so both recolour to the clip —
  // accent alone left most of a motif in the template's old neutrals.
  const clipMuted = chosenClip ? clipAccentSoft(chosenClip.accent) : null;
  const previewPalette: CardPalette | null = selectedTemplate
    ? {
        ...selectedTemplate.theme.palette,
        accent: accent ?? clipAccent ?? selectedTemplate.theme.palette.accent,
        text: accent ?? clipAccent ?? selectedTemplate.theme.palette.text,
        muted: accent
          ? selectedTemplate.theme.palette.muted
          : (clipMuted ?? selectedTemplate.theme.palette.muted),
      }
    : null;
  const previewFonts = fonts;

  // Keep the /try draft in step with the form. Serialised so the effect runs
  // only when the body actually changes, not on every render.
  const draftJson = onDraftChange ? JSON.stringify(buildInput()) : "";
  useEffect(() => {
    if (onDraftChange && draftJson) onDraftChange(JSON.parse(draftJson) as GreetingInput);
  }, [draftJson, onDraftChange]);
  // No eyebrow on a greeting — the template's "Thanksgiving dinner"/"You're
  // invited" line is invitation copy. A greeting shows only its title, who it's
  // from, the message and the footer.
  const previewDesign = selectedTemplate
    ? {
        ...resolveCardDesign(selectedTemplate.theme.card, {
          showQr: false,
          eyebrow: "",
          ...(frame ? { frame: frame as CardFrame } : {}),
          ...(artPlacement ? { artPlacement } : {}),
          ...(shapeColor ? { shapeFill: shapeColor } : {}),
          // Cover-fit, not "match": the photo fills whatever shape the host
          // chose and they drag it on the preview to frame it (photoPan).
          photo: photoPan,
          inks: {
            ...(titleColor ? { title: titleColor } : {}),
            ...(fromColor ? { host: fromColor } : {}),
            ...(messageColor ? { message: messageColor } : {}),
          },
        }),
      }
    : null;
  const previewArt = art ?? selectedTemplate?.theme.art ?? "plain";
  const previewContent: CardContentData = {
    title: title.trim() || "Your greeting",
    hostName: hostDisplayName.trim() || null,
    hostPrefix: "From",
    dateLine: "",
    timeLine: null,
    locationName: null,
    message: message.trim() || null,
    url: "",
  };

  return (
    <form onSubmit={handleSubmit} className="mt-6">
      {greetingId && dirty ? (
        <div className="sticky top-2 z-20 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 shadow-sm">
          <p className="text-sm font-medium text-amber-900">
            You have unsaved changes.
          </p>
          <Button type="submit" size="sm" disabled={submitting || !title.trim()}>
            {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
            {submitLabel}
          </Button>
        </div>
      ) : greetingId && justSaved ? (
        <div className="sticky top-2 z-20 mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 shadow-sm">
          <p className="text-sm font-medium text-emerald-800">All changes saved.</p>
        </div>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              {/* Three sections (simple flow R5): Words, Design, Send, like
                  the event card editor's steps; the fine-tuning sits in a
                  collapsed "More style options". Behaviour is unchanged. */}
              <CardTitle>1. Words</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <HindiSwitch />
              <HindiWordings
                kind="greeting"
                occasion={greetingOccasionCategory(occasion)}
                current={{ title, message }}
                onPick={(w) => {
                  setTitle(w.title ?? "");
                  setMessage(w.message ?? "");
                }}
              />
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="title">Greeting title</Label>
                  <TextColorSelect
                    label="Title colour"
                    value={titleColor}
                    onChange={setTitleColor}
                  />
                </div>
                <HindiField
                  id="title"
                  required
                  maxLength={200}
                  value={title}
                  onValue={setTitle}
                  placeholder={(GREETING_PLACEHOLDERS[occasion] ?? DEFAULT_GREETING_PLACEHOLDERS).title}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="occasion">Occasion</Label>
                <select
                  id="occasion"
                  value={occasion}
                  onChange={(e) => setOccasion(e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">No occasion</option>
                  {OCCASIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="host">From</Label>
                  <TextColorSelect
                    label="From colour"
                    value={fromColor}
                    onChange={setFromColor}
                  />
                </div>
                <HindiField
                  id="host"
                  maxLength={120}
                  value={hostDisplayName}
                  onValue={setHostDisplayName}
                  placeholder="Marie and Liam"
                />
                <p className="text-xs text-slate-500">
                  Shown on the card. Leave blank to use your account name.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="message">Message</Label>
                  <TextColorSelect
                    label="Message colour"
                    value={messageColor}
                    onChange={setMessageColor}
                  />
                </div>
                <HindiField
                  id="message"
                  rows={5}
                  maxLength={5000}
                  value={message}
                  onValue={setMessage}
                  placeholder={(GREETING_PLACEHOLDERS[occasion] ?? DEFAULT_GREETING_PLACEHOLDERS).message}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>2. Design</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-2">
                <div>
                  <Label>Your photo</Label>
                  <p className="text-xs text-slate-500">
                    Optional — upload a photo and it fills the centre of the card, in place of the
                    artwork.
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  className="hidden"
                  onChange={(e) => onPhotoPick(e.target.files?.[0])}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={photoBusy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {photoSrc ? "Change photo" : "Upload photo"}
                  </Button>
                  {photoSrc ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={photoBusy}
                      onClick={onPhotoRemove}
                    >
                      Remove
                    </Button>
                  ) : null}
                  {photoBusy ? <span className="text-xs text-slate-500">Saving…</span> : null}
                </div>
                {photoSrc ? (
                  <p className="truncate text-xs text-slate-600">
                    On the card: <span className="font-medium">{photoName ?? "Saved photo"}</span>
                  </p>
                ) : null}
                {photoError ? <p className="text-xs text-red-600">{photoError}</p> : null}
                {photoSrc && !greetingId ? (
                  <p className="text-xs text-slate-500">
                    {signedOut
                      ? "Kept in this browser for now — sign up free and it's saved with your card."
                      : "Save the greeting to keep this photo — it's shown here now but stored once you save."}
                  </p>
                ) : null}
              </div>

              <TemplatePicker
                templates={templates}
                value={templateId}
                onChange={(id) => {
                  setTemplateId(id);
                  // One background slot: picking a (static) design replaces a
                  // previously chosen video clip rather than layering under it.
                  setAnimatedBg(undefined);
                }}
                sampleTitle={title}
                animatedBg={animatedBg}
                onAnimatedBgChange={setAnimatedBg}
                variant="greeting"
              />

              {selectedTemplate ? (
                <details className="group rounded-xl border border-slate-200 open:pb-1">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
                    <span>
                      More style options
                      <span className="block text-xs font-normal text-slate-500">
                        Artwork, fonts and sizes, colours, card shape
                      </span>
                    </span>
                    <ChevronDown className="size-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="space-y-6 px-4 pb-4">
              {frame === "none" ? (
                <div className="space-y-2 border-t border-slate-100 pt-5">
                  <div>
                    <Label>Cover artwork</Label>
                    <p className="text-xs text-slate-500">
                      Off while the card has no shape — the artwork lives inside the shape. Pick a
                      shape below to use it.
                    </p>
                  </div>
                </div>
              ) : null}

              {frame !== "none" ? (
                <div className="space-y-2 border-t border-slate-100 pt-5">
                  <div>
                    <Label>Cover artwork</Label>
                    <p className="text-xs text-slate-500">
                      Drawn in this design&apos;s own colours.
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    <ArtTile
                      label="Design's own"
                      art={selectedTemplate.theme.art ?? "plain"}
                      palette={previewPalette ?? selectedTemplate.theme.palette}
                      selected={art === null}
                      onClick={() => setArt(null)}
                    />
                    {ART_CHOICES.map((a) => (
                      <ArtTile
                        key={a}
                        label={ART_LABELS[a]}
                        art={a}
                        palette={previewPalette ?? selectedTemplate.theme.palette}
                        selected={art === a}
                        onClick={() => setArt(a)}
                      />
                    ))}
                  </div>
                  {frame !== "full" ? (
                    <label className="flex items-start gap-2 pt-1 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={artPlacement === "full"}
                        onChange={(e) => setArtPlacement(e.target.checked ? "full" : "hero")}
                        className="mt-0.5 size-4 rounded border-slate-300"
                      />
                      <span>
                        Extend the pattern across the whole card
                        <span className="block text-xs font-normal text-slate-500">
                          Off: the pattern fills just the frame. On: it becomes the card&apos;s
                          background, with the frame as an outline on top.
                        </span>
                      </span>
                    </label>
                  ) : null}
                </div>
              ) : null}

                <div className="space-y-3 border-t border-slate-100 pt-5">
                  <div>
                    <Label>Typography</Label>
                    <p className="text-xs text-slate-500">
                      Starts from the design&apos;s own fonts and sizes — change any to taste.
                    </p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="heading-font" className="text-xs font-normal text-slate-500">
                        Heading font
                      </Label>
                      <select
                        id="heading-font"
                        value={fonts.heading}
                        onChange={(e) => {
                          fontsTouched.current = true;
                          setFonts((f) => ({ ...f, heading: e.target.value }));
                        }}
                        className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm capitalize"
                      >
                        {ALL_FONTS.map((f) => (
                          <option key={f} value={f}>
                            {f.replace(/-/g, " ")}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="body-font" className="text-xs font-normal text-slate-500">
                        Body font
                      </Label>
                      <select
                        id="body-font"
                        value={fonts.body}
                        onChange={(e) => {
                          fontsTouched.current = true;
                          setFonts((f) => ({ ...f, body: e.target.value }));
                        }}
                        className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm capitalize"
                      >
                        {ALL_FONTS.map((f) => (
                          <option key={f} value={f}>
                            {f.replace(/-/g, " ")}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FontSizeControl
                      label="Heading size"
                      value={fonts.headingScale}
                      onChange={(headingScale) => setFonts((f) => ({ ...f, headingScale }))}
                    />
                    <FontSizeControl
                      label="Body size"
                      value={fonts.bodyScale}
                      onChange={(bodyScale) => setFonts((f) => ({ ...f, bodyScale }))}
                    />
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-5">
                  <div>
                    <Label>Colour</Label>
                    <p className="text-xs text-slate-500">
                      Recolours the card — the title and message text, plus the accent, buttons and
                      rule.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setAccent(null)}
                      aria-pressed={accent === null}
                      title="Design's own"
                      className={cn(
                        "size-8 rounded-full border-2 transition",
                        accent === null ? "border-slate-900" : "border-slate-200 hover:border-slate-400",
                      )}
                      style={{ background: selectedTemplate.theme.palette.accent }}
                    />
                    {ACCENTS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setAccent(c)}
                        aria-pressed={accent === c}
                        title={c}
                        className={cn(
                          "size-8 rounded-full border-2 transition",
                          accent === c ? "border-slate-900" : "border-slate-200 hover:border-slate-400",
                        )}
                        style={{ background: c }}
                      />
                    ))}
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-5">
                  <div>
                    <Label>Card shape</Label>
                    <p className="text-xs text-slate-500">
                      The outline the card — and your photo — sit in.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {SHAPES.map((s) => {
                      const on = previewDesign?.frame === s.frame;
                      // A photo has to live in a shape — remove it first.
                      const blocked = s.frame === "none" && Boolean(photoSrc);
                      return (
                        <button
                          key={s.frame}
                          type="button"
                          onClick={() => setFrame(s.frame)}
                          aria-pressed={on}
                          disabled={blocked}
                          title={
                            blocked
                              ? "Your photo needs a shape — remove the photo first, or use Full photo."
                              : undefined
                          }
                          className={cn(
                            "rounded-lg border px-3 py-1.5 text-sm transition",
                            on
                              ? "border-slate-900 font-medium text-slate-900"
                              : "border-slate-300 text-slate-600 hover:border-slate-400",
                            blocked && "cursor-not-allowed opacity-40 hover:border-slate-300",
                          )}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-5">
                  <div>
                    <Label>Shape colour</Label>
                    <p className="text-xs text-slate-500">
                      The fill behind the artwork, inside the shape. A photo
                      covers it.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShapeColor(null)}
                      aria-pressed={shapeColor === null}
                      title="Design's own"
                      className={cn(
                        "size-8 rounded-full border-2 transition",
                        shapeColor === null ? "border-slate-900" : "border-slate-200 hover:border-slate-400",
                      )}
                      style={{ background: selectedTemplate.theme.palette.bg }}
                    />
                    {SHAPE_FILLS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setShapeColor(c)}
                        aria-pressed={shapeColor === c}
                        title={c}
                        className={cn(
                          "size-8 rounded-full border-2 transition",
                          shapeColor === c ? "border-slate-900" : "border-slate-200 hover:border-slate-400",
                        )}
                        style={{ background: c }}
                      />
                    ))}
                  </div>
                </div>
                  </div>
                </details>
              ) : null}
            </CardContent>
          </Card>

          <section className="space-y-4" aria-labelledby="greeting-send-title">
            <div>
              <h2 id="greeting-send-title" className="text-lg font-semibold text-slate-900">
                3. Send
              </h2>
              <p className="text-sm text-slate-600">
                {signedOut
                  ? "Sign up free to share it on WhatsApp, download it or email it."
                  : "Save, then share it on WhatsApp, download it or email it from the card preview."}
              </p>
            </div>
          {print ? (
            <PrintBox
              print={print}
              animated={Boolean(findAnimatedBg(animatedBg))}
              dirty={dirty}
              onUseStill={() => setAnimatedBg(null)}
            />
          ) : null}

          {error ? (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          ) : null}

          <div className="flex items-center gap-3">
            <Button type="submit" size="lg" disabled={submitting || !title.trim() || (!dirty && !signedOut)}>
              {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
              {!dirty && justSaved && !signedOut ? "Saved" : submitLabel}
            </Button>
            <Link href={cancelHref}>
              <Button type="button" variant="ghost" size="lg">
                {dirty ? "Cancel" : "Back"}
              </Button>
            </Link>
          </div>
          </section>
        </div>

        {/* The card stays visible as the host scrolls — pinned below the sticky
            header (top-20 clears it). Kept compact so the whole card fits while
            pinned. This is the image the greeting becomes. */}
        <div className="lg:sticky lg:top-20 lg:self-start">
          {previewDesign && previewPalette && previewFonts ? (
            <div className="space-y-3">
              <p className="text-sm font-medium text-slate-700">Card preview</p>
              <GreetingCard
                design={previewDesign}
                palette={previewPalette}
                fonts={previewFonts}
                content={previewContent}
                art={previewArt}
                photoSrc={photoSrc}
                greetingId={greetingId}
                initialRecipients={initialRecipients}
                unsaved={dirty}
                templateId={selectedTemplate?.id}
                animatedBg={animatedBg}
                artChosen={Boolean(art)}
                onPhotoPan={setPhotoPan}
                initialMotion={initial?.motion}
                onMotionChange={setMotion}
                onSignUpGate={onSignUpGate}
              />
              <p className="text-center text-xs text-slate-500">
                {signedOut
                  ? "Sign up free to download, share or email it — your design is saved."
                  : "Save the greeting to keep it — download or share the image to send it."}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </form>
  );
}

/**
 * A compact colour dropdown for one line of card text, sitting in the field's
 * label row. A swatch dot shows the current pick; "Design's own" (null) keeps
 * the template's ink, which is also what the white-over-video treatment
 * falls back to — an explicit pick here wins over both (card/render.ts).
 */
function TextColorSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        aria-hidden
        className="size-3.5 shrink-0 rounded-full border border-slate-300"
        style={value ? { background: value } : undefined}
      />
      <select
        aria-label={label}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className="h-7 rounded-lg border border-slate-300 bg-white px-1.5 text-xs text-slate-600"
      >
        <option value="">Design&apos;s own</option>
        {TEXT_COLORS.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    </span>
  );
}

function ArtTile({
  label,
  art,
  palette,
  selected,
  onClick,
}: {
  label: string;
  art: string;
  palette: ArtPalette;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      title={label}
      className={cn(
        "overflow-hidden rounded-lg border-2 text-left transition",
        selected ? "border-slate-900" : "border-slate-200 hover:border-slate-300",
      )}
    >
      <div className="h-12">
        <CoverArt art={art} palette={palette} />
      </div>
      <p className="truncate px-1.5 py-1 text-[11px] text-slate-600">{label}</p>
    </button>
  );
}

/** Print & mail, visible before the host goes looking for it. A card on a
 *  video background can't be printed: say so and offer the one-click fix. */
function PrintBox({
  print,
  animated,
  dirty,
  onUseStill,
}: {
  print: { checked?: boolean; onChange?: (v: boolean) => void; href?: string };
  animated: boolean;
  dirty: boolean;
  onUseStill: () => void;
}) {
  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-950">
      <p className="flex items-center gap-2 font-semibold">
        <Printer className="size-4" aria-hidden />
        Print and mail it
      </p>
      {animated ? (
        <>
          <p className="mt-1">{ANIMATED_PRINT_MESSAGE}</p>
          <Button type="button" variant="outline" size="sm" className="mt-2 min-h-11 rounded-full bg-white" onClick={onUseStill}>
            Use a still background
          </Button>
        </>
      ) : print.href ? (
        <>
          <p className="mt-1">We print this card and mail it to the people you pick, or ship a box of cards to you.</p>
          {dirty ? (
            <p className="mt-2 text-xs font-medium">Save your changes first, then mail it.</p>
          ) : (
            <Link href={print.href}>
              <Button type="button" variant="outline" size="sm" className="mt-2 min-h-11 rounded-full bg-white">
                <Printer className="size-4" />
                Mail as printed cards
              </Button>
            </Link>
          )}
        </>
      ) : (
        <label className="mt-1 flex min-h-11 cursor-pointer items-start gap-2">
          <input
            type="checkbox"
            className="mt-1 size-4 accent-rose-600"
            checked={Boolean(print.checked)}
            onChange={(e) => print.onChange?.(e.target.checked)}
          />
          <span>
            After saving, take me to print and mail it: we print the card and post it to the people you pick, or ship a box of cards to you.
          </span>
        </label>
      )}
    </div>
  );
}
