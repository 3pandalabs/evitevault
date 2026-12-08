"use client";

import { Loader2, Printer } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PrintPreview } from "@/components/print/PrintPreview";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { ApiError } from "@/lib/api/browser";
import {
  cancelPrintOrder,
  getPrintInfo,
  getPrintQuote,
  presignDownload,
  startPrintCheckout,
  uploadPrintArtwork,
  verifyPrintAddresses,
  type EventSummary,
  type PrintInfo,
  type PrintMode,
  type PrintOrderView,
  type PrintProductId,
  type PrintQuote,
  type Template,
} from "@/lib/api/host";
import { useInAndroidApp } from "@/lib/appPayments";
import { ensureCardFonts, loadImage, loadQrCode, rasterizeSvg } from "@/lib/card/assets";
import { renderPrintPng } from "@/lib/card/print";
import { artRasterSize, type CardInput } from "@/lib/card/render";
import { qrInkFor } from "@/lib/card/spec";
import { CoverArt } from "@/lib/coverArt";
import {
  CHECKOUT_ERROR_TEXT,
  CUTOFF_TEXT,
  deliveryWindowText,
  dollars,
  ORDER_STATE_TEXT,
  PIECE_STATE_TEXT,
  printArtSize,
  printCardParts,
  shortDay,
  snapCardCount,
} from "@/lib/printOrder";
import { cn } from "@/lib/utils";
import { ExtraPanel } from "../../extra-panel";
import { EXTRA_HUE, HUES } from "../../palette";
import { templatesById } from "../../studio";

// "Order printed cards" (printed cards plan, PR 4). US only, website only:
// inside the Android app (a TWA) it renders nothing, because the app takes no
// payments (lib/appPayments.ts). Owner only. The API decides whether printing
// is on (PRINT_US); on its 404 this renders nothing.
//
//   Mail to each guest  a 6x9 postcard to every guest with an address (Lob)
//   Ship to me          a box of two-sided 5x7 cards to the host, packs of 10 (Gelato)
//
// The card is drawn by the same renderer as the designer, at print size
// (renderPrintPng), uploaded to R2, and turned into PDFs by the API. Nothing
// is printed until Stripe says it's paid.

type EventRow = EventSummary & Record<string, unknown>;

const MODE_LABEL: Record<PrintMode, string> = { mail_to_guests: "Mail to each guest", ship_to_host: "Ship to me" };

export function PrintOrderCard({ event, isOwner }: { event: EventRow; isOwner: boolean }) {
  const inApp = useInAndroidApp();
  const [info, setInfo] = useState<PrintInfo | null>(null);
  const [loaded, setLoaded] = useState(false);

  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!isOwner || inApp) return;
    let live = true;
    getPrintInfo(event.id)
      .catch(() => null)
      .then((i) => {
        if (!live) return;
        setInfo(i);
        setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [isOwner, inApp, event.id, version]);

  if (!isOwner || inApp || !loaded || !info) return null;
  const anyAvailable = info.modes.mail_to_guests.available || info.modes.ship_to_host.available;
  if (!anyAvailable && info.orders.length === 0) return null;

  return (
    <div id="print">
      <ExtraPanel
        title="Order printed cards"
        icon={Printer}
        hue={EXTRA_HUE.print}
        description="Your invitation printed and mailed to each guest, or shipped to you."
        status={info.orders.length ? `${info.orders.length} order${info.orders.length === 1 ? "" : "s"}` : undefined}
        on={info.orders.length > 0}
        defaultOpen={typeof window !== "undefined" && window.location.hash === "#print"}
      >
        {anyAvailable ? <PrintOrderForm event={event} info={info} onChanged={reload} /> : null}
        {info.orders.length ? <OrderList eventId={event.id} orders={info.orders} onChanged={reload} /> : null}
      </ExtraPanel>
    </div>
  );
}

function PrintOrderForm({ event, info, onChanged }: { event: EventRow; info: PrintInfo; onChanged: () => void }) {
  const [mode, setMode] = useState<PrintMode>(info.modes.mail_to_guests.available ? "mail_to_guests" : "ship_to_host");
  const [orientation, setOrientation] = useState<"print-6x9" | "print-6x9-landscape">("print-6x9");
  const product: PrintProductId = mode === "ship_to_host" ? "print-5x7" : orientation;
  const [sendDate, setSendDate] = useState(info.today);
  const shipMin = info.modes.ship_to_host.minCards;
  const shipStep = info.modes.ship_to_host.cardStep ?? 10;
  // What's typed; the quote and the order use the snapped count (packs of 10).
  const [qtyText, setQtyText] = useState(String(snapCardCount(10, shipMin, shipStep)));
  const quantity = snapCardCount(Number(qtyText), shipMin, shipStep);
  const [backMessage, setBackMessage] = useState(info.defaultBackMessage);
  const [ship, setShip] = useState({
    name: info.hostAddress?.name ?? "",
    addressLine1: info.hostAddress?.line1 ?? "",
    addressLine2: info.hostAddress?.line2 ?? "",
    city: info.hostAddress?.city ?? "",
    region: info.hostAddress?.region ?? "",
    postalCode: info.hostAddress?.postalCode ?? "",
  });
  const [rawQuote, setQuote] = useState<PrintQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "order" | "verify">(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const artHost = useRef<HTMLDivElement>(null);
  const card = usePrintCard(event, product, artHost);

  const ready = info.guests.ready.length;
  const quoteQty = mode === "mail_to_guests" ? ready : quantity;

  const quoteWanted = info.modes[mode].available && quoteQty >= 1;
  useEffect(() => {
    if (!quoteWanted) return;
    let live = true;
    const t = setTimeout(() => {
      getPrintQuote(event.id, mode, sendDate, quoteQty)
        .then((q) => {
          if (!live) return;
          setQuote(q);
          setQuoteError(null);
        })
        .catch((err) => {
          if (!live) return;
          setQuote(null);
          setQuoteError(err instanceof ApiError ? CHECKOUT_ERROR_TEXT[err.code] ?? "Couldn't get a price." : "Couldn't get a price.");
        });
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [event.id, mode, sendDate, quoteQty, quoteWanted]);
  // A quote for another mode or quantity is never shown.
  const quote = quoteWanted && rawQuote && rawQuote.mode === mode && rawQuote.quantity === quoteQty ? rawQuote : null;

  const blocked = quote?.cutoff.result === "block";
  const canOrder =
    info.modes[mode].available &&
    !!quote &&
    quote.totalCents !== undefined &&
    !blocked &&
    !!card.input &&
    (mode === "mail_to_guests" ? ready > 0 : quantity >= shipMin && quantity % shipStep === 0);

  async function order() {
    if (!card.input) return;
    setBusy("order");
    setError(null);
    try {
      const png = await renderPrintPng(card.input, product);
      const artworkKey = await uploadPrintArtwork(event.id, png);
      const { checkoutUrl } = await startPrintCheckout(event.id, {
        mode,
        product,
        sendDate,
        artworkKey,
        backMessage: backMessage.trim() || null,
        ...(mode === "mail_to_guests" ? {} : { quantity, shipTo: { ...ship, addressLine2: ship.addressLine2 || null } }),
      });
      window.location.assign(checkoutUrl);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(CHECKOUT_ERROR_TEXT[code] ?? "Couldn't open checkout. Please try again.");
      setBusy(null);
    }
  }

  async function verify() {
    setBusy("verify");
    setNote(null);
    try {
      const r = await verifyPrintAddresses(event.id);
      setNote(
        r.checked === 0
          ? "Every address is already checked."
          : `Checked ${r.checked}: ${r.deliverable} deliverable${r.undeliverable ? `, ${r.undeliverable} the post office can't deliver to` : ""}.`,
      );
      onChanged();
    } catch {
      setNote("Couldn't check the addresses right now.");
    } finally {
      setBusy(null);
    }
  }

  const h = HUES[EXTRA_HUE.print];

  return (
    <div className="space-y-5">
      {/* Mode */}
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How to send them">
        {(["mail_to_guests", "ship_to_host"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            disabled={!info.modes[m].available}
            onClick={() => setMode(m)}
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm font-medium",
              mode === m ? h.solid : "border-zinc-200 bg-white text-zinc-800",
              !info.modes[m].available && "opacity-50",
            )}
          >
            {MODE_LABEL[m]}
            {m === "ship_to_host" ? ` (packs of ${shipStep})` : ""}
          </button>
        ))}
      </div>
      <p className="text-sm text-zinc-700">
        {mode === "mail_to_guests"
          ? `A 6 x 9 in postcard with your invitation on the front, mailed First Class to each guest with an address. ${dollars(info.modes.mail_to_guests.unitCents)} a card, tax and postage included.`
          : `5 x 7 in cards printed on both sides, with envelopes, in packs of ${shipStep}, shipped to you in one box. ${dollars(info.modes.ship_to_host.unitCents)} a card (${dollars(info.modes.ship_to_host.unitCents * shipStep)} a pack), tax and shipping included.`}
      </p>

      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          {card.input ? (
            <PrintPreview card={card.input} product={product} />
          ) : (
            <div className="flex aspect-[2/3] items-center justify-center rounded-md bg-zinc-50">
              <Loader2 className="size-5 animate-spin text-zinc-400" aria-label="Drawing your card" />
            </div>
          )}
          {/* The template's artwork, rendered once so it can be rasterized at print size. */}
          <div ref={artHost} aria-hidden className="pointer-events-none absolute h-0 w-0 overflow-hidden">
            <CoverArt art={card.art} palette={card.palette} />
          </div>
          {mode === "mail_to_guests" ? (
            <div className="flex gap-2">
              {(["print-6x9", "print-6x9-landscape"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => setOrientation(o)}
                  aria-pressed={orientation === o}
                  className={cn("min-h-11 rounded-full border px-3 text-sm", orientation === o ? h.pill : "border-zinc-200 bg-white")}
                >
                  {o === "print-6x9" ? "Portrait" : "Landscape"}
                </button>
              ))}
            </div>
          ) : null}
          <p className="text-xs text-zinc-600">
            To change the design, edit it in{" "}
            <Link className="underline" href={`/dashboard/events/${event.id}/design`}>
              Design the card
            </Link>
            .
          </p>
        </div>

        <div className="min-w-0 space-y-4">
          {mode === "mail_to_guests" ? (
            <div className="space-y-2 text-sm">
              <p className="font-medium text-zinc-900">
                {ready} guest{ready === 1 ? "" : "s"} with a mailing address
              </p>
              {info.guests.missing.length ? (
                <p className="text-zinc-700">
                  {info.guests.missing.length} without a complete address (
                  {info.guests.missing
                    .slice(0, 5)
                    .map((g) => g.name)
                    .join(", ")}
                  {info.guests.missing.length > 5 ? ", ..." : ""}).{" "}
                  <Link className="underline" href={`/dashboard/events/${event.id}?tab=guests`}>
                    Add their addresses
                  </Link>
                  , or turn on &ldquo;Mailing address&rdquo; on the RSVP form in Extras.
                </p>
              ) : null}
              {info.guests.undeliverable.length ? (
                <p className="text-amber-900">
                  {info.guests.undeliverable.length} address{info.guests.undeliverable.length === 1 ? "" : "es"} the post office
                  can&apos;t deliver to ({info.guests.undeliverable.map((g) => g.name).join(", ")}): left out.{" "}
                  <Link className="underline" href={`/dashboard/events/${event.id}?tab=guests`}>
                    Fix them
                  </Link>
                </p>
              ) : null}
              {ready > 0 ? (
                <Button variant="outline" className="min-h-11 rounded-full" disabled={busy !== null} onClick={verify}>
                  {busy === "verify" ? <Loader2 className="size-4 animate-spin" /> : null}
                  Check addresses with the post office
                </Button>
              ) : null}
              {note ? <p className="text-zinc-700">{note}</p> : null}
            </div>
          ) : (
            <fieldset className="grid gap-2 text-sm">
              <legend className="mb-1 font-medium text-zinc-900">Ship to</legend>
              <Input aria-label="Name" placeholder="Name" value={ship.name} onChange={(e) => setShip({ ...ship, name: e.target.value })} />
              <Input
                aria-label="Street address"
                placeholder="Street address"
                value={ship.addressLine1}
                onChange={(e) => setShip({ ...ship, addressLine1: e.target.value })}
              />
              <Input
                aria-label="Apartment, suite (optional)"
                placeholder="Apartment, suite (optional)"
                value={ship.addressLine2}
                onChange={(e) => setShip({ ...ship, addressLine2: e.target.value })}
              />
              <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-2">
                <Input aria-label="City" placeholder="City" value={ship.city} onChange={(e) => setShip({ ...ship, city: e.target.value })} />
                <Input
                  aria-label="State"
                  placeholder="State"
                  maxLength={2}
                  value={ship.region}
                  onChange={(e) => setShip({ ...ship, region: e.target.value.toUpperCase() })}
                />
                <Input
                  aria-label="ZIP code"
                  placeholder="ZIP"
                  inputMode="numeric"
                  maxLength={10}
                  value={ship.postalCode}
                  onChange={(e) => setShip({ ...ship, postalCode: e.target.value })}
                />
              </div>
              <label className="mt-2 flex items-center gap-2">
                <span className="text-zinc-800">How many cards</span>
                <Input
                  type="number"
                  className="w-24"
                  min={shipMin}
                  max={2000}
                  step={shipStep}
                  value={qtyText}
                  onChange={(e) => setQtyText(e.target.value)}
                  onBlur={() => setQtyText(String(quantity))}
                />
                <span className="text-xs text-zinc-600">in packs of {shipStep}</span>
              </label>
            </fieldset>
          )}

          <label className="block text-sm">
            <span className="font-medium text-zinc-900">{mode === "mail_to_guests" ? "Mail on" : "Send to the printer on"}</span>
            <Input type="date" className="mt-1" min={info.today} value={sendDate} onChange={(e) => setSendDate(e.target.value)} />
          </label>

          <label className="block text-sm">
            <span className="font-medium text-zinc-900">Message on the back</span>
            <Textarea className="mt-1" rows={4} maxLength={500} value={backMessage} onChange={(e) => setBackMessage(e.target.value)} />
            <span className="text-xs text-zinc-600">
              {mode === "mail_to_guests"
                ? "The guest's address and postage go on the right half of the back."
                : "Printed in the middle of the back of each card."}
            </span>
          </label>

          {/* One total, tax included, and when it arrives. */}
          <div className="rounded-xl border border-zinc-200 bg-white p-3 text-sm" aria-live="polite">
            {quote && quote.totalCents !== undefined ? (
              <>
                <p className="text-base font-semibold text-zinc-900">
                  Total {dollars(quote.totalCents)}{" "}
                  <span className="text-sm font-normal text-zinc-600">
                    for {quote.quantity} card{quote.quantity === 1 ? "" : "s"}, tax included
                  </span>
                </p>
                <p className="text-zinc-700">
                  {deliveryWindowText(quote.delivery.earliest, quote.delivery.latest)}
                  {quote.delivery.estimated ? " (estimate)" : ""}.
                </p>
                {quote.testMode ? <p className="text-xs text-zinc-600">Test mode: you&apos;ll be charged 50 cents and nothing is mailed.</p> : null}
              </>
            ) : quoteError ? (
              <p className="text-red-700">{quoteError}</p>
            ) : quoteQty < 1 ? (
              <p className="text-zinc-700">Add guests&apos; mailing addresses to see a price.</p>
            ) : (
              <Loader2 className="size-4 animate-spin text-zinc-400" aria-label="Getting a price" />
            )}
          </div>

          {quote && quote.cutoff.result !== "ok" ? (
            <div className={cn("rounded-xl border p-3 text-sm", blocked ? "border-rose-200 bg-rose-50 text-rose-900" : "border-amber-200 bg-amber-50 text-amber-900")}>
              <p>{CUTOFF_TEXT[quote.cutoff.reason ?? ""] ?? "The cards may not arrive before the event."}</p>
              {blocked ? (
                <Link
                  href={`/dashboard/events/${event.id}?tab=guests`}
                  className={cn("mt-2 inline-flex min-h-11 items-center rounded-full px-4 font-medium", HUES.emerald.solid)}
                >
                  Send the digital invite now
                </Link>
              ) : null}
            </div>
          ) : null}

          <Button className={cn("min-h-11 w-full rounded-full", h.solid)} disabled={!canOrder || busy !== null} onClick={order}>
            {busy === "order" ? <Loader2 className="size-4 animate-spin" /> : null}
            {quote?.totalCents !== undefined ? `Order and pay ${dollars(quote.totalCents)}` : "Order and pay"}
          </Button>
          {card.error ? <p className="text-sm text-amber-800">{card.error}</p> : null}
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          <p className="text-xs text-zinc-600">
            Paid by card on the next page (Stripe). Nothing is printed until the payment goes through. US addresses only.
          </p>
        </div>
      </div>
    </div>
  );
}

function OrderList({ eventId, orders, onChanged }: { eventId: string; orders: PrintOrderView[]; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function cancel(o: PrintOrderView) {
    if (!window.confirm("Cancel this order? Whatever hasn't been mailed yet is refunded.")) return;
    setBusy(o.id);
    setError(null);
    try {
      await cancelPrintOrder(eventId, o.id);
      onChanged();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(code === "not_cancellable" ? "It's too late to cancel this order." : code === "try_again" ? "It's being sent to the printer right now. Try again in a minute." : "Couldn't cancel. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-6 space-y-3">
      <p className="text-sm font-semibold text-zinc-900">Your print orders</p>
      {orders.map((o) => (
        <div key={o.id} className="rounded-xl border border-zinc-200 bg-white p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium text-zinc-900">
              {o.mode === "mail_to_guests" ? `${o.quantity} postcards to guests` : `${o.quantity} cards to ${o.shipTo?.name ?? "you"}`} ·{" "}
              {dollars(o.totalCents)}
              {o.testMode ? " (test)" : ""}
            </p>
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-800">{ORDER_STATE_TEXT[o.state] ?? o.state}</span>
          </div>
          <p className="text-zinc-600">
            {o.mode === "mail_to_guests" ? "Mails" : "To the printer"} {shortDay(o.sendDate)}
            {o.trackingUrl ? (
              <>
                {" · "}
                <a className="underline" href={o.trackingUrl} target="_blank" rel="noreferrer">
                  Track it
                </a>
              </>
            ) : null}
          </p>
          {o.items.length ? (
            <details className="mt-2">
              <summary className="cursor-pointer text-zinc-700">Each guest</summary>
              <ul className="mt-1 space-y-1">
                {o.items.map((i) => (
                  <li key={i.id} className="flex flex-wrap justify-between gap-2">
                    <span className="min-w-0 truncate">
                      {i.name} <span className="text-zinc-500">({i.city}, {i.region})</span>
                    </span>
                    <span className={cn(i.status === "returned" || i.status === "failed" ? "text-rose-700" : "text-zinc-700")}>
                      {PIECE_STATE_TEXT[i.status] ?? i.status}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {o.cancellable ? (
            <Button variant="outline" className="mt-2 min-h-11 rounded-full" disabled={busy !== null} onClick={() => cancel(o)}>
              {busy === o.id ? <Loader2 className="size-4 animate-spin" /> : null}
              Cancel order
            </Button>
          ) : null}
        </div>
      ))}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
    </div>
  );
}

/**
 * The event's card as a CardInput at print size: same design, palette, fonts
 * and words as the designer, with the cover art rasterized at print width and
 * the cover photo and QR code loaded. null until everything is ready.
 */
function usePrintCard(event: EventRow, product: PrintProductId, artHost: React.RefObject<HTMLDivElement | null>) {
  const [templateId] = useState(() => (event.templateId as string | null | undefined) ?? null);
  const [template, setTemplate] = useState<Template | null>(null);
  const [input, setInput] = useState<CardInput | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void templatesById().then((m) => {
      if (live) setTemplate(templateId ? m.get(templateId) ?? null : null);
    });
    return () => {
      live = false;
    };
  }, [templateId]);

  const parts = useMemo(
    () => printCardParts(event, template, typeof window !== "undefined" ? window.location.origin : "https://rsvpvault.3pandalabs.com"),
    [event, template],
  );

  useEffect(() => {
    let live = true;
    (async () => {
      await ensureCardFonts([parts.fonts.heading, parts.fonts.body]);
      const coverKey = event.coverImageKey;
      const photoUrl = coverKey ? await presignDownload(coverKey).then((r) => r.url).catch(() => null) : null;
      // Wait a frame so the hidden CoverArt has rendered for the current art.
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const svg = artHost.current?.querySelector("svg");
      const size = printArtSize(artRasterSize(parts.design), parts.design, product);
      const [photo, art, qr] = await Promise.all([
        photoUrl ? loadImage(photoUrl).catch(() => null) : Promise.resolve(null),
        svg ? rasterizeSvg(svg as SVGSVGElement, size.width, size.height).catch(() => null) : Promise.resolve(null),
        parts.design.showQr ? loadQrCode(parts.qrUrl, qrInkFor(parts.palette)).catch(() => null) : Promise.resolve(null),
      ]);
      if (!live) return;
      if (coverKey && !photo) setError("Your cover photo couldn't be loaded, so the card is drawn without it.");
      setInput({ design: parts.design, palette: parts.palette, fonts: parts.fonts, content: parts.content, assets: { photo, art, qr } });
    })().catch(() => {
      if (live) setError("Couldn't draw your card. Reload the page and try again.");
    });
    return () => {
      live = false;
    };
  }, [parts, product, event.coverImageKey, artHost]);

  return { input, error, art: parts.art, palette: parts.palette };
}
