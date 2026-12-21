"use client";

import { Loader2, Printer } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PrintPreview } from "@/components/print/PrintPreview";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { ApiError } from "@/lib/api/browser";
import { HandOutPacks, PackLine, PeopleChooser, PriceSummary, SaveForLater, type AddressFields } from "@/components/print/MixedOrder";
import {
  addContacts,
  cancelGreetingPrintOrder,
  getGreeting,
  getGreetingMixedPrintQuote,
  getGreetingPrintInfo,
  listContacts,
  startGreetingMixedPrintCheckout,
  updateContact,
  uploadGreetingPrintArtwork,
  type GreetingPrintInfo,
  type GreetingSummary,
  type MixedPrintQuote,
  type PrintOrderView,
  type PrintProductId,
  type Template,
  type UnmailablePerson,
  deletePrintDraftRemote,
  savePrintDraftRemote,
} from "@/lib/api/host";
import { useInAndroidApp, usePaymentsAllowed } from "@/lib/appPayments";
import { useMe } from "../../../me-context";
import { parsePrintDraft, restoreMailIt, type PrintDraft, type PrintShipTo } from "@/lib/printDraft";
import { cardHasHindi, ensureCardFonts, loadImage, rasterizeSvg } from "@/lib/card/assets";
import { renderPrintPng } from "@/lib/card/print";
import { artRasterSize, type CardInput } from "@/lib/card/render";
import { CoverArt } from "@/lib/coverArt";
import {
  ARRIVE_BY_TEXT,
  CHECKOUT_ERROR_TEXT,
  defaultMailChoice,
  dollars,
  greetingCardParts,
  greetingPrintBlock,
  mailedPeople,
  ORDER_STATE_TEXT,
  PIECE_STATE_TEXT,
  printArtSize,
  seasonBannerText,
  shortDay,
  snapCardCount,
  toggleSelection,
} from "@/lib/printOrder";
import { cn } from "@/lib/utils";
import { HUES, KIND_HUE } from "../../../palette";
import { templatesById } from "../../../studio";
import { PageHeader, Panel } from "../../../ui";

// Holiday cards: "Mail as printed cards" for one greeting. ONE order, a
// choice per contact, like an event's print order (print-order.tsx): "Mail
// it" (a 6x9 postcard, Lob) or "Don't mail" (no paper; sending the greeting
// is not touched), plus optional cards to hand out shipped to the host in
// packs of 10 (Gelato). A missing address is added inline (the contact is
// updated, or a new contact added). Recipients come from My contacts. Website only: inside the
// Android app nothing here is for sale (lib/appPayments.ts). Behind PRINT_US:
// on the API's 404 the page says printing isn't available.

const H = HUES[KIND_HUE.greeting];

export default function GreetingPrintPage() {
  return (
    <Suspense fallback={<Loader2 className="mx-auto mt-16 size-5 animate-spin text-zinc-400" />}>
      <GreetingPrint />
    </Suspense>
  );
}

function GreetingPrint() {
  const router = useRouter();
  const search = useSearchParams();
  const { greetingId } = useParams<{ greetingId: string }>();
  const inApp = useInAndroidApp();
  // A free-only market (India) sees nothing to buy, not the app message.
  const paymentsOk = usePaymentsAllowed(useMe());
  const [greeting, setGreeting] = useState<GreetingSummary | null>(null);
  const [info, setInfo] = useState<GreetingPrintInfo | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let live = true;
    Promise.all([getGreeting(greetingId), getGreetingPrintInfo(greetingId)])
      .then(([g, i]) => {
        if (!live) return;
        setGreeting(g);
        setInfo(i);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) return router.replace("/login");
        if (live) setError("Couldn't load this greeting.");
      });
    return () => {
      live = false;
    };
  }, [greetingId, router, version]);

  const paid = search.get("print") === "paid";
  const header = (
    <PageHeader
      back={{ href: `/dashboard/greetings/${greetingId}/edit`, label: "Back to the greeting" }}
      eyebrow="Holiday cards"
      title={greeting ? `Mail “${greeting.title}” as printed cards` : "Mail as printed cards"}
      description="Your greeting printed and mailed to the people you pick in My contacts, and cards shipped to you to hand out. US addresses only."
    />
  );

  if (error) return <div>{header}<p className="text-sm text-red-700">{error}</p></div>;
  if (!inApp && !paymentsOk) return <div>{header}</div>;
  if (inApp) {
    return (
      <div>
        {header}
        <p className="text-sm text-zinc-800">Purchases aren&apos;t available in the app. Printed cards can be ordered on the RsvpVault website.</p>
      </div>
    );
  }
  if (info === undefined || !greeting) return <div>{header}<Loader2 className="size-5 animate-spin text-zinc-400" /></div>;
  if (info === null) {
    return (
      <div>
        {header}
        <p className="text-sm text-zinc-800">Printed cards aren&apos;t available on your account yet.</p>
      </div>
    );
  }
  const anyAvailable = info.modes.mail_to_guests.available || info.modes.ship_to_host.available;
  // A video background has no paper version: explain, never print a frozen frame.
  const blocked = greetingPrintBlock(greeting.themeOverrides);

  return (
    <div className="space-y-5">
      {header}
      {paid ? (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" role="status">
          Thanks! Your payment went through. We&apos;ll email you as your cards go to the printer and into the mail.
        </p>
      ) : null}
      {info.season ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-900">{seasonBannerText(info.season)}</p>
      ) : null}
      {blocked ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" role="status">
          <p>{blocked}</p>
          <p className="mt-1">Open the card, then in its print box choose &ldquo;Use a still background&rdquo; and save.</p>
          <Link href={`/dashboard/greetings/${greetingId}/edit`} className="mt-2 inline-block font-semibold underline">
            Edit the card
          </Link>
        </div>
      ) : anyAvailable ? (
        <Panel title="Order printed cards" icon={Printer} hue={KIND_HUE.greeting}>
          <OrderForm greeting={greeting} info={info} onChanged={reload} />
        </Panel>
      ) : (
        <p className="text-sm text-zinc-800">Printed cards can&apos;t be ordered right now. Please try again later.</p>
      )}
      {info.orders.length ? (
        <OrderList greetingId={greetingId} orders={info.orders} openId={search.get("order")} onChanged={reload} />
      ) : null}
    </div>
  );
}

function OrderForm({ greeting, info, onChanged }: { greeting: GreetingSummary; info: GreetingPrintInfo; onChanged: () => void }) {
  const mailAvailable = info.modes.mail_to_guests.available;
  const shipAvailable = info.modes.ship_to_host.available;
  // "Save for later": choices kept on the server, any device (lib/printDraft.ts).
  const readyIds = info.contacts.ready.map((p) => p.id);
  const [draft] = useState(() => parsePrintDraft(info.draft, info.today));
  const [savedAt, setSavedAt] = useState<string | null>(draft?.savedAt ?? null);
  const [restored, setRestored] = useState(!!draft);
  const [saveFailed, setSaveFailed] = useState(false);
  const [orientation, setOrientation] = useState<"print-6x9" | "print-6x9-landscape">(draft?.orientation ?? "print-6x9");
  const [sendDate, setSendDate] = useState(draft?.sendDate ?? info.today);
  const [arriveBy, setArriveBy] = useState(draft?.arriveBy ?? "");
  const shipMin = info.modes.ship_to_host.minCards;
  const shipStep = info.modes.ship_to_host.cardStep ?? 10;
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
  // Per contact: "Mail it" (every contact with an address, to start with) or "Don't mail".
  const [mailIt, setMailIt] = useState<Set<string>>(() => (draft ? restoreMailIt(draft, readyIds, mailAvailable) : defaultMailChoice(readyIds, mailAvailable)));
  const mailed = mailedPeople(info.contacts.ready, mailIt);
  const postcards = mailAvailable ? mailed.length : 0;
  const packCards = packOn && shipAvailable ? quantity : 0;
  const previewProduct: PrintProductId = postcards > 0 ? orientation : "print-5x7";

  const [rawQuote, setQuote] = useState<MixedPrintQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const artHost = useRef<HTMLDivElement>(null);
  const card = useGreetingPrintCard(greeting, previewProduct, artHost);

  const nothing = postcards === 0 && packCards === 0;
  useEffect(() => {
    if (nothing) return;
    let live = true;
    const t = setTimeout(() => {
      getGreetingMixedPrintQuote(greeting.id, sendDate, postcards, packCards, arriveBy || undefined)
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
  }, [greeting.id, sendDate, postcards, packCards, arriveBy, nothing]);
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
      arriveBy: arriveBy,
      orientation,
      ship,
    };
    const ok = await savePrintDraftRemote("greeting", greeting.id, d).then(
      () => true,
      () => false,
    );
    setSaveFailed(!ok);
    setRestored(false);
    setSavedAt(ok ? d.savedAt : null);
  }

  function startOver() {
    void deletePrintDraftRemote("greeting", greeting.id).catch(() => {});
    setSavedAt(null);
    setRestored(false);
    setSaveFailed(false);
    setOrientation("print-6x9");
    setSendDate(info.today);
    setArriveBy("");
    setMailIt(defaultMailChoice(readyIds, mailAvailable));
    setPackOn(!mailAvailable && shipAvailable);
    setQtyText(String(snapCardCount(10, shipMin, shipStep)));
    setBackMessage(info.defaultBackMessage);
    setShip(defaultShip());
  }

  async function order() {
    if (!card.input) return;
    setBusy(true);
    setError(null);
    try {
      const artworkKey = postcards ? await uploadGreetingPrintArtwork(greeting.id, await renderPrintPng(card.input, orientation)) : null;
      const packArtworkKey = packCards ? await uploadGreetingPrintArtwork(greeting.id, await renderPrintPng(card.input, "print-5x7")) : null;
      const { checkoutUrl } = await startGreetingMixedPrintCheckout(greeting.id, {
        product: orientation,
        sendDate,
        arriveBy: arriveBy || null,
        artworkKey,
        packArtworkKey,
        backMessage: backMessage.trim() || null,
        mailTo: postcards ? mailed.map((c) => c.id) : [],
        packCards,
        shipTo: packCards ? { ...ship, addressLine2: ship.addressLine2 || null } : null,
      });
      await deletePrintDraftRemote("greeting", greeting.id).catch(() => {});
      window.location.assign(checkoutUrl);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(CHECKOUT_ERROR_TEXT[code] ?? "Couldn't open checkout. Please try again.");
      setBusy(false);
    }
  }

  // A contact's address typed here goes on the contact (PATCH replaces name,
  // email and address, so the stored name and email are sent back as they are).
  async function saveContactAddress(person: UnmailablePerson, a: AddressFields) {
    const list = await listContacts();
    const c = list?.contacts.find((x) => x.id === person.id);
    if (!c) throw new ApiError(404, "not_found");
    await updateContact(c.id, {
      name: c.name,
      email: c.email,
      addressLine1: a.addressLine1,
      addressLine2: a.addressLine2 || null,
      city: a.city,
      region: a.region,
      postalCode: a.postalCode,
      country: "US",
    });
    if (mailAvailable) setMailIt((s) => toggleSelection(s, [c.id], true));
    onChanged();
  }

  // A new contact with an address, straight into My contacts, set to "Mail it".
  async function addContact(input: { name: string; email: string } & AddressFields) {
    const r = await addContacts([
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
    ]);
    const id = r.contacts[0]?.id;
    if (id && mailAvailable) setMailIt((s) => toggleSelection(s, [id], true));
    onChanged();
  }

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
          <div ref={artHost} aria-hidden className="pointer-events-none absolute h-0 w-0 overflow-hidden">
            <CoverArt art={card.art} palette={card.artPalette} />
          </div>
          {postcards > 0 ? (
            <div className="flex gap-2">
              {(["print-6x9", "print-6x9-landscape"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => setOrientation(o)}
                  aria-pressed={orientation === o}
                  className={cn("min-h-11 rounded-full border px-3 text-sm", orientation === o ? H.pill : "border-zinc-200 bg-white")}
                >
                  {o === "print-6x9" ? "Portrait" : "Landscape"}
                </button>
              ))}
            </div>
          ) : null}
          <p className="text-xs text-zinc-600">
            {postcards > 0 ? "Mailed contacts get a 6 x 9 in postcard, First Class. " : ""}
            To change the design or words,{" "}
            <Link className="underline" href={`/dashboard/greetings/${greeting.id}/edit`}>
              edit the greeting
            </Link>{" "}
            and save it.
          </p>
        </div>

        <div className="min-w-0 space-y-4">
          <PeopleChooser
            audience="contacts"
            ready={info.contacts.ready}
            missing={info.contacts.missing}
            undeliverable={info.contacts.undeliverable}
            mailIt={mailIt}
            onMailItChange={setMailIt}
            mailAvailable={mailAvailable}
            mailUnitCents={info.modes.mail_to_guests.unitCents}
            hue={H}
            onSaveAddress={saveContactAddress}
            onAddPerson={addContact}
          />
          <p className="text-xs text-zinc-600">
            Your address book is in{" "}
            <Link className="underline" href="/dashboard/contacts">
              My contacts
            </Link>{" "}
            (CSV import, or copy guests from an event).
          </p>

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

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium text-zinc-900">{postcards > 0 ? "Mail on" : "Send to the printer on"}</span>
              <Input type="date" className="mt-1" min={info.today} value={sendDate} onChange={(e) => setSendDate(e.target.value)} />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-zinc-900">Arrive by (optional)</span>
              <Input type="date" className="mt-1" min={info.today} value={arriveBy} onChange={(e) => setArriveBy(e.target.value)} />
              {info.season && arriveBy !== info.season.arriveBy ? (
                <button type="button" className="mt-1 min-h-11 text-xs text-zinc-700 underline" onClick={() => setArriveBy(info.season!.arriveBy)}>
                  Use {shortDay(info.season.arriveBy)} ({info.season.label})
                </button>
              ) : null}
            </label>
          </div>

          <label className="block text-sm">
            <span className="font-medium text-zinc-900">Message on the back</span>
            <Textarea className="mt-1" rows={4} maxLength={500} value={backMessage} onChange={(e) => setBackMessage(e.target.value)} />
            <span className="text-xs text-zinc-600">
              On postcards, the contact&apos;s address and postage go on the right half of the back; on cards to hand out, it&apos;s printed in the
              middle.
            </span>
          </label>

          <PriceSummary quote={quote} error={quoteError} empty={nothing} emptyText="Set a contact to “Mail it”, or add cards to hand out yourself, to see a price." />

          {quote && quote.cutoff.result !== "ok" ? (
            <p className={cn("rounded-xl border p-3 text-sm", blocked ? "border-rose-200 bg-rose-50 text-rose-900" : "border-amber-200 bg-amber-50 text-amber-900")}>
              {quote.parts.length > 1 ? (quote.cutoff.mode === "ship_to_host" ? "Cards to you: " : "Postcards: ") : ""}
              {ARRIVE_BY_TEXT[quote.cutoff.reason ?? ""] ?? "The cards may not arrive by that date."}
            </p>
          ) : null}

          <Button className={cn("min-h-11 w-full rounded-full", H.solid)} disabled={!canOrder || busy} onClick={order}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {quote?.totalCents !== undefined ? `Order and pay ${dollars(quote.totalCents)}` : "Order and pay"}
          </Button>
          {card.error ? <p className="text-sm text-amber-800">{card.error}</p> : null}
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          <p className="text-xs text-zinc-600">One payment by card on the next page (Stripe). Nothing is printed until the payment goes through. US addresses only.</p>
          <SaveForLater savedAt={savedAt} restored={restored} failed={saveFailed} onSave={saveForLater} onStartOver={startOver} />
        </div>
      </div>
    </div>
  );
}

/** Orders for this greeting, each with its per-contact status. */
function OrderList({ greetingId, orders, openId, onChanged }: { greetingId: string; orders: PrintOrderView[]; openId: string | null; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function cancel(o: PrintOrderView) {
    if (!window.confirm("Cancel this order? Whatever hasn't been mailed yet is refunded.")) return;
    setBusy(o.id);
    setError(null);
    try {
      await cancelGreetingPrintOrder(greetingId, o.id);
      onChanged();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(code === "not_cancellable" ? "It's too late to cancel this order." : code === "try_again" ? "It's being sent to the printer right now. Try again in a minute." : "Couldn't cancel. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Panel title="Your holiday card orders" icon={Printer} hue={KIND_HUE.greeting}>
      <div className="space-y-3">
        {orders.map((o) => (
          <div key={o.id} id={`order-${o.id}`} className={cn("rounded-xl border bg-white p-3 text-sm", o.id === openId ? "border-rose-300" : "border-zinc-200")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-zinc-900">
                {o.mode === "mail_to_guests" ? `${o.quantity} postcards to contacts` : `${o.quantity} cards to ${o.shipTo?.name ?? "you"}`}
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
              <details className="mt-2" open={o.id === openId}>
                <summary className="min-h-11 cursor-pointer py-2 text-zinc-700">Each contact</summary>
                <ul className="mt-1 space-y-1">
                  {o.items.map((i) => (
                    <li key={i.id} className="flex flex-wrap justify-between gap-2">
                      <span className="min-w-0 truncate">
                        {i.name} <span className="text-zinc-500">({i.city}, {i.region})</span>
                      </span>
                      <span className={cn(i.status === "returned" || i.status === "failed" ? "text-rose-700" : "text-zinc-700")}>
                        {i.status === "returned" ? "Returned: fix the address in My contacts" : (PIECE_STATE_TEXT[i.status] ?? i.status)}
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
    </Panel>
  );
}

/**
 * The greeting's card as a CardInput at print size: the same design, palette,
 * fonts and words as the recipient view, with the cover art rasterized at
 * print width and the greeting's photo loaded. null until ready.
 */
function useGreetingPrintCard(g: GreetingSummary, product: PrintProductId, artHost: React.RefObject<HTMLDivElement | null>) {
  const [template, setTemplate] = useState<Template | null>(null);
  const [input, setInput] = useState<CardInput | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void templatesById().then((m) => {
      if (live) setTemplate(g.templateId ? m.get(g.templateId) ?? null : null);
    });
    return () => {
      live = false;
    };
  }, [g.templateId]);

  const parts = useMemo(() => greetingCardParts(g, template), [g, template]);

  useEffect(() => {
    let live = true;
    (async () => {
      await ensureCardFonts([parts.fonts.heading, parts.fonts.body], cardHasHindi(parts.content));
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const svg = artHost.current?.querySelector("svg");
      const size = printArtSize(artRasterSize(parts.design), parts.design, product);
      const [photo, art] = await Promise.all([
        g.photoUrl ? loadImage(g.photoUrl).catch(() => null) : Promise.resolve(null),
        svg ? rasterizeSvg(svg as SVGSVGElement, size.width, size.height).catch(() => null) : Promise.resolve(null),
      ]);
      if (!live) return;
      if (g.photoUrl && !photo) setError("Your photo couldn't be loaded, so the card is drawn without it. Reload the page to try again.");
      setInput({ design: parts.design, palette: parts.palette, fonts: parts.fonts, content: parts.content, assets: { photo, art, qr: null } });
    })().catch(() => {
      if (live) setError("Couldn't draw your card. Reload the page and try again.");
    });
    return () => {
      live = false;
    };
  }, [parts, product, g.photoUrl, artHost]);

  return { input, error, art: parts.art, artPalette: parts.artPalette };
}
