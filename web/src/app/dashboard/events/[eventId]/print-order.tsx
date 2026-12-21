"use client";

import { Loader2, Printer } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PrintPreview } from "@/components/print/PrintPreview";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { ApiError } from "@/lib/api/browser";
import { HandOutPacks, PackLine, PeopleChooser, PriceSummary, SaveForLater, type AddressFields } from "@/components/print/MixedOrder";
import {
  cancelPrintOrder,
  getMixedPrintQuote,
  getPrintInfo,
  presignDownload,
  startMixedPrintCheckout,
  updateGuest,
  uploadPrintArtwork,
  verifyPrintAddresses,
  type EventSummary,
  type MixedPrintQuote,
  type PrintInfo,
  type PrintOrderView,
  type PrintProductId,
  type Template,
  type UnmailablePerson,
  deletePrintDraftRemote,
  savePrintDraftRemote,
  addGuests,
} from "@/lib/api/host";
import { usePaymentsAllowed } from "@/lib/appPayments";
import { useMe } from "../../me-context";
import { parsePrintDraft, restoreMailIt, type PrintDraft, type PrintShipTo } from "@/lib/printDraft";
import { cardHasHindi, ensureCardFonts, loadImage, loadQrCode, rasterizeSvg } from "@/lib/card/assets";
import { renderPrintPng } from "@/lib/card/print";
import { artRasterSize, type CardInput } from "@/lib/card/render";
import { qrInkFor } from "@/lib/card/spec";
import { CoverArt } from "@/lib/coverArt";
import {
  CHECKOUT_ERROR_TEXT,
  CUTOFF_TEXT,
  defaultMailChoice,
  dollars,
  mailedPeople,
  ORDER_STATE_TEXT,
  PIECE_STATE_TEXT,
  printArtSize,
  printCardParts,
  shortDay,
  snapCardCount,
  toggleSelection,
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
// ONE order, a choice per guest (mixed orders, migration 0029):
//   Mail it        a 6x9 postcard to that guest (Lob); the default for every
//                  guest with a complete, deliverable address
//   Don't mail     no paper (the digital invitation is not touched); a
//                  missing address can be added right here, one guest at a time
// plus, optionally, "Also send me cards to hand out myself": two-sided 5x7
// cards shipped to the host in packs of 10 (Gelato). One price, one checkout.
//
// The card is drawn by the same renderer as the designer, at print size
// (renderPrintPng), uploaded to R2, and turned into PDFs by the API. Nothing
// is printed until Stripe says it's paid.

type EventRow = EventSummary & Record<string, unknown>;

export function PrintOrderCard({ event, isOwner }: { event: EventRow; isOwner: boolean }) {
  // Website only, and never in a free-only market (India).
  const paymentsOk = usePaymentsAllowed(useMe());
  const inApp = !paymentsOk;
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
        description="Your invitation printed: mailed to the guests you pick, and cards shipped to you to hand out."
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
  const mailAvailable = info.modes.mail_to_guests.available;
  const shipAvailable = info.modes.ship_to_host.available;
  // "Save for later": choices kept on the server, any device (lib/printDraft.ts).
  const readyIds = info.guests.ready.map((p) => p.id);
  const [draft] = useState(() => parsePrintDraft(info.draft, info.today));
  const [savedAt, setSavedAt] = useState<string | null>(draft?.savedAt ?? null);
  const [restored, setRestored] = useState(!!draft);
  const [saveFailed, setSaveFailed] = useState(false);
  const [orientation, setOrientation] = useState<"print-6x9" | "print-6x9-landscape">(draft?.orientation ?? "print-6x9");
  const [sendDate, setSendDate] = useState(draft?.sendDate ?? info.today);
  const shipMin = info.modes.ship_to_host.minCards;
  const shipStep = info.modes.ship_to_host.cardStep ?? 10;
  // Per guest: "Mail it" (default with a complete, deliverable address) or "Don't mail".
  const [mailIt, setMailIt] = useState<Set<string>>(() => (draft ? restoreMailIt(draft, readyIds, mailAvailable) : defaultMailChoice(readyIds, mailAvailable)));
  // Cards to hand out myself (packs of 10, shipped to the host), in the same order.
  const [packOn, setPackOn] = useState(draft ? draft.packOn : !mailAvailable && shipAvailable);
  const [qtyText, setQtyText] = useState(draft?.qtyText ?? String(snapCardCount(10, shipMin, shipStep)));
  const quantity = snapCardCount(Number(qtyText), shipMin, shipStep);
  const [backMessage, setBackMessage] = useState(draft?.backMessage ?? info.defaultBackMessage);
  const defaultShip = (): PrintShipTo => ({
    name: info.hostAddress?.name ?? "",
    addressLine1: info.hostAddress?.line1 ?? "",
    addressLine2: info.hostAddress?.line2 ?? "",
    city: info.hostAddress?.city ?? "",
    region: info.hostAddress?.region ?? "",
    postalCode: info.hostAddress?.postalCode ?? "",
  });
  const [ship, setShip] = useState<PrintShipTo>(() => draft?.ship ?? defaultShip());
  const [rawQuote, setQuote] = useState<MixedPrintQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "order" | "verify">(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const mailed = mailedPeople(info.guests.ready, mailIt);
  const postcards = mailAvailable ? mailed.length : 0;
  const packCards = packOn && shipAvailable ? quantity : 0;
  // The preview shows the postcard when anyone is mailed, else the 5x7 card.
  const previewProduct: PrintProductId = postcards > 0 ? orientation : "print-5x7";
  const artHost = useRef<HTMLDivElement>(null);
  const card = usePrintCard(event, previewProduct, artHost);

  const nothing = postcards === 0 && packCards === 0;
  useEffect(() => {
    if (nothing) return;
    let live = true;
    const t = setTimeout(() => {
      getMixedPrintQuote(event.id, sendDate, postcards, packCards)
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
  }, [event.id, sendDate, postcards, packCards, nothing]);
  // A quote for other counts or another date is never shown.
  const quote =
    !nothing && rawQuote && rawQuote.postcards === postcards && rawQuote.packCards === packCards && rawQuote.sendDate === sendDate ? rawQuote : null;

  const blocked = quote?.cutoff.result === "block";
  const canOrder =
    !nothing &&
    !!quote &&
    quote.totalCents !== undefined &&
    !blocked &&
    !!card.input &&
    (packCards === 0 || (quantity >= shipMin && quantity % shipStep === 0));

  async function saveForLater() {
    const d: PrintDraft = {
      v: 1,
      savedAt: new Date().toISOString(),
      mailIt: [...mailIt],
      known: readyIds,
      packOn,
      qtyText,
      backMessage,
      sendDate,
      arriveBy: "",
      orientation,
      ship,
    };
    const ok = await savePrintDraftRemote("event", event.id, d).then(
      () => true,
      () => false,
    );
    setSaveFailed(!ok);
    setRestored(false);
    setSavedAt(ok ? d.savedAt : null);
  }

  function startOver() {
    void deletePrintDraftRemote("event", event.id).catch(() => {});
    setSavedAt(null);
    setRestored(false);
    setSaveFailed(false);
    setOrientation("print-6x9");
    setSendDate(info.today);
    setMailIt(defaultMailChoice(readyIds, mailAvailable));
    setPackOn(!mailAvailable && shipAvailable);
    setQtyText(String(snapCardCount(10, shipMin, shipStep)));
    setBackMessage(info.defaultBackMessage);
    setShip(defaultShip());
  }

  async function order() {
    if (!card.input) return;
    setBusy("order");
    setError(null);
    try {
      // One PNG per size printed: the 6x9 postcard and/or the 5x7 card.
      const artworkKey = postcards ? await uploadPrintArtwork(event.id, await renderPrintPng(card.input, orientation)) : null;
      const packArtworkKey = packCards ? await uploadPrintArtwork(event.id, await renderPrintPng(card.input, "print-5x7")) : null;
      const { checkoutUrl } = await startMixedPrintCheckout(event.id, {
        product: orientation,
        sendDate,
        artworkKey,
        packArtworkKey,
        backMessage: backMessage.trim() || null,
        mailTo: postcards ? mailed.map((g) => g.id) : [],
        packCards,
        shipTo: packCards ? { ...ship, addressLine2: ship.addressLine2 || null } : null,
      });
      await deletePrintDraftRemote("event", event.id).catch(() => {});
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

  // A guest's address typed here goes on the guest (the same PATCH as the
  // guest list); once complete, they're set to "Mail it".
  async function saveGuestAddress(person: UnmailablePerson, a: AddressFields) {
    await updateGuest(event.id, person.id, {
      addressLine1: a.addressLine1,
      addressLine2: a.addressLine2 || null,
      city: a.city,
      region: a.region,
      postalCode: a.postalCode,
      country: "US",
    });
    if (mailAvailable) setMailIt((s) => toggleSelection(s, [person.id], true));
    onChanged();
  }

  // A new guest with an address, added from here WITHOUT emailing them (the
  // host sends the digital invitation from the Replies tab if they want).
  // The API returns no ids, so whoever turns up as newly mailable after the
  // refresh starts as "Mail it".
  async function addGuest(input: { name: string; email: string } & AddressFields) {
    await addGuests(
      event.id,
      [
        {
          name: input.name,
          email: input.email || null,
          addressLine1: input.addressLine1,
          addressLine2: input.addressLine2 || null,
          city: input.city,
          region: input.region,
          postalCode: input.postalCode,
          country: "US",
        },
      ],
      { sendInvites: false },
    );
    onChanged();
  }
  const knownReady = useRef(new Set(readyIds));
  useEffect(() => {
    const fresh = info.guests.ready.map((g) => g.id).filter((id) => !knownReady.current.has(id));
    if (!fresh.length) return;
    for (const id of fresh) knownReady.current.add(id);
    if (mailAvailable) setMailIt((s) => toggleSelection(s, fresh, true));
  }, [info.guests.ready, mailAvailable]);

  const h = HUES[EXTRA_HUE.print];

  return (
    <div className="space-y-5">
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          {card.input ? (
            <PrintPreview card={card.input} product={previewProduct} />
          ) : (
            <div className="flex aspect-[2/3] items-center justify-center rounded-md bg-zinc-50">
              <Loader2 className="size-5 animate-spin text-zinc-400" aria-label="Drawing your card" />
            </div>
          )}
          {/* The template's artwork, rendered once so it can be rasterized at print size. */}
          <div ref={artHost} aria-hidden className="pointer-events-none absolute h-0 w-0 overflow-hidden">
            <CoverArt art={card.art} palette={card.palette} />
          </div>
          {postcards > 0 ? (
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
            {postcards > 0 ? "Mailed guests get a 6 x 9 in postcard, First Class. " : ""}
            To change the design, edit it in{" "}
            <Link className="underline" href={`/dashboard/events/${event.id}/design`}>
              Design the card
            </Link>
            .
          </p>
          {(event.themeOverrides as { ownCard?: unknown } | null | undefined)?.ownCard ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Printed cards use the designed card shown here, not the card you uploaded. Printing
              your own card isn&apos;t available yet.
            </p>
          ) : null}
        </div>

        <div className="min-w-0 space-y-4">
          <PeopleChooser
            audience="guests"
            ready={info.guests.ready}
            missing={info.guests.missing}
            undeliverable={info.guests.undeliverable}
            mailIt={mailIt}
            onMailItChange={setMailIt}
            mailAvailable={mailAvailable}
            mailUnitCents={info.modes.mail_to_guests.unitCents}
            hue={h}
            onSaveAddress={saveGuestAddress}
            onAddPerson={addGuest}
          />
          {mailAvailable && info.guests.ready.some((g) => !g.verified) ? (
            <Button variant="outline" className="min-h-11 rounded-full" disabled={busy !== null} onClick={verify}>
              {busy === "verify" ? <Loader2 className="size-4 animate-spin" /> : null}
              Check addresses with the post office
            </Button>
          ) : null}
          {note ? <p className="text-sm text-zinc-700">{note}</p> : null}

          <HandOutPacks
            available={shipAvailable}
            on={packOn}
            onToggle={setPackOn}
            ship={ship}
            onShipChange={setShip}
            qtyText={qtyText}
            onQtyText={setQtyText}
            quantity={quantity}
            shipMin={shipMin}
            shipStep={shipStep}
            unitCents={info.modes.ship_to_host.unitCents}
          />

          <label className="block text-sm">
            <span className="font-medium text-zinc-900">{postcards > 0 ? "Mail on" : "Send to the printer on"}</span>
            <Input type="date" className="mt-1" min={info.today} value={sendDate} onChange={(e) => setSendDate(e.target.value)} />
          </label>

          <label className="block text-sm">
            <span className="font-medium text-zinc-900">Message on the back</span>
            <Textarea className="mt-1" rows={4} maxLength={500} value={backMessage} onChange={(e) => setBackMessage(e.target.value)} />
            <span className="text-xs text-zinc-600">
              On postcards, the guest&apos;s address and postage go on the right half of the back; on cards to hand out, it&apos;s printed in the
              middle.
            </span>
          </label>

          <PriceSummary quote={quote} error={quoteError} empty={nothing} emptyText="Set a guest to “Mail it”, or add cards to hand out yourself, to see a price." />

          {quote && quote.cutoff.result !== "ok" ? (
            <div className={cn("rounded-xl border p-3 text-sm", blocked ? "border-rose-200 bg-rose-50 text-rose-900" : "border-amber-200 bg-amber-50 text-amber-900")}>
              <p>
                {quote.parts.length > 1 ? (quote.cutoff.mode === "ship_to_host" ? "Cards to you: " : "Postcards: ") : ""}
                {CUTOFF_TEXT[quote.cutoff.reason ?? ""] ?? "The cards may not arrive before the event."}
              </p>
              {blocked ? (
                <Link
                  href={`/dashboard/events/${event.id}`}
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
            One payment by card on the next page (Stripe). Nothing is printed until the payment goes through. US addresses only.
          </p>
          <SaveForLater savedAt={savedAt} restored={restored} failed={saveFailed} onSave={saveForLater} onStartOver={startOver} />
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
              {o.mode === "mail_to_guests" ? `${o.quantity} postcards to guests` : `${o.quantity} cards to ${o.shipTo?.name ?? "you"}`}
              {o.pack ? ` + ${o.pack.quantity} cards to hand out` : ""} · {dollars(o.totalCents)}
              {o.testMode ? " (test)" : ""}
            </p>
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-800">{ORDER_STATE_TEXT[o.state] ?? o.state}</span>
          </div>
          <p className="text-zinc-600">
            {o.pack && o.postcards ? `Postcards: ${ORDER_STATE_TEXT[o.postcards.state] ?? o.postcards.state} · ` : ""}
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
          {o.pack ? <PackLine pack={o.pack} /> : null}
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
      await ensureCardFonts([parts.fonts.heading, parts.fonts.body], cardHasHindi(parts.content, parts.design.eyebrow));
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
