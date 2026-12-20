"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/browser";
import { APP_PAYMENTS_MESSAGE, useInAndroidApp, usePaymentsAllowed } from "@/lib/appPayments";
import { getUpgrades, startUpgradeCheckout, type UpgradeKind, type UpgradesInfo } from "@/lib/api/host";
import { useMe } from "./me-context";
import { HUES, STICKER } from "./palette";

// The upgrade offer shown when a free limit is hit (guest cap on the Guests
// tab, the daily video cap in Quick greeting / Video greetings). Paid upgrades
// are decided by the API (PAID_UPGRADES, /auth/me features.paidUpgrades);
// with the feature off for this account the card renders nothing. The button
// opens Stripe Checkout; only the webhook makes the upgrade active.
// Inside the Android app (lib/appPayments.ts) the card keeps its title but
// shows no offer, price or button: just APP_PAYMENTS_MESSAGE.

const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

type Offer = { kind: UpgradeKind; text: string };

export function UpgradeCard({
  title,
  body,
  offers,
  eventId,
  returnPath,
  canBuy = true,
}: {
  title: string;
  body: string | ((info: UpgradesInfo | null) => string);
  offers: Offer[];
  eventId?: string;
  /** Dashboard path Stripe sends the host back to. */
  returnPath: string;
  /** False for a co-host: only the event's owner can buy its upgrade. */
  canBuy?: boolean;
}) {
  const me = useMe();
  const on = me?.features?.paidUpgrades === true;
  const inApp = useInAndroidApp();
  // A free-only market (India): nothing, not the app message.
  const paymentsOk = usePaymentsAllowed(me);
  const [info, setInfo] = useState<UpgradesInfo | null>(null);
  const [busy, setBusy] = useState<UpgradeKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!on || !paymentsOk) return;
    let alive = true;
    getUpgrades()
      .then((i) => alive && setInfo(i))
      .catch(() => alive && setInfo(null));
    return () => {
      alive = false;
    };
  }, [on, paymentsOk]);

  if (!on || (!inApp && !paymentsOk)) return null;

  if (inApp) {
    return (
      <div className={`${STICKER} border-amber-200 bg-amber-50 p-4`} role="status">
        <p className="font-semibold text-zinc-900">{title}</p>
        <p className="mt-1 text-sm text-zinc-700">{APP_PAYMENTS_MESSAGE}</p>
      </div>
    );
  }

  async function buy(kind: UpgradeKind) {
    setBusy(kind);
    setError(null);
    try {
      const { checkoutUrl } = await startUpgradeCheckout({ kind, eventId, returnPath });
      window.location.assign(checkoutUrl);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(
        code === "already_upgraded"
          ? "This event is already upgraded. Refresh the page."
          : code === "upgrades_unavailable"
            ? "Upgrades aren't available right now. Please try again later."
            : "Couldn't open checkout. Please try again.",
      );
      setBusy(null);
    }
  }

  return (
    <div className={`${STICKER} border-amber-200 bg-amber-50 p-4`} role="status">
      <div className="flex items-start gap-3">
        <span className={`grid size-9 shrink-0 place-items-center rounded-full ${HUES.amber.sticker}`}>
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-semibold text-zinc-900">{title}</p>
          <p className="text-sm text-zinc-700">{typeof body === "function" ? body(info) : body}</p>
          {canBuy ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {offers.map((o) => {
                const price = info ? dollars(info.prices[o.kind]) : "";
                return (
                  <Button
                    key={o.kind}
                    className={`min-h-11 rounded-full ${HUES.amber.solid}`}
                    disabled={busy !== null || (info !== null && !info.available)}
                    onClick={() => buy(o.kind)}
                  >
                    {busy === o.kind ? <Loader2 className="size-4 animate-spin" /> : null}
                    {price ? `${o.text}, ${price}` : o.text}
                  </Button>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-zinc-700">Ask the event&apos;s host to upgrade it.</p>
          )}
          {info?.testMode ? <p className="text-xs text-zinc-600">Test mode: you&apos;ll be charged 50 cents.</p> : null}
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
        </div>
      </div>
    </div>
  );
}

/** Shown when the free daily video cap (429 free_daily_limit) is hit. */
export function FestivalPackCard({ returnPath }: { returnPath: string }) {
  return (
    <UpgradeCard
      title="Want to make more videos today?"
      body={(info) =>
        `Free accounts make ${info?.pandaPerDay.free ?? 10} videos a day. The Festival pack lets you make up to ${info?.pandaPerDay.festivalPack ?? 100} a day for 60 days.`
      }
      offers={[{ kind: "festival_pack", text: "Get the Festival pack" }]}
      returnPath={returnPath}
    />
  );
}
