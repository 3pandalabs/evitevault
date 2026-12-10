import type { Mail } from "../mailer.js";

// Printed cards: the HOST's emails about their print order (never guests).
// Pure builders: lib/print/notify.ts sends them through sendMail, once each
// (print_orders.notified records which went out).
//
//   confirmed  payment received, order queued
//   submitted  sent to the printer (with the send date for postcards)
//   shipped    mailed to guests / on its way to you (tracking when we have it)
//   problem    failed or returned: we will refund what was not delivered

export type PrintEmailKind = "confirmed" | "submitted" | "shipped" | "problem";

export type PrintEmailInput = {
  to: string;
  kind: PrintEmailKind;
  eventTitle: string;
  mode: "mail_to_guests" | "ship_to_host";
  quantity: number;
  /** What the host paid, in cents. */
  totalCents: number;
  /** YYYY-MM-DD. */
  sendDate: string;
  orderUrl: string;
  trackingUrl?: string | null;
  testMode?: boolean;
  /** Who the postcards go to: an event's guests (default) or the host's contacts (holiday cards). */
  audience?: "guests" | "contacts";
  /** Mixed order, "confirmed": the cards shipped to the host to hand out, paid in the same checkout. */
  alsoShipCards?: number;
  /** Mixed order: this email is about the hand-out pack part (not the postcards). */
  handOut?: boolean;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim().slice(0, 120);
const dollars = (c: number) => `$${(c / 100).toFixed(2)}`;

function longDate(isoDay: string): string {
  const d = new Date(`${isoDay}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDay;
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

export function buildPrintEmail(input: PrintEmailInput): Mail {
  const title = oneLine(input.eventTitle) || "your event";
  const people = input.audience === "contacts" ? "contacts" : "guests";
  const person = input.audience === "contacts" ? "contact" : "guest";
  const page = input.audience === "contacts" ? "order page" : "event page";
  const shipped = (n: number) => `${n} printed cards shipped to you${input.handOut || input.alsoShipCards ? " to hand out" : ""}`;
  const what =
    input.mode === "mail_to_guests"
      ? `${input.quantity} printed postcard${input.quantity === 1 ? "" : "s"} mailed to your ${people}` +
        (input.alsoShipCards ? ` and ${shipped(input.alsoShipCards)}` : "")
      : shipped(input.quantity);
  const test = input.testMode ? " (test order: nothing is printed or mailed)" : "";

  let subject: string;
  let lines: string[];
  switch (input.kind) {
    case "confirmed":
      subject = `Your printed cards for ${title} are ordered`;
      lines = [
        `Thanks! We received your payment of ${dollars(input.totalCents)} (tax included) for ${what}${test}.`,
        input.mode === "mail_to_guests"
          ? `The postcards go to the printer now and are mailed on ${longDate(input.sendDate)}. USPS First Class usually takes 4 to 6 business days.`
          : `We send your order to the printer on ${longDate(input.sendDate)}.`,
        ...(input.alsoShipCards ? [`Your cards to hand out go to the printer on ${longDate(input.sendDate)} and ship to you in one box.`] : []),
      ];
      break;
    case "submitted":
      subject = `Your printed cards for ${title} are at the printer`;
      lines = [
        `Your order of ${what} is with the printer${test}.`,
        input.mode === "mail_to_guests"
          ? `They will be mailed on ${longDate(input.sendDate)}. You can cancel from your ${page} until then.`
          : `We will email you again when the box ships.`,
      ];
      break;
    case "shipped":
      subject =
        input.mode === "mail_to_guests"
          ? `Your postcards for ${title} are in the mail`
          : `Your printed cards for ${title} have shipped`;
      lines = [
        input.mode === "mail_to_guests"
          ? `Your postcards are on their way to your ${people}${test}. You can follow each ${person}'s card on your ${page}.`
          : `Your box of cards is on its way to you${test}.`,
        ...(input.trackingUrl ? [`Tracking: ${input.trackingUrl}`] : []),
      ];
      break;
    case "problem":
      subject = `A problem with your printed cards for ${title}`;
      lines = [
        `Something went wrong with your order of ${what}: some or all of it could not be printed or delivered.`,
        `We will refund what was not delivered to your card within a few business days. You do not need to do anything. If a ${person}'s address was wrong, fix it on your ${page}.`,
      ];
      break;
  }

  const text = [subject, "", ...lines.flatMap((l) => [l, ""]), `See your order: ${input.orderUrl}`, "", "RsvpVault, rsvpvault.3pandalabs.com"].join(
    "\n",
  );
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1f2937;max-width:560px">
  <p style="font-size:17px;font-weight:600;margin:0 0 12px">${esc(subject)}</p>
  ${lines.map((l) => `<p style="font-size:15px;line-height:1.6;margin:0 0 12px">${esc(l)}</p>`).join("\n  ")}
  <p style="margin:20px 0"><a href="${esc(input.orderUrl)}" style="background:#7c3aed;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:15px">See your order</a></p>
  <p style="font-size:12px;color:#6b7280">RsvpVault</p>
</div>`;
  return { to: input.to, subject, text, html };
}

/** The ops alert when an order fails for good (same inbox as the new-user alert). */
export function buildPrintAdminAlert(
  to: string,
  o: {
    orderId: string;
    provider: string;
    mode: string;
    quantity: number;
    chargeCents: number;
    testMode: boolean;
    paymentIntent: string | null;
    error: string;
    /** Mixed order: which part failed (refund only that part). */
    part?: string | null;
  },
): Mail {
  const rows: [string, string][] = [
    ["Order", o.orderId],
    ...(o.part ? ([["Part", o.part]] as [string, string][]) : []),
    ["Provider", o.provider],
    ["Mode", o.mode],
    ["Cards", String(o.quantity)],
    [o.part ? "Charged for this part" : "Charged", `${dollars(o.chargeCents)}${o.testMode ? " (test mode)" : ""}`],
    ["Payment intent", o.paymentIntent ?? "none"],
    ["Error", oneLine(o.error)],
  ];
  return {
    to,
    subject: "RsvpVault PRINT ORDER FAILED, REFUND NEEDED",
    text: `A print order failed after its retries. Refund it in Stripe.\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n`,
    html: `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1f2937"><p><b>A print order failed after its retries. Refund it in Stripe.</b></p><table style="font-size:14px">${rows
      .map(([k, v]) => `<tr><td style="color:#6b7280;padding:2px 12px 2px 0">${esc(k)}</td><td>${esc(v)}</td></tr>`)
      .join("")}</table></div>`,
  };
}
