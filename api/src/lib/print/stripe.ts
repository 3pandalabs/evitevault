// Printed cards: one Checkout Session per print order, on the org Stripe
// account (STRIPE_SECRET_KEY, like video invites and upgrades). Tagged
// app=rsvpvault, kind=print, print_order_id so POST /webhooks/stripe can route
// it (routePrintEvent). Test mode = the 50-cent charge tagged test_mode=1.
// Prices are tax-inclusive (no Stripe Tax yet, Anil 2026-12-07).

const API = "https://api.stripe.com/v1";

export function printStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
}

export type PrintCheckoutRequest = {
  orderId: string;
  /** An event's invitation... */
  eventId?: string | null;
  /** ...or a greeting mailed as holiday cards (exactly one is set). */
  greetingId?: string | null;
  /** Business cards (admin only): tagged source=business_card. */
  source?: "business_card";
  hostEmail: string | null;
  amountCents: number;
  testMode: boolean;
  productName: string;
  successUrl: string;
  cancelUrl: string;
};

/** The form body sent to POST /v1/checkout/sessions (exported for tests). */
export function printCheckoutForm(req: PrintCheckoutRequest, now = Date.now()): URLSearchParams {
  const meta: Record<string, string> = {
    app: "rsvpvault",
    kind: "print",
    print_order_id: req.orderId,
    ...(req.eventId ? { event_id: req.eventId } : {}),
    ...(req.greetingId ? { greeting_id: req.greetingId, source: "greeting" } : {}),
    ...(req.source ? { source: req.source } : {}),
    ...(req.testMode ? { test_mode: "1" } : {}),
  };
  const form = new URLSearchParams({
    mode: "payment",
    success_url: req.successUrl,
    cancel_url: req.cancelUrl,
    ...(req.hostEmail ? { customer_email: req.hostEmail } : {}),
    // One line for the whole order: the host sees exactly one total.
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(req.amountCents),
    "line_items[0][price_data][product_data][name]": req.productName,
    client_reference_id: req.orderId,
    // Stripe's minimum; an abandoned checkout expires and the webhook cancels the order.
    expires_at: String(Math.floor(now / 1000) + 30 * 60),
  });
  for (const [k, v] of Object.entries(meta)) {
    form.set(`metadata[${k}]`, v);
    form.set(`payment_intent_data[metadata][${k}]`, v);
  }
  return form;
}

export async function createPrintCheckoutSession(req: PrintCheckoutRequest): Promise<{ id: string; url: string }> {
  const res = await fetch(`${API}/checkout/sessions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      "content-type": "application/x-www-form-urlencoded",
      "idempotency-key": `rsvpvault-print-${req.orderId}`,
    },
    body: printCheckoutForm(req),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !body.id || !body.url) {
    throw new Error(`stripe checkout failed: ${res.status} ${body.error?.message ?? ""}`.trim());
  }
  return { id: body.id, url: body.url };
}
