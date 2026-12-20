"use client";

import { FileUp, IdCard, ImagePlus, Loader2, Package, TriangleAlert, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api/browser";
import {
  cancelBusinessCardOrder,
  getBusinessCardInfo,
  getBusinessCardQuote,
  inspectBusinessCardUpload,
  uploadBusinessCardFile,
  startBusinessCardCheckout,
  uploadBusinessCardLogo,
  type BusinessCardFields,
  type BusinessCardInfo,
  type BusinessCardOrder,
  type BusinessCardQuote,
  type BusinessCardUploadInspection,
} from "@/lib/api/host";
import { useInAndroidApp, usePaymentsAllowed } from "@/lib/appPayments";
import { useMe } from "../../me-context";
import {
  BUSINESS_CARD_ERROR_TEXT,
  BLEED_HINT,
  BUSINESS_CARD_STYLE,
  TRIM_INSET_PERCENT,
  UPLOAD_MAX_BYTES,
  uploadTypeOf,
  uploadWarningText,
  businessCardLines,
  shippingDaysText,
  shipToComplete,
  TEMPLATE_LABEL,
} from "@/lib/businessCard";
import { deliveryWindowText, dollars, ORDER_STATE_TEXT } from "@/lib/printOrder";
import { cn } from "@/lib/utils";
import { HUES } from "../../palette";
import { PageHeader, Panel } from "../../ui";

// Business cards (admin only): design 3PandaLabs' own printed business cards
// and order them through the printed-cards pipeline (Gelato prints, ships one
// box to one address, Stripe checkout). The API decides who may: everyone but
// an admin gets its 404 and this page says so. Website only: nothing is for
// sale inside the Android app (lib/appPayments.ts). The preview mirrors the
// API's PDF (api/src/lib/print/pdf.ts buildBusinessCardPdf).

const H = HUES.violet;

// pdf.js is big and browser-only: load it only when a PDF is shown.
const PdfPagePreview = dynamic(() => import("./PdfPagePreview"), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 flex items-center justify-center">
      <Loader2 className="size-5 animate-spin text-zinc-400" aria-label="Loading the preview" />
    </div>
  ),
});

export default function BusinessCardsPage() {
  return (
    <Suspense fallback={<Loader2 className="mx-auto mt-16 size-5 animate-spin text-zinc-400" />}>
      <BusinessCards />
    </Suspense>
  );
}

function BusinessCards() {
  const router = useRouter();
  const search = useSearchParams();
  const inApp = useInAndroidApp();
  // A free-only market (India) sees nothing to buy, not the app message.
  const paymentsOk = usePaymentsAllowed(useMe());
  const [info, setInfo] = useState<BusinessCardInfo | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let live = true;
    getBusinessCardInfo()
      .then((i) => {
        if (live) setInfo(i);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) return router.replace("/login");
        if (live) setError("Couldn't load this page.");
      });
    return () => {
      live = false;
    };
  }, [router, version]);

  const header = (
    <PageHeader
      eyebrow="Admin"
      title="Business cards"
      description="Design 3PandaLabs business cards and have them printed (3.5 x 2 in, both sides) and shipped to one US address."
    />
  );

  if (error) return <div>{header}<p className="text-sm text-red-700">{error}</p></div>;
  if (!inApp && !paymentsOk) return <div>{header}</div>;
  if (inApp) {
    return (
      <div>
        {header}
        <p className="text-sm text-zinc-800">Purchases aren&apos;t available in the app. Business cards can be ordered on the RsvpVault website.</p>
      </div>
    );
  }
  if (info === undefined) return <div>{header}<Loader2 className="size-5 animate-spin text-zinc-400" /></div>;
  if (info === null) {
    return (
      <div>
        {header}
        <p className="text-sm text-zinc-800">This page is for admins only.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {header}
      {search.get("print") === "paid" ? (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" role="status">
          Payment received. The cards go to the printer shortly; we&apos;ll email you when they ship.
        </p>
      ) : null}
      <OrderForm info={info} />
      {info.orders.length ? <OrderList orders={info.orders} openId={search.get("order")} onChanged={reload} /> : null}
    </div>
  );
}

function OrderForm({ info }: { info: BusinessCardInfo }) {
  const [card, setCard] = useState<BusinessCardFields>(info.defaults);
  const set = (k: keyof BusinessCardFields, v: string) => setCard((c) => ({ ...c, [k]: v }));
  const [logo, setLogo] = useState<{ key: string; url: string } | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  // "Design one" (a template) or "Upload my own" (the admin's own files).
  const [design, setDesign] = useState<"template" | "upload">("template");
  const [front, setFront] = useState<UploadedSide | null>(null);
  const [back, setBack] = useState<UploadedSide | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [quantity, setQuantity] = useState(info.quantities.includes(250) ? 250 : info.quantities[0]);
  const [ship, setShip] = useState({
    name: info.hostAddress?.name ?? info.defaults.name,
    addressLine1: info.hostAddress?.line1 ?? "",
    addressLine2: info.hostAddress?.line2 ?? "",
    city: info.hostAddress?.city ?? "",
    region: info.hostAddress?.region ?? "",
    postalCode: info.hostAddress?.postalCode ?? "",
  });
  // The shipping method the admin picked (null = the cheapest). The quote
  // says which one it priced: a pick not offered for this address falls back.
  const [method, setMethod] = useState<string | null>(null);
  const [rawQuote, setQuote] = useState<BusinessCardQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Revoke the preview URL when the logo changes or the page goes.
  useEffect(() => () => (logo ? URL.revokeObjectURL(logo.url) : undefined), [logo]);

  const addressReady = shipToComplete(ship);
  const quoteWanted = info.available && addressReady;
  const shipKey = JSON.stringify(ship);
  useEffect(() => {
    if (!quoteWanted) return;
    let live = true;
    const t = setTimeout(() => {
      const s = JSON.parse(shipKey) as typeof ship;
      getBusinessCardQuote({ quantity, shipTo: { ...s, addressLine2: s.addressLine2 || null }, shipmentMethodUid: method })
        .then((q) => {
          if (!live) return;
          setQuote(q);
          setQuoteError(null);
        })
        .catch((err) => {
          if (!live) return;
          setQuote(null);
          setQuoteError(err instanceof ApiError ? BUSINESS_CARD_ERROR_TEXT[err.code] ?? "Couldn't get a price." : "Couldn't get a price.");
        });
    }, 500);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [quantity, shipKey, method, quoteWanted]);
  const quote = quoteWanted && rawQuote && rawQuote.quantity === quantity ? rawQuote : null;

  async function pickLogo(file: File | undefined) {
    if (!file) return;
    setLogoError(null);
    const type = file.type === "image/png" || file.type === "image/jpeg" ? file.type : null;
    if (!type) return setLogoError(BUSINESS_CARD_ERROR_TEXT.logo_invalid);
    if (file.size > 5 * 1024 * 1024) return setLogoError(BUSINESS_CARD_ERROR_TEXT.logo_too_large);
    setLogoBusy(true);
    try {
      const key = await uploadBusinessCardLogo(file, type);
      setLogo({ key, url: URL.createObjectURL(file) });
    } catch {
      setLogoError("Couldn't upload the logo. Please try again.");
    } finally {
      setLogoBusy(false);
    }
  }

  async function order() {
    setBusy(true);
    setError(null);
    try {
      const upload = design === "upload";
      const { checkoutUrl } = await startBusinessCardCheckout({
        design,
        card: upload ? null : card,
        upload: upload && front ? { frontKey: front.key, backKey: front.kind === "pdf" && front.inspection.pages >= 2 ? null : (back?.key ?? null) } : null,
        logoKey: upload ? null : (logo?.key ?? null),
        quantity,
        shipTo: { ...ship, addressLine2: ship.addressLine2 || null },
        shipmentMethodUid: quote?.shipmentMethodUid ?? method,
      });
      window.location.assign(checkoutUrl);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(BUSINESS_CARD_ERROR_TEXT[code] ?? "Couldn't open checkout. Please try again.");
      setBusy(false);
    }
  }

  const designReady = design === "upload" ? !!front && !uploadBusy : !!card.name.trim() && !!card.company.trim() && !logoBusy;
  const canOrder = info.available && !!quote && quote.totalCents !== undefined && designReady;
  const field = (k: Exclude<keyof BusinessCardFields, "template">, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-sm">
      <span className="font-medium text-zinc-900">{label}</span>
      <Input className="mt-1" value={card[k]} maxLength={info.limits[k]} onChange={(e) => set(k, e.target.value)} {...extra} />
    </label>
  );

  return (
    <>
      <Panel title="Design" icon={IdCard} hue="violet">
        <div className="mb-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Design or upload">
          {(["template", "upload"] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={design === d}
              onClick={() => setDesign(d)}
              className={cn("min-h-11 rounded-full border px-4 text-sm font-semibold", design === d ? H.solid : "border-zinc-200 bg-white text-zinc-800")}
            >
              {d === "template" ? "Design one" : "Upload my own"}
            </button>
          ))}
        </div>
        {design === "upload" ? (
          <UploadDesign
            front={front}
            back={back}
            onFront={setFront}
            onBack={setBack}
            onBusy={setUploadBusy}
            maxBytes={info.upload?.maxBytes ?? UPLOAD_MAX_BYTES}
          />
        ) : (
          <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Design">
                {info.templates.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={card.template === t}
                    onClick={() => setCard((c) => ({ ...c, template: t }))}
                    className={cn("min-h-11 rounded-full border px-4 text-sm font-medium", card.template === t ? H.solid : "border-zinc-200 bg-white text-zinc-800")}
                  >
                    {TEMPLATE_LABEL[t]}
                  </button>
                ))}
              </div>
              <p className="text-xs font-semibold tracking-wide text-zinc-600 uppercase">Front</p>
              <CardFront card={card} logoUrl={logo?.url ?? null} />
              <p className="text-xs font-semibold tracking-wide text-zinc-600 uppercase">Back</p>
              <CardBack card={card} logoUrl={logo?.url ?? null} />
              <p className="text-xs text-zinc-600">Preview of the trimmed card. The printer gets a vector PDF with 1/8 in bleed.</p>
            </div>
            <div className="min-w-0 space-y-3">
              {field("name", "Name")}
              {field("title", "Title (optional)")}
              {field("company", "Company")}
              {field("email", "Email (optional)", { type: "email", inputMode: "email" })}
              {field("phone", "Phone (optional)", { type: "tel", inputMode: "tel" })}
              {field("website", "Website (optional)", { inputMode: "url" })}
              {field("addressLine", "Address line (optional)")}
              <div className="text-sm">
                <span className="font-medium text-zinc-900">Logo (optional)</span>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <label className={cn("inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-zinc-200 bg-white px-4", logoBusy && "opacity-60")}>
                    {logoBusy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" aria-hidden />}
                    {logo ? "Replace logo" : "Upload a logo"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      className="sr-only"
                      disabled={logoBusy}
                      onChange={(e) => {
                        void pickLogo(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {logo ? (
                    <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={() => setLogo(null)}>
                      <X className="size-4" aria-hidden />
                      Remove
                    </Button>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-zinc-600">PNG or JPEG, up to 5 MB. Without one, the company name is printed instead.</p>
                {logoError ? <p className="mt-1 text-sm text-red-700">{logoError}</p> : null}
              </div>
            </div>
          </div>
        )}
      </Panel>

      <Panel title="Order" icon={Package} hue="violet">
        {!info.available ? (
          <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {info.reason === "payments_off"
              ? "Payments aren't set up on this server, so business cards can't be ordered yet."
              : "The printer isn't set up yet (GELATO_PRODUCT_UID_BUSINESS_CARD), so business cards can't be ordered."}
          </p>
        ) : null}
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-4">
            <div>
              <p className="text-sm font-medium text-zinc-900">How many cards</p>
              <div className="mt-1 flex flex-wrap gap-2" role="radiogroup" aria-label="How many cards">
                {info.quantities.map((q) => (
                  <button
                    key={q}
                    type="button"
                    role="radio"
                    aria-checked={quantity === q}
                    onClick={() => setQuantity(q)}
                    className={cn("min-h-11 rounded-full border px-4 text-sm", quantity === q ? H.solid : "border-zinc-200 bg-white text-zinc-800")}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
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
              <span className="text-xs text-zinc-600">US addresses only. Saved as your shipping address for next time.</span>
            </fieldset>
          </div>

          <div className="min-w-0 space-y-4">
            {quote && quote.shippingOptions.length ? (
              <fieldset className="text-sm">
                <legend className="mb-1 font-medium text-zinc-900">Shipping</legend>
                <div className="space-y-1">
                  {quote.shippingOptions.map((o) => (
                    <label key={o.shipmentMethodUid} className="flex min-h-11 items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3">
                      <input type="radio" name="shipping" className="size-4" checked={quote.shipmentMethodUid === o.shipmentMethodUid} onChange={() => setMethod(o.shipmentMethodUid)} />
                      <span className="min-w-0 flex-1 truncate">
                        {o.name} <span className="text-zinc-500">({shippingDaysText(o.minDays, o.maxDays)})</span>
                      </span>
                      <span className="font-medium">{dollars(o.retailCents)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}

            <div className="rounded-xl border border-zinc-200 bg-white p-3 text-sm" aria-live="polite">
              {quote && quote.totalCents !== undefined ? (
                <>
                  <p className="text-base font-semibold text-zinc-900">
                    Total {dollars(quote.totalCents)}{" "}
                    <span className="text-sm font-normal text-zinc-600">for {quote.quantity} cards, shipping and tax included</span>
                  </p>
                  <p className="text-zinc-700">{deliveryWindowText(quote.delivery.earliest, quote.delivery.latest)} (estimate).</p>
                  <p className="text-xs text-zinc-600">
                    Printer {dollars(quote.productCostCents ?? 0)} + shipping {dollars(quote.shippingCostCents ?? 0)} = {dollars(quote.providerCostCents)}, plus{" "}
                    {quote.markupBps / 100}% markup{quote.retailCents !== undefined ? ` = ${dollars(quote.retailCents)}` : ""}.
                  </p>
                  {quote.testMode ? <p className="text-xs text-zinc-600">Test mode: you&apos;ll be charged 50 cents and Gelato gets a draft order that is never printed.</p> : null}
                </>
              ) : quoteError ? (
                <p className="text-red-700">{quoteError}</p>
              ) : !addressReady ? (
                <p className="text-zinc-700">Add the shipping address to see the price.</p>
              ) : info.available ? (
                <Loader2 className="size-4 animate-spin text-zinc-400" aria-label="Getting a price" />
              ) : null}
            </div>

            <Button className={cn("min-h-11 w-full rounded-full", H.solid)} disabled={!canOrder || busy} onClick={order}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {quote?.totalCents !== undefined ? `Order and pay ${dollars(quote.totalCents)}` : "Order and pay"}
            </Button>
            {error ? <p className="text-sm text-red-700">{error}</p> : null}
            <p className="text-xs text-zinc-600">Paid by card on the next page (Stripe). Nothing is printed until the payment goes through.</p>
          </div>
        </div>
      </Panel>
    </>
  );
}

// --- Preview: the trimmed 3.5 x 2in card, sized in container units so it
// scales with its column. 1 pt = 100/252 cqw (the trim is 252pt wide).

const pt = (n: number) => `${((n * 100) / 252).toFixed(3)}cqw`;
const SANS = "Helvetica, Arial, sans-serif";
const SERIF = '"Times New Roman", Times, serif';

function CardShell({ bg, children }: { bg: string; children: React.ReactNode }) {
  return (
    <div className="w-full max-w-md [container-type:inline-size]">
      <div className="relative aspect-[7/4] w-full overflow-hidden rounded-md border border-zinc-200 shadow-sm" style={{ background: bg }}>
        {children}
      </div>
    </div>
  );
}

const line = (size: number, color: string, extra: React.CSSProperties = {}): React.CSSProperties => ({
  fontSize: pt(size),
  lineHeight: 1.15,
  color,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  ...extra,
});

function CardFront({ card, logoUrl }: { card: BusinessCardFields; logoUrl: string | null }) {
  const s = BUSINESS_CARD_STYLE[card.template].front;
  const l = businessCardLines(card).front;
  if (card.template === "minimal") {
    return (
      <CardShell bg={s.bg}>
        <div className="absolute flex flex-col items-center justify-center text-center" style={{ inset: pt(9) }}>
          <div className="max-w-full" style={line(15, s.ink, { fontFamily: SERIF, fontWeight: 700 })}>{l.name}</div>
          {l.title ? <div className="max-w-full" style={line(8.5, s.muted, { fontFamily: SERIF, fontStyle: "italic", marginTop: pt(2) })}>{l.title}</div> : null}
          <div style={{ width: pt(36), height: pt(0.6), background: s.accent, margin: `${pt(4)} 0 ${pt(3)}` }} />
          {l.contacts.map((c) => (
            <div key={c} className="max-w-full" style={line(7, s.muted, { fontFamily: SANS, lineHeight: 10 / 7 })}>{c}</div>
          ))}
        </div>
      </CardShell>
    );
  }
  const bold = card.template === "bold";
  const left = bold ? 21.6 + 12.96 : 9;
  return (
    <CardShell bg={s.bg}>
      {bold ? <div className="absolute inset-y-0 left-0" style={{ width: pt(21.6), background: s.accent }} /> : null}
      <div className="absolute flex flex-col" style={{ top: pt(9), bottom: pt(9), left: pt(left), right: pt(9), fontFamily: SANS }}>
        <div style={{ height: pt(22) }}>
          {logoUrl && !bold ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" style={{ maxHeight: pt(21.6), maxWidth: pt(79.2), objectFit: "contain" }} />
          ) : (
            <div style={line(8.5, s.accent, { fontWeight: 700 })}>{l.company}</div>
          )}
        </div>
        <div style={line(bold ? 15 : 13.5, bold ? s.accent : s.ink, { fontWeight: 700, marginTop: pt(10) })}>{l.name}</div>
        {l.title ? <div style={line(8, s.muted, { marginTop: pt(2) })}>{l.title}</div> : null}
        {!bold ? <div style={{ width: pt(28.8), height: pt(1), background: s.accent, marginTop: pt(5) }} /> : null}
        <div className="mt-auto">
          {l.contacts.map((c) => (
            <div key={c} style={line(7, s.ink, { lineHeight: 9.5 / 7 })}>{c}</div>
          ))}
        </div>
      </div>
    </CardShell>
  );
}

function CardBack({ card, logoUrl }: { card: BusinessCardFields; logoUrl: string | null }) {
  const s = BUSINESS_CARD_STYLE[card.template].back;
  const l = businessCardLines(card).back;
  const minimal = card.template === "minimal";
  return (
    <CardShell bg={s.bg}>
      <div className="absolute flex flex-col items-center justify-center" style={{ inset: pt(9) }}>
        {logoUrl ? (
          <div style={{ background: minimal ? "transparent" : "#ffffff", padding: minimal ? 0 : pt(6) }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoUrl} alt="" style={{ maxHeight: pt(43.2), maxWidth: pt(115.2), objectFit: "contain", display: "block" }} />
          </div>
        ) : (
          <div className="max-w-full" style={line(minimal ? 18 : 17, s.ink, { fontFamily: minimal ? SERIF : SANS, fontWeight: 700 })}>{l.company}</div>
        )}
      </div>
      {l.website ? (
        <div className="absolute inset-x-0 text-center" style={{ bottom: pt(11), ...line(7.5, s.muted, { fontFamily: SANS }) }}>
          {l.website}
        </div>
      ) : null}
    </CardShell>
  );
}

function OrderList({ orders, openId, onChanged }: { orders: BusinessCardOrder[]; openId: string | null; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function cancel(o: BusinessCardOrder) {
    if (!window.confirm("Cancel this order? If it was paid, it is refunded.")) return;
    setBusy(o.id);
    setError(null);
    try {
      await cancelBusinessCardOrder(o.id);
      onChanged();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(code === "not_cancellable" ? "It's too late to cancel this order." : code === "try_again" ? "It's being sent to the printer right now. Try again in a minute." : "Couldn't cancel. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Panel title="Your business card orders" icon={Package} hue="violet">
      <div className="space-y-3">
        {orders.map((o) => (
          <div key={o.id} className={cn("rounded-xl border bg-white p-3 text-sm", o.id === openId ? "border-violet-300" : "border-zinc-200")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-zinc-900">
                {o.quantity} cards
                {o.card?.design === "upload" ? ": your uploaded design" : o.card ? `: ${o.card.name}, ${o.card.company}` : ""} · {dollars(o.totalCents)}
                {o.testMode ? " (test)" : ""}
              </p>
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-800">{ORDER_STATE_TEXT[o.state] ?? o.state}</span>
            </div>
            <p className="text-zinc-600">
              To {o.shipTo ? `${o.shipTo.name}, ${o.shipTo.city} ${o.shipTo.region}` : "you"}
              {o.trackingUrl ? (
                <>
                  {" · "}
                  <a className="underline" href={o.trackingUrl} target="_blank" rel="noreferrer">
                    Track it
                  </a>
                </>
              ) : null}
            </p>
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

// --- "Upload my own" -----------------------------------------------------------

type UploadedSide = {
  key: string;
  /** A local object URL of the file, for the preview. */
  url: string;
  kind: "png" | "jpg" | "pdf";
  inspection: BusinessCardUploadInspection;
};

/**
 * The admin's own card: a front image (PNG/JPEG) and an optional back image,
 * or one PDF of 1-2 pages (page 2 = the back). Each file goes straight to R2
 * (presigned PUT, exact size signed, 10 MB cap), then the API inspects the
 * bytes and returns warnings (shape, resolution, bleed). Warnings never block.
 */
function UploadDesign({
  front,
  back,
  onFront,
  onBack,
  onBusy,
  maxBytes,
}: {
  front: UploadedSide | null;
  back: UploadedSide | null;
  onFront: (s: UploadedSide | null) => void;
  onBack: (s: UploadedSide | null) => void;
  onBusy: (b: boolean) => void;
  maxBytes: number;
}) {
  const [busy, setBusy] = useState<"front" | "back" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Revoke preview URLs when a side is replaced or the page goes.
  useEffect(() => () => (front ? URL.revokeObjectURL(front.url) : undefined), [front]);
  useEffect(() => () => (back ? URL.revokeObjectURL(back.url) : undefined), [back]);

  async function pick(side: "front" | "back", file: File | undefined) {
    if (!file) return;
    setError(null);
    const type = uploadTypeOf(file, side);
    if (!type) return setError(BUSINESS_CARD_ERROR_TEXT.upload_wrong_type);
    if (file.size > maxBytes) return setError(BUSINESS_CARD_ERROR_TEXT.upload_too_large);
    setBusy(side);
    onBusy(true);
    try {
      const key = await uploadBusinessCardFile(file, type);
      const inspection = await inspectBusinessCardUpload(key, side);
      const next: UploadedSide = { key, url: URL.createObjectURL(file), kind: inspection.kind, inspection };
      if (side === "front") {
        onFront(next);
        // A 2-page PDF carries its own back: a separate back no longer applies.
        if (inspection.kind === "pdf" && inspection.pages >= 2) onBack(null);
      } else onBack(next);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(BUSINESS_CARD_ERROR_TEXT[code] ?? BUSINESS_CARD_ERROR_TEXT.upload_failed);
    } finally {
      setBusy(null);
      onBusy(false);
    }
  }

  // A 2-page front PDF brings its own back; anything else can take a separate one.
  const pdf = front?.kind === "pdf" && front.inspection.pages >= 2;
  const frontWarnings = front?.inspection.sides[0]?.warnings ?? [];
  const backWarnings = pdf ? (front?.inspection.sides[1]?.warnings ?? []) : (back?.inspection.sides[0]?.warnings ?? []);

  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-3">
        <p className="text-xs font-semibold tracking-wide text-zinc-600 uppercase">Front</p>
        <BleedPreview side={front} page={1} empty="Upload the front" />
        <Warnings list={frontWarnings} />
        <p className="text-xs font-semibold tracking-wide text-zinc-600 uppercase">Back</p>
        {pdf ? (
          <BleedPreview side={front} page={2} empty="" />
        ) : (
          <BleedPreview side={back} page={1} empty="No back: it prints blank" />
        )}
        <Warnings list={backWarnings} />
        <p className="text-xs text-zinc-600">
          The whole box is what you upload, filled edge to edge; the dashed line is where it&apos;s cut (3.5 x 2 in). {BLEED_HINT}
        </p>
      </div>
      <div className="min-w-0 space-y-4 text-sm">
        <div>
          <p className="font-medium text-zinc-900">Front</p>
          <FilePick
            label={front ? "Replace the front" : "Upload the front"}
            accept="image/png,image/jpeg,application/pdf"
            busy={busy === "front"}
            disabled={busy !== null}
            onPick={(f) => void pick("front", f)}
          />
          <p className="mt-1 text-xs text-zinc-600">
            PNG or JPEG, or a PDF with 1 page (front) or 2 pages (front, then back). Up to 10 MB. Best at 1125 x 675 px (3.75 x 2.25 in at 300 dpi, bleed included).
          </p>
        </div>
        {pdf ? (
          <p className="text-xs text-zinc-700">Your PDF&apos;s page 2 is the back. To use a separate back, upload a 1-page front instead.</p>
        ) : (
          <div>
            <p className="font-medium text-zinc-900">Back (optional)</p>
            <div className="flex flex-wrap items-center gap-2">
              <FilePick
                label={back ? "Replace the back" : "Upload the back"}
                accept="image/png,image/jpeg,application/pdf"
                busy={busy === "back"}
                disabled={busy !== null}
                onPick={(f) => void pick("back", f)}
              />
              {back ? (
                <Button type="button" variant="outline" className="mt-1 min-h-11 rounded-full" onClick={() => onBack(null)}>
                  <X className="size-4" aria-hidden />
                  Remove
                </Button>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-zinc-600">PNG, JPEG or a 1-page PDF. Without one, the back is left blank.</p>
          </div>
        )}
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
      </div>
    </div>
  );
}

function FilePick({ label, accept, busy, disabled, onPick }: { label: string; accept: string; busy: boolean; disabled: boolean; onPick: (f: File | undefined) => void }) {
  return (
    <label className={cn("mt-1 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-zinc-200 bg-white px-4", disabled && "opacity-60")}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" aria-hidden />}
      {label}
      <input
        type="file"
        accept={accept}
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          onPick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </label>
  );
}

function Warnings({ list }: { list: BusinessCardUploadInspection["sides"][number]["warnings"] }) {
  if (!list.length) return null;
  return (
    <ul className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">
      {list.map((w) => (
        <li key={w.code} className="flex gap-2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{uploadWarningText(w)}</span>
        </li>
      ))}
      <li className="text-xs text-amber-900">You can still order: this is only a warning.</li>
    </ul>
  );
}

/**
 * One side at the full 3.75 x 2.25in bleed size, filled the way the print
 * file is (scaled to cover, centred), with the trim line dashed on top. A PDF
 * page is drawn by pdf.js onto a canvas the same way (PdfPagePreview.tsx).
 */
function BleedPreview({ side, page, empty }: { side: UploadedSide | null; page: 1 | 2; empty: string }) {
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  return (
    <div className="w-full max-w-md">
      <div className="relative aspect-[5/3] w-full overflow-hidden rounded-md border border-zinc-200 bg-white shadow-sm">
        {side ? (
          side.kind === "pdf" ? (
            <PdfPagePreview url={side.url} page={page} label={page === 1 ? "Front of your PDF" : "Back of your PDF"} />
          ) : (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={side.url}
                alt={page === 1 ? "Front of your card" : "Back of your card"}
                className="absolute inset-0 size-full object-cover"
                onError={() => setBrokenUrl(side.url)}
              />
              {brokenUrl === side.url ? (
                <p className="absolute inset-0 flex items-center justify-center bg-zinc-50 p-3 text-center text-xs text-red-700" role="alert">
                  This browser couldn&apos;t show the image. The upload itself worked: the printer gets the file as uploaded.
                </p>
              ) : null}
            </>
          )
        ) : (
          <div className="absolute inset-0 flex items-center justify-center p-3 text-center text-xs text-zinc-500">{empty}</div>
        )}
        <div
          aria-hidden
          className="pointer-events-none absolute border border-dashed border-rose-500"
          style={{ left: `${TRIM_INSET_PERCENT.x}%`, right: `${TRIM_INSET_PERCENT.x}%`, top: `${TRIM_INSET_PERCENT.y}%`, bottom: `${TRIM_INSET_PERCENT.y}%` }}
        />
      </div>
    </div>
  );
}
