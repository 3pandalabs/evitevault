"use client";

// Everything the renderer needs but cannot draw itself: decoded images, the
// template's SVG artwork turned into a bitmap, and fonts that are actually
// loaded before the first stroke of text.

import QRCode from "qrcode";
import { FONT_STACKS, googleFontsHrefFor, hindiFamily, hindiFontsHref } from "../fontStacks";
import { hasDevanagari, HINDI_SAMPLE } from "../hindi/script";

/**
 * Decodes an image for the canvas.
 *
 * `crossOrigin` matters more than it looks: an image drawn from another origin
 * without CORS taints the canvas, and the taint only announces itself later, as
 * a SecurityError from toBlob() when the host clicks Export. Photos come back
 * from R2 as presigned URLs on a different origin, so the bucket must send
 * `Access-Control-Allow-Origin` for the web app — see infra/RUNBOOK.md. Local
 * blob: URLs are same-origin and unaffected, which is why a card exports fine
 * right after upload and fails the next day if the CORS rule is missing.
 */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:/i.test(src)) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image_load_failed"));
    img.src = src;
  });
}

/**
 * Rasterises a template's cover artwork straight from the `<svg>` React
 * already rendered.
 *
 * Reusing the live element is the point: the twelve artworks in lib/coverArt
 * stay the single definition of what a template looks like, and the card can
 * never drift from the invitation page the way a hand-ported canvas copy of
 * each pattern would. Serialise, hand it to an <img> as a data URL, draw.
 */
export function rasterizeSvg(
  svg: SVGSVGElement,
  width: number,
  height: number,
): Promise<HTMLImageElement> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(Math.round(width)));
  clone.setAttribute("height", String(Math.round(height)));
  // The component sizes itself to its container with inline styles and a class;
  // inside a standalone SVG document both are noise, and the class would refer
  // to a stylesheet that isn't there.
  clone.removeAttribute("style");
  clone.removeAttribute("class");

  const markup = new XMLSerializer().serializeToString(clone);
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`);
}

/**
 * The invitation's QR code, ready to draw.
 *
 * Same settings as the standalone QR panel on the event page: error correction
 * M, because these end up printed, stuck to walls and photographed at an angle,
 * and the URL is short enough that the redundancy costs no useful density.
 *
 * Rendered transparent (`light: "#0000"`) so the card can paint its own quiet
 * zone in the right place; 512px so it stays crisp at 2× export scale. `dark`
 * takes the theme's ink rather than pure black — still far past the contrast a
 * scanner needs, and it stops the code reading as a sticker someone dropped on
 * the design.
 */
export function loadQrCode(url: string, dark: string): Promise<HTMLImageElement> {
  return QRCode.toDataURL(url, {
    errorCorrectionLevel: "M",
    margin: 0,
    width: 512,
    color: { dark, light: "#0000" },
  }).then(loadImage);
}

// The family name as CSS knows it, pulled off the front of the stack so the
// allowlist in fontStacks.ts stays the only place a font is named.
function familyName(key: string): string {
  return (FONT_STACKS[key] ?? FONT_STACKS.inter).split(",")[0].replace(/['"]/g, "").trim();
}

const STYLESHEET_ID = "rsvpvault-card-fonts";

// Stylesheets for cards with Hindi, one per set of families and kept once
// added (the shared <link> above swaps its address as fonts change). The
// promise settles when the browser has read it, can't, or takes too long.
const sheets = new Map<string, Promise<void>>();

function loadSheet(href: string): Promise<void> {
  let ready = sheets.get(href);
  if (!ready) {
    ready = new Promise<void>((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.onload = () => resolve();
      link.onerror = () => {
        link.remove();
        sheets.delete(href); // offline: a later draw may try again
        resolve();
      };
      setTimeout(resolve, 6000);
      document.head.appendChild(link);
    });
    sheets.set(href, ready);
  }
  return ready;
}

/** Whether any of the words a card draws are Hindi (ensureCardFonts' `hindi`). */
export function cardHasHindi(
  content: { title: string; hostName?: string | null; locationName?: string | null; message?: string | null },
  eyebrow = "",
): boolean {
  return [eyebrow, content.title, content.hostName, content.locationName, content.message].some(hasDevanagari);
}

/**
 * Guarantees the chosen fonts are ready before drawing.
 *
 * `hindi` = the card has Hindi words (cardHasHindi): the matching Devanagari
 * fonts load too. Without it nothing extra is requested.
 *
 * Canvas takes fonts from `document.fonts`, and an unloaded family silently
 * falls back — so a card drawn a beat too early renders in Times, looks wrong,
 * and looks right after any change forces a redraw. Await this before the first
 * draw and after every font switch.
 */
export async function ensureCardFonts(families: string[], hindi = false): Promise<void> {
  if (typeof document === "undefined") return;

  const href = googleFontsHrefFor(families);
  let link = document.getElementById(STYLESHEET_ID) as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.id = STYLESHEET_ID;
    link.rel = "stylesheet";
    document.head.appendChild(link);
  }
  if (link.href !== href) link.href = href;

  // Every weight the renderer asks for, by name: document.fonts.load resolves
  // immediately for a weight nobody requested, which would let a 600 title draw
  // as a synthesised bold of the 400 face.
  await Promise.all(
    families.flatMap((f) =>
      [400, 500, 600].map((w) =>
        document.fonts.load(`${w} 64px "${familyName(f)}"`).catch(() => []),
      ),
    ),
  );
  const hindiHref = hindiFontsHref(families, hindi ? HINDI_SAMPLE : null);
  if (hindiHref) {
    // fonts.load knows only faces whose stylesheet has arrived, and fetches a
    // face only if the sample text falls in its unicode-range. The Latin fonts
    // go through the same wait: a Hindi card has English lines too (the date).
    await Promise.all([loadSheet(hindiHref), loadSheet(href)]);
    await Promise.all(
      families.flatMap((f) =>
        [400, 500, 600].flatMap((w) => [
          document.fonts.load(`${w} 64px "${hindiFamily(f)}"`, HINDI_SAMPLE).catch(() => []),
          document.fonts.load(`${w} 64px "${familyName(f)}"`).catch(() => []),
        ]),
      ),
    );
  }
  await document.fonts.ready;
}
