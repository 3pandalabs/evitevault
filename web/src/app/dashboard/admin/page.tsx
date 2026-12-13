"use client";

import { FlaskConical, Loader2, Search } from "lucide-react";
import { PageHeader } from "../ui";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import {
  adminEvents,
  adminGifts,
  adminMarkRefunded,
  adminOverview,
  adminPrint,
  adminSetFlags,
  adminUsers,
  adminVideoOrders,
  createTestHost,
  listTestHosts,
  switchIntoTestHost,
  type AdminEvent,
  type AdminGift,
  type AdminOverview,
  type AdminPrintReport,
  type AdminUser,
  type AdminVideoOrder,
  type TestHost,
  adminPrintFunding,
  type AdminPrintFunding,
  type ProviderFunding,
  adminMarketing,
  type AdminMarketing,
} from "@/lib/api/host";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatPlanValue, planVsActual } from "@/lib/printReport";

const OVERVIEW: [string, string][] = [
  ["real_hosts", "Real hosts"],
  ["new_hosts_7d", "New hosts (7 days)"],
  ["events", "Events"],
  ["published_events", "Published"],
  ["upcoming_events", "Upcoming"],
  ["guests", "Guests"],
  ["attending_guests", "Attending"],
  ["greetings", "Greetings"],
  ["video_invites_ready", "Videos made"],
  ["video_invites_in_queue", "Videos in queue"],
  ["video_invites_refund_needed", "Refunds needed"],
  ["video_revenue_cents", "Video revenue"],
  ["admins", "Admins"],
  ["test_hosts", "Test hosts"],
  ["internal_accounts", "Internal"],
  ["marked_test_accounts", "Marked test"],
  ["gifts_paid", "Gifts paid"],
  ["gifts_disputed", "Gifts disputed"],
  ["gift_volume_cents", "Gift volume"],
  ["gift_platform_fee_cents", "Gift fees earned"],
];

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * The admin area. The page is only a display: every call behind it re-reads
 * the caller's role from the database (requireRealAdmin) and answers 403 to
 * anyone else, including a session inside a test host.
 */
export default function AdminPage() {
  const [forbidden, setForbidden] = useState(false);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [orders, setOrders] = useState<AdminVideoOrder[]>([]);
  const [hosts, setHosts] = useState<TestHost[]>([]);
  const [giftRows, setGiftRows] = useState<AdminGift[]>([]);
  const [print, setPrint] = useState<AdminPrintReport | null>(null);
  const [funding, setFunding] = useState<AdminPrintFunding | null>(null);
  const [marketing, setMarketing] = useState<AdminMarketing | null>(null);
  const [userQ, setUserQ] = useState("");
  const [eventQ, setEventQ] = useState("");
  const [newHost, setNewHost] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const fail = (err: unknown) => {
    if (err instanceof ApiError && err.status === 403) setForbidden(true);
  };

  const loadAll = useCallback(() => {
    adminOverview().then(setOverview).catch(fail);
    adminUsers().then((r) => setUsers(r.users)).catch(fail);
    adminEvents().then((r) => setEvents(r.events)).catch(fail);
    adminVideoOrders().then((r) => setOrders(r.orders)).catch(fail);
    listTestHosts().then((r) => setHosts(r.hosts)).catch(() => undefined);
    adminGifts().then((r) => setGiftRows(r.gifts)).catch(() => undefined);
    adminPrint().then(setPrint).catch(() => undefined);
    adminPrintFunding().then(setFunding).catch(() => undefined);
    adminMarketing().then(setMarketing).catch(() => undefined);
  }, []);

  useEffect(() => {
    let alive = true;
    adminOverview()
      .then((o) => {
        if (!alive) return;
        setOverview(o);
        loadAll();
      })
      .catch((err) => {
        if (alive) fail(err);
      });
    return () => {
      alive = false;
    };
  }, [loadAll]);

  if (forbidden) {
    return <p className="text-sm text-slate-600">This page is for RsvpVault admins only.</p>;
  }
  if (!overview) return <Loader2 className="size-5 animate-spin text-slate-400" />;

  async function flag(u: AdminUser, change: Parameters<typeof adminSetFlags>[1]) {
    setBusy(u.id);
    try {
      await adminSetFlags(u.id, change);
      const r = await adminUsers(userQ);
      setUsers(r.users);
      setOverview(await adminOverview());
    } finally {
      setBusy(null);
    }
  }

  async function refunded(o: AdminVideoOrder) {
    setBusy(o.id);
    try {
      await adminMarkRefunded(o.id);
      setOrders((await adminVideoOrders()).orders);
      setOverview(await adminOverview());
    } finally {
      setBusy(null);
    }
  }

  async function addHost() {
    if (!newHost.trim()) return;
    setBusy("new-host");
    try {
      await createTestHost(newHost.trim());
      setNewHost("");
      setHosts((await listTestHosts()).hosts);
    } finally {
      setBusy(null);
    }
  }

  async function enter(h: TestHost) {
    setBusy(h.id);
    try {
      await switchIntoTestHost(h.id);
      window.location.assign("/dashboard");
    } catch {
      setBusy(null);
    }
  }

  const refundQueue = orders.filter((o) => o.refundNeeded && o.status !== "refunded");

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Admin" title="Admin" description="Real-admin only: every call re-checks your role on the server." />

      <Card>
        <CardHeader>
          <CardTitle>Overview</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {OVERVIEW.map(([k, label]) => (
              <div key={k} className="rounded-lg bg-slate-50 p-3">
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="text-lg font-semibold">
                  {k.endsWith("_cents") ? money(overview[k] ?? 0) : (overview[k] ?? 0)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-slate-500">
            Real hosts and revenue leave out admins, test hosts, internal and marked-test accounts, and test payments.
          </p>
        </CardContent>
      </Card>

      {refundQueue.length ? (
        <Card className="border-amber-300">
          <CardHeader>
            <CardTitle>Refunds needed ({refundQueue.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-slate-600">
              Paid video invites we couldn&apos;t make. Refund each one in Stripe (payment shown), then mark it here.
            </p>
            {refundQueue.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-3">
                <span className="font-medium">{o.eventTitle}</span>
                <span className="text-slate-500">{o.hostEmail}</span>
                <span>{money(o.priceCents)}</span>
                <code className="text-xs text-slate-500">{o.stripePaymentIntent ?? "no payment id"}</code>
                <Button size="sm" variant="outline" className="ml-auto" disabled={busy === o.id} onClick={() => void refunded(o)}>
                  Mark refunded
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {marketing ? <MarketingSection report={marketing} /> : null}
      {funding ? <PrinterAccounts report={funding} onRecheck={() => adminPrintFunding(true).then(setFunding).catch(() => undefined)} /> : null}
      {print ? <PrintSection report={print} /> : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FlaskConical className="size-4 text-slate-400" />
            Test hosts
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-slate-600">
            Separate host accounts to walk the new-host path. They can&apos;t log in by password, pay $0.50 test
            payments, and never email real guests (only your own address). Use the banner to come back.
          </p>
          <div className="flex gap-2">
            <Input value={newHost} onChange={(e) => setNewHost(e.target.value)} placeholder="Name, e.g. Test Maya" maxLength={120} />
            <Button onClick={() => void addHost()} disabled={busy === "new-host" || !newHost.trim()}>
              Create
            </Button>
          </div>
          {hosts.map((h) => (
            <div key={h.id} className="flex items-center gap-2 rounded-lg border border-slate-200 p-2">
              <span className="font-medium">{h.name}</span>
              <span className="text-xs text-slate-500">{date(h.createdAt)}</span>
              <Button size="sm" variant="outline" className="ml-auto" disabled={busy === h.id} onClick={() => void enter(h)}>
                Switch into
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Users</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              adminUsers(userQ).then((r) => setUsers(r.users)).catch(fail);
            }}
          >
            <Input value={userQ} onChange={(e) => setUserQ(e.target.value)} placeholder="Search email or name" />
            <Button type="submit" variant="outline">
              <Search className="size-4" />
            </Button>
          </form>
          <div className="divide-y divide-slate-100 text-sm">
            {users.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="min-w-0 break-all font-medium">{u.email}</span>
                {u.role === "admin" ? <Badge variant="outline">admin</Badge> : null}
                {u.testHost ? <Badge variant="outline">test host</Badge> : null}
                {u.isInternal ? <Badge variant="outline">internal{u.internalLabel ? ` · ${u.internalLabel}` : ""}</Badge> : null}
                {u.markedTest ? <Badge variant="outline">marked test</Badge> : null}
                <span className="text-xs text-slate-500">
                  {date(u.createdAt)} · {u.events} events · {u.greetings} greetings
                </span>
                {!u.testHost ? (
                  <span className="ml-auto flex gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy === u.id}
                      onClick={() => {
                        const label = u.isInternal ? null : window.prompt("Internal label (optional)", "") ?? "";
                        void flag(u, { isInternal: !u.isInternal, internalLabel: label || null });
                      }}
                    >
                      {u.isInternal ? "Unset internal" : "Internal"}
                    </Button>
                    {u.role === "host" ? (
                      <Button size="sm" variant="ghost" disabled={busy === u.id} onClick={() => void flag(u, { markedTest: !u.markedTest })}>
                        {u.markedTest ? "Unmark test" : "Mark test"}
                      </Button>
                    ) : null}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Events</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              adminEvents(eventQ).then((r) => setEvents(r.events)).catch(fail);
            }}
          >
            <Input value={eventQ} onChange={(e) => setEventQ(e.target.value)} placeholder="Search title or host email" />
            <Button type="submit" variant="outline">
              <Search className="size-4" />
            </Button>
          </form>
          <div className="divide-y divide-slate-100 text-sm">
            {events.map((e) => (
              <div key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="font-medium">{e.title}</span>
                <Badge variant="outline">{e.status}</Badge>
                {e.hostTest ? <Badge variant="outline">ours</Badge> : null}
                <span className="text-xs text-slate-500">
                  {e.hostEmail} · {date(e.startsAt)} · {e.attending}/{e.guests} attending
                </span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cash gifts</CardTitle>
        </CardHeader>
        <CardContent>
          {giftRows.some((g) => g.status === "disputed") ? (
            <p className="mb-2 text-sm text-amber-800">
              Disputed gifts are listed first. We are liable: respond in Stripe, then recover from the host&apos;s future
              gifts or ask them to repay (terms).
            </p>
          ) : null}
          <div className="divide-y divide-slate-100 text-sm">
            {giftRows.map((g) => (
              <div key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="font-medium">{g.eventTitle}</span>
                <Badge variant="outline">{g.status}</Badge>
                {g.testMode ? <Badge variant="outline">test</Badge> : null}
                <span>{money(g.amountCents)}</span>
                <span className="text-xs text-slate-500">
                  fee {money(g.platformFeeCents)} · {g.hostEmail} · {g.guestName ?? "guest"} · {date(g.createdAt)}
                </span>
                {g.stripePaymentIntent ? <code className="text-xs text-slate-500">{g.stripePaymentIntent}</code> : null}
              </div>
            ))}
            {giftRows.length === 0 ? <p className="py-2 text-slate-500">No gifts yet.</p> : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Video invite orders</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-slate-100 text-sm">
            {orders.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="font-medium">{o.eventTitle}</span>
                <Badge variant="outline">{o.tier}</Badge>
                <Badge variant="outline">{o.status}</Badge>
                {o.testMode ? <Badge variant="outline">test</Badge> : null}
                {o.refundNeeded && o.status !== "refunded" ? <Badge variant="outline">refund needed</Badge> : null}
                <span className="text-xs text-slate-500">
                  {o.hostEmail} · {o.priceCents ? money(o.priceCents) : "free"} · {o.provider ?? "—"} · {date(o.createdAt)}
                </span>
                {o.error ? <span className="w-full truncate text-xs text-red-600">{o.error}</span> : null}
              </div>
            ))}
            {orders.length === 0 ? <p className="py-2 text-slate-500">No orders yet.</p> : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

const VERDICT: Record<string, string> = {
  ahead: "text-emerald-700",
  on_plan: "text-slate-700",
  behind: "text-amber-700",
  no_data: "text-slate-400",
};

const VERDICT_LABEL: Record<string, string> = {
  ahead: "ahead",
  on_plan: "on plan",
  behind: "behind",
  no_data: "no data",
};

/**
 * Marketing: where real sign-ups came from (first-touch utm tags) and, when
 * the API has META_AD_ACCOUNT_ID + META_ADS_ACCESS_TOKEN, Meta ads results
 * per campaign with cost per landing page view and per sign-up.
 */
function MarketingSection({ report }: { report: AdminMarketing }) {
  const th = "px-2 py-1 text-left text-xs font-medium text-slate-500";
  const td = "px-2 py-1 whitespace-nowrap";
  const m = report.meta;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Marketing</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="space-y-2">
          <p className="font-medium">Meta ads (Facebook + Instagram)</p>
          {!m.configured ? (
            <p className="text-slate-600">Not connected: set META_AD_ACCOUNT_ID and META_ADS_ACCESS_TOKEN on the API to show spend and results.</p>
          ) : m.error ? (
            <p className="text-amber-800">Couldn&apos;t read Meta: {m.error}</p>
          ) : m.campaigns.length === 0 ? (
            <p className="text-slate-600">No spend yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full">
                <thead>
                  <tr>
                    {["Campaign", "Spent", "Impressions", "Reach", "Link clicks", "Landing page views", "Per view", "Dates"].map((h) => (
                      <th key={h} className={th}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {m.campaigns.map((c) => (
                    <tr key={c.id ?? c.name} className="border-t border-slate-100">
                      <td className={td}>{c.name}</td>
                      <td className={td}>{money(c.spendCents)}</td>
                      <td className={td}>{c.impressions.toLocaleString()}</td>
                      <td className={td}>{c.reach.toLocaleString()}</td>
                      <td className={td}>{c.linkClicks.toLocaleString()}</td>
                      <td className={td}>{c.landingPageViews.toLocaleString()}</td>
                      <td className={td}>{c.costPerLandingPageViewCents === null ? "—" : money(c.costPerLandingPageViewCents)}</td>
                      <td className={td}>
                        {c.from ?? ""} – {c.to ?? ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {m.configured ? (
            <p className="text-slate-700">
              Sign-ups from Facebook/Instagram: <b>{report.metaSignups}</b> · spent {money(report.metaSpendCents)} · per sign-up{" "}
              <b>{report.costPerMetaSignupCents === null ? "—" : money(report.costPerMetaSignupCents)}</b>
            </p>
          ) : null}
        </div>
        <div className="space-y-2">
          <p className="font-medium">Real sign-ups by source (first visit&apos;s utm tags)</p>
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead>
                <tr>
                  {["Source", "Medium", "Campaign", "Last 7 days", "Last 30 days", "All time"].map((h) => (
                    <th key={h} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.sources.map((r, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className={td}>{r.source ?? "Direct / unknown"}</td>
                    <td className={td}>{r.medium ?? "—"}</td>
                    <td className={td}>{r.campaign ?? "—"}</td>
                    <td className={td}>{r.last7}</td>
                    <td className={td}>{r.last30}</td>
                    <td className={td}>{r.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-600">Counted from 2026-12-13; earlier sign-ups show as direct / unknown. Tag every ad and post link with utm_source.</p>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Printer accounts: is live mail held because a printer hasn't been paid?
 * Lob takes prepaid Lob Credits (a held postcard says "funding hold");
 * Gelato charges the card on file (or a USD wallet). The API also emails
 * ops hourly when something new is held (lib/print/funding.ts).
 */
function PrinterAccounts({ report, onRecheck }: { report: AdminPrintFunding; onRecheck: () => void }) {
  const row = (name: string, f: ProviderFunding, fix: string) => (
    <div className="space-y-1 rounded-lg bg-slate-50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{name}</span>
        {!f.configured ? (
          <Badge variant="outline">Not set up</Badge>
        ) : f.error ? (
          <Badge variant="outline">Couldn&apos;t check</Badge>
        ) : f.ok ? (
          <Badge className="bg-emerald-100 text-emerald-800">OK: nothing held</Badge>
        ) : (
          <Badge className="bg-rose-100 text-rose-800">
            {f.issues.length} held for payment
          </Badge>
        )}
      </div>
      {f.error ? <p className="text-xs text-slate-600">{f.error}</p> : null}
      {f.issues.length ? (
        <>
          <p className="text-rose-900">{fix}</p>
          <ul className="list-disc pl-5 text-xs text-slate-700">
            {f.issues.map((i) => (
              <li key={i.id}>
                {i.id}
                {i.orderId ? ` · order ${i.orderId.slice(0, 8)}` : ""} · {i.detail}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Printer accounts</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {row("Lob (postcards)", report.lob, "Add Lob Credits at dashboard.lob.com (Settings > Billing) and turn on auto-reload.")}
        {row("Gelato (cards to hand out, business cards)", report.gelato, "Add a payment method or top up the USD wallet at dashboard.gelato.com (Billing > Payment).")}
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span>Checked {new Date(report.checkedAt).toLocaleString()}. We also email you hourly when something new is held.</span>
          <Button size="sm" variant="outline" onClick={onRecheck}>
            Check now
          </Button>
        </div>
        <p className="text-xs text-slate-600">
          Neither printer shows its balance through the API: set Lob auto-reload, and keep a card on file at Gelato.
        </p>
      </CardContent>
    </Card>
  );
}

/** Printed cards: totals, planning vs actual, monthly by provider, recent orders. */
function PrintSection({ report }: { report: AdminPrintReport }) {
  const s = report.summary;
  const pct = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(1)}%`);
  const maybeMoney = (v: number | null) => (v === null ? "—" : money(v));
  const tiles: [string, string][] = [
    ["Orders", String(s.orders)],
    ["Cards", String(s.cards)],
    ["Retail", money(s.retailCents)],
    ["Provider cost", money(s.costCents)],
    ["Margin", money(s.marginCents)],
    ["Margin / order", maybeMoney(s.marginPerOrderCents)],
    ["Attach rate", pct(s.attachRate)],
    ["Cards / order", s.cardsPerOrder === null ? "—" : String(s.cardsPerOrder)],
  ];
  const plan = planVsActual(s);
  const th = "px-2 py-1 text-left text-xs font-medium text-slate-500";
  const td = "px-2 py-1 whitespace-nowrap";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Printed cards</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {tiles.map(([label, value]) => (
            <div key={label} className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className="text-lg font-semibold">{value}</dd>
            </div>
          ))}
          <div className={`rounded-lg p-3 ${s.refundNeeded ? "bg-amber-50" : "bg-slate-50"}`}>
            <dt className="text-xs text-slate-500">Refund flagged</dt>
            <dd className={`text-lg font-semibold ${s.refundNeeded ? "text-amber-800" : ""}`}>{s.refundNeeded}</dd>
          </div>
        </dl>
        <p className="text-xs text-slate-500">
          Paid orders from real customers, test orders left out; cancelled, failed and returned orders are refunds and
          don&apos;t count. Attach rate = events with a paid print order ÷ events created ({s.eventsWithPrint} of{" "}
          {s.eventsCreated}). Margin = retail − provider cost
          {s.uncostedOrders ? `, over ${s.costedOrders} orders with a known cost (${s.uncostedOrders} without)` : ""}.
        </p>

        {report.holiday ? (
          <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
            <span className="font-medium">Holiday cards</span> (greetings mailed to contacts, already in the totals above,
            not in the attach rate): {report.holiday.orders} order{report.holiday.orders === 1 ? "" : "s"},{" "}
            {report.holiday.cards} cards, {money(report.holiday.retailCents)} retail, {money(report.holiday.marginCents)} margin
            {report.holiday.shareOfRetail !== null ? ` (${Math.round(report.holiday.shareOfRetail * 100)}% of print retail)` : ""}.
          </p>
        ) : null}

        <div className="rounded-lg border border-slate-200 p-3">
          <p className="mb-2 font-medium">Planning vs actual</p>
          <p className="mb-2 text-xs text-slate-500">
            Plan: 5% of events order, 60 cards an order, $2.49 a card, $0.91 provider cost → $1.58 margin a card.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Measure</th>
                  <th className={th}>Plan</th>
                  <th className={th}>Actual</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {plan.map((r) => (
                  <tr key={r.key}>
                    <td className={td}>{r.label}</td>
                    <td className={td}>{formatPlanValue(r.unit, r.plan)}</td>
                    <td className={`${td} font-medium`}>{formatPlanValue(r.unit, r.actual)}</td>
                    <td className={`${td} text-xs ${VERDICT[r.verdict]}`}>{VERDICT_LABEL[r.verdict]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <p className="mb-2 font-medium">Monthly (last 12 months)</p>
          {report.monthly.length ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    {["Month", "Provider", "Country", "Orders", "Cards", "Retail", "Cost", "Margin"].map((h) => (
                      <th key={h} className={th}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.monthly.map((m) => (
                    <tr key={`${m.month}-${m.provider}-${m.country}`}>
                      <td className={td}>{m.month}</td>
                      <td className={td}>{m.provider}</td>
                      <td className={td}>{m.country}</td>
                      <td className={td}>{m.orders}</td>
                      <td className={td}>{m.cards}</td>
                      <td className={td}>{money(m.retailCents)}</td>
                      <td className={td}>{money(m.costCents)}</td>
                      <td className={td}>{money(m.marginCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-slate-500">No paid print orders yet.</p>
          )}
        </div>

        <div>
          <p className="mb-2 font-medium">Recent orders</p>
          {report.recent.length ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    {["Event / card", "Provider", "Mode", "Qty", "Retail", "Cost", "Margin", "Status", "Created"].map((h) => (
                      <th key={h} className={th}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.recent.map((o) => (
                    <tr key={o.id} className={o.refundNeeded ? "bg-amber-50" : undefined}>
                      <td className={`${td} max-w-48 truncate font-medium`} title={o.id}>
                        {o.eventTitle}
                      </td>
                      <td className={td}>{o.provider}</td>
                      <td className={td} title={o.partOf ? `Part of mixed order ${o.partOf}` : undefined}>
                        {o.mode === "mail_to_guests" ? "mail to guests" : o.partOf ? "hand-out pack (mixed)" : "ship to host"}
                      </td>
                      <td className={td}>{o.quantity}</td>
                      <td className={td}>{money(o.retailCents)}</td>
                      <td className={td}>{maybeMoney(o.costCents)}</td>
                      <td className={td}>{maybeMoney(o.marginCents)}</td>
                      <td className={td}>
                        <span className="flex items-center gap-1">
                          <Badge variant="outline">{o.status}</Badge>
                          {o.refundNeeded ? (
                            <Badge variant="outline" className="border-amber-300 text-amber-800">
                              refund needed
                            </Badge>
                          ) : null}
                        </span>
                      </td>
                      <td className={td}>{date(o.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-slate-500">No print orders yet.</p>
          )}
        </div>
        {report.businessCards?.length ? (
          <div>
            <p className="mb-2 font-medium">Business cards (our own, not revenue)</p>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    {["Company", "Ordered by", "Qty", "Paid", "Gelato cost", "Status", "Created"].map((h) => (
                      <th key={h} className={th}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.businessCards.map((b) => (
                    <tr key={b.id} className={b.refundNeeded ? "bg-amber-50" : undefined}>
                      <td className={`${td} font-medium`} title={b.id}>
                        {b.company ?? "Business cards"}
                        {b.testMode ? " (test)" : ""}
                      </td>
                      <td className={td}>{b.orderedBy}</td>
                      <td className={td}>{b.quantity}</td>
                      <td className={td}>{money(b.chargeCents)}</td>
                      <td className={td}>{maybeMoney(b.costCents)}</td>
                      <td className={td}>
                        {b.trackingUrl ? (
                          <a className="underline" href={b.trackingUrl} target="_blank" rel="noreferrer">
                            {b.status}
                          </a>
                        ) : (
                          b.status
                        )}
                      </td>
                      <td className={td}>{date(b.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
