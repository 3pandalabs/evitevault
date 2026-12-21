"use client";

// The recipient's view of a greeting card — the same canvas renderer the
// dashboard preview uses (lib/card/render), so what the host designed is what
// the recipient sees. Read-only on purpose: no download, no send, no motion
// picker — this page exists to show the moving version of the card the
// emailed attachment flattened, and nothing else.

import { findAnimatedBg, isLightClip } from "@/lib/animatedBg";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Template, ThemeOverrides } from "@/lib/api/host";
import { cardHasHindi, ensureCardFonts, loadImage, rasterizeSvg } from "@/lib/card/assets";
import { artRasterSize, drawCardToCanvas, type CardFonts } from "@/lib/card/render";
import {
  CARD_SIZES,
  resolveCardDesign,
  type CardContent,
  type CardPalette,
} from "@/lib/card/spec";
import { CoverArt } from "@/lib/coverArt";
import { motionForArt } from "@/lib/card/motion";
import { AnimatedOverlay } from "@/components/animated-overlay";

// A greeting whose template row has since been deleted still has a card to
// show — it falls back to the renderer's own quiet neutrals.
const FALLBACK_PALETTE: CardPalette = {
  bg: "#ffffff",
  surface: "#ffffff",
  text: "#1f2937",
  muted: "#6b7280",
  accent: "#b45309",
  accentText: "#ffffff",
};

export function GreetingView({
  title,
  message,
  hostDisplayName,
  templateTheme,
  themeOverrides,
  photoUrl,
  animatedBackgroundUrl,
}: {
  title: string;
  message: string | null;
  hostDisplayName: string | null;
  templateTheme: Template["theme"] | null;
  themeOverrides: ThemeOverrides | null;
  photoUrl: string | null;
  /** The presigned backdrop clip, or null. When set it plays INSIDE the card,
   *  clipped to its shape (exactly like the dashboard preview's
   *  AnimatedBackdrop) — not as a full-page video. The canvas then skips its
   *  opaque fill and hero banner (render.ts transparentBg) so the clip reads as
   *  the card's own background. */
  animatedBackgroundUrl: string | null;
}) {
  // Whether the card draws over a moving backdrop — drives the renderer's
  // transparent fill + light ink, same as the preview.
  const animated = Boolean(animatedBackgroundUrl);
  const darkInk = animated && isLightClip(findAnimatedBg(themeOverrides?.animatedBg)?.accent);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const artHostRef = useRef<HTMLDivElement>(null);
  const [artImg, setArtImg] = useState<HTMLImageElement | null>(null);
  const [photoImg, setPhotoImg] = useState<HTMLImageElement | null>(null);
  const [fontsReady, setFontsReady] = useState(false);

  // The same merge the dashboard form does, in the same order: template theme
  // first, the greeting's stored overrides on top, greeting-specific forcings
  // (no QR — there is nothing to link to beyond this page — no eyebrow) last.
  const palette: CardPalette = {
    ...FALLBACK_PALETTE,
    ...(templateTheme?.palette ?? {}),
    ...(themeOverrides?.palette ?? {}),
  };
  const fonts: CardFonts = {
    heading: themeOverrides?.fonts?.heading ?? templateTheme?.fonts.heading ?? "playfair",
    body: themeOverrides?.fonts?.body ?? templateTheme?.fonts.body ?? "inter",
    headingScale: themeOverrides?.fonts?.headingScale,
    bodyScale: themeOverrides?.fonts?.bodyScale,
  };
  // Cover-fit like the dashboard preview: the photo fills the chosen shape,
  // positioned by the host's saved drag offsets (themeOverrides.card.photo).
  const design = resolveCardDesign(templateTheme?.card, {
    ...(themeOverrides?.card ?? {}),
    showQr: false,
    eyebrow: "",
  });
  const art = themeOverrides?.art ?? templateTheme?.art ?? "plain";
  // The shape's own fill, coloured into the artwork's backdrop exactly as the
  // dashboard preview does (greeting-card.tsx) so the shape reads the same here.
  const artPalette = design.shapeFill ? { ...palette, bg: design.shapeFill } : palette;
  // The particle-motion layer. The host's saved pick, or the art's own default
  // when they never changed it — the same value the preview and the emailed GIF
  // used, which is the whole point of this page (the video backdrop and the
  // motion are what a flattened attachment can't carry).
  const motion = themeOverrides?.motion ?? motionForArt(art);
  const content: CardContent = {
    title,
    hostName: hostDisplayName,
    hostPrefix: "From",
    dateLine: "",
    timeLine: null,
    locationName: null,
    message,
    url: "",
  };
  const hindi = cardHasHindi(content);

  useEffect(() => {
    let cancelled = false;
    ensureCardFonts([fonts.heading, fonts.body], hindi).finally(() => {
      if (!cancelled) setFontsReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [fonts.heading, fonts.body, hindi]);

  useEffect(() => {
    if (!photoUrl) return;
    let cancelled = false;
    loadImage(photoUrl)
      .then((img) => {
        if (!cancelled) setPhotoImg(img);
      })
      .catch(() => {
        /* an expired or blocked photo URL leaves the artwork in place */
      });
    return () => {
      cancelled = true;
    };
  }, [photoUrl]);

  const { width: rasterW, height: rasterH } = artRasterSize(design);
  useEffect(() => {
    let cancelled = false;
    const svg = artHostRef.current?.querySelector("svg");
    if (!svg) return;
    rasterizeSvg(svg as SVGSVGElement, rasterW, rasterH)
      .then((img) => {
        if (!cancelled) setArtImg(img);
      })
      .catch(() => {
        /* falls back to the flat accent wash — not worth an error */
      });
    return () => {
      cancelled = true;
    };
  }, [art, rasterW, rasterH]);

  // One stable key for everything the drawing reads — the objects above are
  // rebuilt every render and would defeat the memo as deps.
  const themeKey = JSON.stringify({ palette, fonts, design, art });

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cssWidth = canvas.parentElement?.clientWidth ?? 0;
    if (!cssWidth) return;
    const { width: W } = CARD_SIZES[design.ratio];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    drawCardToCanvas(
      canvas,
      { design, palette, fonts, content, assets: { photo: photoImg, art: artImg, qr: null } },
      (cssWidth * dpr) / W,
      { transparentBg: animated, heroArt: Boolean(themeOverrides?.art), darkInk },
    );
    canvas.style.width = "100%";
    canvas.style.height = "auto";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, message, hostDisplayName, animated, artImg, photoImg, themeKey, darkInk]);

  useEffect(() => {
    redraw();
  }, [redraw, fontsReady]);

  useEffect(() => {
    const parent = canvasRef.current?.parentElement;
    if (!parent || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => redraw());
    ro.observe(parent);
    return () => ro.disconnect();
  }, [redraw]);

  return (
    <div className="relative isolate mx-auto w-full max-w-[400px]">
      {/* Source for the rasteriser — hidden from view and assistive tech. */}
      <div
        aria-hidden
        ref={artHostRef}
        className="pointer-events-none absolute h-0 w-0 overflow-hidden"
      >
        <CoverArt art={art} palette={artPalette} />
      </div>
      {/* overflow-hidden clips the backdrop clip + motion overlay to the card's
          rounded corners, the way the dashboard preview's wrapper does; isolate
          resolves the backdrop's -z-10 against THIS box (so it sits behind the
          canvas but inside the card, not under the page); the shadow and ring
          live here so they aren't clipped with it. */}
      <div className="relative isolate overflow-hidden rounded-2xl shadow-2xl ring-1 ring-black/10">
        {/* The backdrop clip, clipped to the card — same markup as the dashboard
            preview's AnimatedBackdrop, fed the API's presigned URL directly. */}
        {animatedBackgroundUrl ? (
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
            <video
              src={animatedBackgroundUrl}
              autoPlay
              muted
              loop
              playsInline
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-white/15" />
          </div>
        ) : null}
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={title}
          className="relative block w-full rounded-2xl"
        />
        {/* The motion layer the emailed image flattened away — composited over
            the static card just like the dashboard preview (greeting-card.tsx). */}
        <AnimatedOverlay kind={motion} color={palette.accent} />
      </div>
    </div>
  );
}
