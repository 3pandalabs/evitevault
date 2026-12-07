import type { UpgradeKind } from "./policy.js";

// One Checkout Session per entitlement row, on the org Stripe account with the
// same key as video invites (STRIPE_SECRET_KEY). Tagged app=rsvpvault,
// kind=upgrade so POST /webhooks/stripe can route it. Test mode = the 50-cent
// TEST_PRICE_CENTS charge tagged test_mode=1, exactly like video invites.

const API = "https://api.stripe.com/v1";

export function upgradesStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
}

export type UpgradeCheckoutRequest = {
  entitlementId: string;
  kind: UpgradeKind;
  eventId: string | null;
  hostEmail: string | null;
  amountCents: number;
  testMode: boolean;
  productName: string;
  successUrl: string;
  cancelUrl: string;
};

/** The form body sent to POST /v1/checkout/sessions (exported for tests). */
export function upgradeCheckoutForm(req: UpgradeCheckoutRequest): URLSearchParams {
  const meta: Record<string, string> = {
    app: "rsvpvault",
    kind: "upgrade",
    upgrade_kind: req.kind,
    entitlement_id: req.entitlementId,
    ...(req.eventId ? { event_id: req.eventId } : {}),
    ...(req.testMode ? { test_mode: "1" } : {}),
  };
  const form = new URLSearchParams({
    mode: "payment",
    success_url: req.successUrl,
    cancel_url: req.cancelUrl,
    ...(req.hostEmail ? { customer_email: req.hostEmail } : {}),
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(req.amountCents),
    "line_items[0][price_data][product_data][name]": req.productName,
    client_reference_id: req.entitlementId,
    // Stripe's minimum; an abandoned checkout expires and the webhook drops the pending row.
    expires_at: String(Math.floor(Date.now() / 1000) + 30 * 60),
  });
  for (const [k, v] of Object.entries(meta)) {
    form.set(`metadata[${k}]`, v);
    form.set(`payment_intent_data[metadata][${k}]`, v);
  }
  return form;
}

export async function createUpgradeCheckoutSession(req: UpgradeCheckoutRequest): Promise<{ id: string; url: string }> {
  const res = await fetch(`${API}/checkout/sessions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      "content-type": "application/x-www-form-urlencoded",
      "idempotency-key": `rsvpvault-upgrade-${req.entitlementId}`,
    },
    body: upgradeCheckoutForm(req),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !body.id || !body.url) {
    throw new Error(`stripe checkout failed: ${res.status} ${body.error?.message ?? ""}`.trim());
  }
  return { id: body.id, url: body.url };
}
