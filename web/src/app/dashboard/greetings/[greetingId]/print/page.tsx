"use client";

import { Loader2, Printer, Search } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PrintPreview } from "@/components/print/PrintPreview";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { ApiError } from "@/lib/api/browser";
import {
  cancelGreetingPrintOrder,
  getGreeting,
  getGreetingPrintInfo,
  getGreetingPrintQuote,
  startGreetingPrintCheckout,
  uploadGreetingPrintArtwork,
  type GreetingPrintInfo,
  type GreetingSummary,
  type PrintMode,
  type PrintOrderView,
  type PrintProductId,
  type PrintQuote,
  type Template,
} from "@/lib/api/host";
import { useInAndroidApp } from "@/lib/appPayments";
import { ensureCardFonts, loadImage, rasterizeSvg } from "@/lib/card/assets";
import { renderPrintPng } from "@/lib/card/print";
import { artRasterSize, type CardInput } from "@/lib/card/render";
import { CoverArt } from "@/lib/coverArt";
import {
  ARRIVE_BY_TEXT,
  CHECKOUT_ERROR_TEXT,
  deliveryWindowText,
  dollars,
  greetingCardParts,
  greetingPrintBlock,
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

// Holiday cards: "Mail as printed cards" for one greeting. The same two modes
// as an event's print order (print-order.tsx): a 6x9 postcard mailed to each
// chosen contact (Lob), or a box of 5x7 cards shipped to the host in packs of
// 10 (Gelato). Recipients come from My contacts. Website only: inside the
// Android app nothing here is for sale (lib/appPayments.ts). Behind PRINT_US:
// on the API's 404 the page says printing isn't available.

const H = HUES[KIND_HUE.greeting];
const MODE_LABEL: Record<PrintMode, string> = { mail_to_guests: "Mail to each contact", ship_to_host: "Ship to me" };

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
      description="Your greeting printed and mailed to the people in My contacts, or shipped to you to send yourself. US addresses only."
    />
  );

  if (error) return <div>{header}<p className="text-sm text-red-700">{error}</p></div>;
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
          <OrderForm greeting={greeting} info={info} />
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

function OrderForm({ greeting, info }: { greeting: GreetingSummary; info: GreetingPrintInfo }) {
  const [mode, setMode] = useState<PrintMode>(info.modes.mail_to_guests.available ? "mail_to_guests" : "ship_to_host");
  const [orientation, setOrientation] = useState<"print-6x9" | "print-6x9-landscape">("print-6x9");
  const product: PrintProductId = mode === "ship_to_host" ? "print-5x7" : orientation;
  const [sendDate, setSendDate] = useState(info.today);
  const [arriveBy, setArriveBy] = useState("");
  const shipMin = info.modes.ship_to_host.minCards;
  const shipStep = info.modes.ship_to_host.cardStep ?? 10;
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
  // Recipients: every ready contact to start with; the host narrows it down.
  const [selected, setSelected] = useState<Set<string>>(() => new Set(info.contacts.ready.map((c) => c.id)));
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? info.contacts.ready.filter((c) => `${c.name} ${c.city} ${c.region}`.toLowerCase().includes(q)) : info.contacts.ready;
  }, [info.contacts.ready, query]);
  const chosen = info.contacts.ready.filter((c) => selected.has(c.id));

  const [rawQuote, setQuote] = useState<PrintQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const artHost = useRef<HTMLDivElement>(null);
  const card = useGreetingPrintCard(greeting, product, artHost);

  const quoteQty = mode === "mail_to_guests" ? chosen.length : quantity;
  const quoteWanted = info.modes[mode].available && quoteQty >= 1;
  useEffect(() => {
    if (!quoteWanted) return;
    let live = true;
    const t = setTimeout(() => {
      getGreetingPrintQuote(greeting.id, mode, sendDate, quoteQty, arriveBy || undefined)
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
  }, [greeting.id, mode, sendDate, quoteQty, arriveBy, quoteWanted]);
  const quote = quoteWanted && rawQuote && rawQuote.mode === mode && rawQuote.quantity === quoteQty ? rawQuote : null;

  const blocked = quote?.cutoff.result === "block";
  const canOrder =
    info.modes[mode].available &&
    !!quote &&
    quote.totalCents !== undefined &&
    !blocked &&
    !!card.input &&
    (mode === "mail_to_guests" ? chosen.length > 0 : quantity >= shipMin && quantity % shipStep === 0);

  async function order() {
    if (!card.input) return;
    setBusy(true);
    setError(null);
    try {
      const png = await renderPrintPng(card.input, product);
      const artworkKey = await uploadGreetingPrintArtwork(greeting.id, png);
      const allChosen = chosen.length === info.contacts.ready.length;
      const { checkoutUrl } = await startGreetingPrintCheckout(greeting.id, {
        mode,
        product,
        sendDate,
        arriveBy: arriveBy || null,
        artworkKey,
        backMessage: backMessage.trim() || null,
        ...(mode === "mail_to_guests"
          ? { contactIds: allChosen ? null : chosen.map((c) => c.id) }
          : { quantity, shipTo: { ...ship, addressLine2: ship.addressLine2 || null } }),
      });
      window.location.assign(checkoutUrl);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(CHECKOUT_ERROR_TEXT[code] ?? "Couldn't open checkout. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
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
              mode === m ? H.solid : "border-zinc-200 bg-white text-zinc-800",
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
          ? `A 6 x 9 in postcard with your card on the front, mailed First Class to each contact you pick. ${dollars(info.modes.mail_to_guests.unitCents)} a card, tax and postage included.`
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
          <div ref={artHost} aria-hidden className="pointer-events-none absolute h-0 w-0 overflow-hidden">
            <CoverArt art={card.art} palette={card.artPalette} />
          </div>
          {mode === "mail_to_guests" ? (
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
            To change the design or words,{" "}
            <Link className="underline" href={`/dashboard/greetings/${greeting.id}/edit`}>
              edit the greeting
            </Link>{" "}
            and save it.
          </p>
        </div>

        <div className="min-w-0 space-y-4">
          {mode === "mail_to_guests" ? (
            <div className="space-y-2 text-sm">
              <p className="font-medium text-zinc-900">
                {chosen.length} of {info.contacts.ready.length} contact{info.contacts.ready.length === 1 ? "" : "s"} with a mailing address
              </p>
              {info.contacts.ready.length ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-0 flex-1">
                      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-600" />
                      <Input
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search contacts"
                        aria-label="Search contacts"
                        className="pl-9"
                      />
                    </div>
                    <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={() => setSelected(toggleSelection(selected, shown.map((c) => c.id), true))}>
                      Select all
                    </Button>
                    <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={() => setSelected(toggleSelection(selected, shown.map((c) => c.id), false))}>
                      None
                    </Button>
                  </div>
                  <ul className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-2">
                    {shown.map((c) => (
                      <li key={c.id}>
                        <label className="flex min-h-11 items-center gap-2">
                          <input
                            type="checkbox"
                            className="size-4"
                            checked={selected.has(c.id)}
                            onChange={(e) => setSelected(toggleSelection(selected, [c.id], e.target.checked))}
                          />
                          <span className="min-w-0 truncate">
                            {c.name} <span className="text-zinc-500">({c.city}, {c.region})</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              {info.contacts.missing.length ? (
                <p className="text-zinc-700">
                  {info.contacts.missing.length} without a mailing address (
                  {info.contacts.missing
                    .slice(0, 5)
                    .map((c) => c.name)
                    .join(", ")}
                  {info.contacts.missing.length > 5 ? ", ..." : ""}).{" "}
                  <Link className="underline" href="/dashboard/contacts">
                    Add their addresses
                  </Link>
                </p>
              ) : null}
              {info.contacts.undeliverable.length ? (
                <p className="text-amber-900">
                  {info.contacts.undeliverable.length} address{info.contacts.undeliverable.length === 1 ? "" : "es"} the post office can&apos;t deliver to (
                  {info.contacts.undeliverable.map((c) => c.name).join(", ")}): left out.{" "}
                  <Link className="underline" href="/dashboard/contacts">
                    Fix them
                  </Link>
                </p>
              ) : null}
              {info.contacts.ready.length + info.contacts.missing.length + info.contacts.undeliverable.length === 0 ? (
                <p className="text-zinc-700">
                  Your address book is empty.{" "}
                  <Link className="underline" href="/dashboard/contacts">
                    Add contacts
                  </Link>{" "}
                  (one by one, from a CSV, or from an event&apos;s guests).
                </p>
              ) : null}
            </div>
          ) : (
            <fieldset className="grid gap-2 text-sm">
              <legend className="mb-1 font-medium text-zinc-900">Ship to</legend>
              <Input aria-label="Name" placeholder="Name" value={ship.name} onChange={(e) => setShip({ ...ship, name: e.target.value })} />
              <Input aria-label="Street address" placeholder="Street address" value={ship.addressLine1} onChange={(e) => setShip({ ...ship, addressLine1: e.target.value })} />
              <Input
                aria-label="Apartment, suite (optional)"
                placeholder="Apartment, suite (optional)"
                value={ship.addressLine2}
                onChange={(e) => setShip({ ...ship, addressLine2: e.target.value })}
              />
              <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-2">
                <Input aria-label="City" placeholder="City" value={ship.city} onChange={(e) => setShip({ ...ship, city: e.target.value })} />
                <Input aria-label="State" placeholder="State" maxLength={2} value={ship.region} onChange={(e) => setShip({ ...ship, region: e.target.value.toUpperCase() })} />
                <Input aria-label="ZIP code" placeholder="ZIP" inputMode="numeric" maxLength={10} value={ship.postalCode} onChange={(e) => setShip({ ...ship, postalCode: e.target.value })} />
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

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium text-zinc-900">{mode === "mail_to_guests" ? "Mail on" : "Send to the printer on"}</span>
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
              {mode === "mail_to_guests" ? "The contact's address and postage go on the right half of the back." : "Printed in the middle of the back of each card."}
            </span>
          </label>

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
              <p className="text-zinc-700">Pick at least one contact with a mailing address to see a price.</p>
            ) : (
              <Loader2 className="size-4 animate-spin text-zinc-400" aria-label="Getting a price" />
            )}
          </div>

          {quote && quote.cutoff.result !== "ok" ? (
            <p className={cn("rounded-xl border p-3 text-sm", blocked ? "border-rose-200 bg-rose-50 text-rose-900" : "border-amber-200 bg-amber-50 text-amber-900")}>
              {ARRIVE_BY_TEXT[quote.cutoff.reason ?? ""] ?? "The cards may not arrive by that date."}
            </p>
          ) : null}

          <Button className={cn("min-h-11 w-full rounded-full", H.solid)} disabled={!canOrder || busy} onClick={order}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {quote?.totalCents !== undefined ? `Order and pay ${dollars(quote.totalCents)}` : "Order and pay"}
          </Button>
          {card.error ? <p className="text-sm text-amber-800">{card.error}</p> : null}
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          <p className="text-xs text-zinc-600">Paid by card on the next page (Stripe). Nothing is printed until the payment goes through. US addresses only.</p>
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
                {o.mode === "mail_to_guests" ? `${o.quantity} postcards to contacts` : `${o.quantity} cards to ${o.shipTo?.name ?? "you"}`} · {dollars(o.totalCents)}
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
      await ensureCardFonts([parts.fonts.heading, parts.fonts.body]);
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
