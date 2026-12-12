import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/index.js";
import { events, gifts, users, videoInvites } from "../db/schema.js";
import { requireRealAdmin } from "../lib/testMode/index.js";
import { mayMarkInternal, mayMarkTest } from "../lib/testMode/policy.js";
import { BILLABLE_PRINT_STATUSES, orderMarginCents, printCountry, printOrderLabel, summarizeHoliday, summarizePrint } from "../lib/print/report.js";
import { printFundingReport } from "../lib/print/funding.js";
import { metaAdsReport } from "../lib/metaAds.js";
import { costPerSignupCents, META_SOURCES } from "../lib/metaAdsPolicy.js";

// The admin area behind /dashboard/admin. Every route re-reads the caller's
// role from the DATABASE (requireRealAdmin) and refuses sessions inside a test
// host, so a demoted admin or a stale 15-minute JWT can't get in, and test
// mode never hides these pages from the real admin.
//
// "Ours" vs customers: admins, test hosts, internal and marked-test accounts
// are all ours. The SQL fragment below is the one definition of "a real
// customer", mirrored by isRealCustomer() in lib/testMode/policy.ts.

const REAL_HOST = sql`(u.role = 'host' and u.test_owner_id is null and not u.is_internal and not u.marked_test)`;

// A print order whose money we keep (lib/print/report.ts): paid, not test
// mode, a real customer, and not cancelled/failed/returned (refunded). Needs
// print_orders aliased `o` joined to users `u`. The status list is constants.
/** One key per checkout: a mixed order's hand-out pack part counts with its order. */
const ORDER_KEY = sql.raw("coalesce(o.parent_order_id, o.id)");
const BILLABLE_PRINT = sql`(o.paid_at is not null and not o.test_mode and ${REAL_HOST}
  and o.status in (${sql.raw(BILLABLE_PRINT_STATUSES.map((s) => `'${s}'`).join(", "))}))`;

// Reported country: ship-to (ship to host), else the guests' (mail to guests), else US.
const PRINT_COUNTRY = sql`coalesce(o.ship_to->>'country', (select min(i.country) from print_order_items i where i.order_id = o.id))`;

type PrintTotalsRow = {
  orders: number;
  cards: number;
  retail_cents: number;
  costed_orders: number;
  costed_retail_cents: number;
  cost_cents: number;
  events_created: number;
  events_with_print: number;
  refund_needed: number;
  holiday_orders: number;
  holiday_cards: number;
  holiday_retail_cents: number;
  holiday_costed_retail_cents: number;
  holiday_cost_cents: number;
};

type PrintMonthRow = {
  month: string;
  provider: string;
  country: string | null;
  orders: number;
  cards: number;
  retail_cents: number;
  costed_retail_cents: number;
  cost_cents: number;
};

type PrintRecentRow = {
  id: string;
  parent_order_id: string | null;
  source: string;
  event_id: string | null;
  event_title: string | null;
  greeting_title: string | null;
  provider: string;
  delivery_mode: string;
  quantity: number;
  retail_cents: number;
  provider_cost_cents: number | null;
  status: string;
  refund_needed: boolean;
  created_at: string | Date;
};

type BusinessCardRow = {
  id: string;
  email: string;
  company: string | null;
  quantity: number;
  charge_cents: number;
  provider_cost_cents: number | null;
  status: string;
  test_mode: boolean;
  refund_needed: boolean;
  tracking_url: string | null;
  created_at: string | Date;
};

export async function adminRoutes(app: FastifyInstance) {
  app.register(async (admin) => {
    admin.addHook("onRequest", requireRealAdmin);

    // --- overview counts -------------------------------------------------------
    admin.get("/admin/overview", async () => {
      const r = await db.execute<Record<string, number>>(sql`
        select
          (select count(*) from users)::int as accounts,
          (select count(*) from users u where ${REAL_HOST})::int as real_hosts,
          (select count(*) from users where role = 'admin')::int as admins,
          (select count(*) from users where test_owner_id is not null)::int as test_hosts,
          (select count(*) from users where is_internal)::int as internal_accounts,
          (select count(*) from users where marked_test)::int as marked_test_accounts,
          (select count(*) from users u where ${REAL_HOST} and u.created_at > now() - interval '7 days')::int as new_hosts_7d,
          (select count(*) from events)::int as events,
          (select count(*) from events where status = 'published')::int as published_events,
          (select count(*) from events where status = 'published' and starts_at > now())::int as upcoming_events,
          (select count(*) from guests)::int as guests,
          (select count(*) from guests where rsvp_status = 'attending')::int as attending_guests,
          (select count(*) from greetings)::int as greetings,
          (select count(*) from video_invites where status = 'ready')::int as video_invites_ready,
          (select count(*) from video_invites where status in ('paid','generating'))::int as video_invites_in_queue,
          (select count(*) from video_invites where refund_needed and status <> 'refunded')::int as video_invites_refund_needed,
          (select coalesce(sum(v.price_cents), 0) from video_invites v join users u on u.id = v.host_id
             where v.paid_at is not null and not v.test_mode and v.status <> 'refunded' and ${REAL_HOST})::int as video_revenue_cents,
          (select count(*) from gifts where not test_mode and status = 'paid')::int as gifts_paid,
          (select count(*) from gifts where not test_mode and status = 'disputed')::int as gifts_disputed,
          (select coalesce(sum(amount_cents), 0) from gifts where not test_mode and status = 'paid')::int as gift_volume_cents,
          (select coalesce(sum(platform_fee_cents), 0) from gifts where not test_mode and status = 'paid')::int as gift_platform_fee_cents
      `);
      return r.rows[0];
    });

    // --- marketing ------------------------------------------------------------------
    // Real sign-ups by first-touch utm source (lib/attribution.ts) and, when
    // configured, Meta ads spend/results (lib/metaAds.ts), with cost per
    // sign-up from Facebook/Instagram.
    admin.get("/admin/marketing", async () => {
      const rows = await db.execute<{ source: string | null; medium: string | null; campaign: string | null; total: number; last7: number; last30: number }>(sql`
        select u.signup_source as source, u.signup_medium as medium, u.signup_campaign as campaign,
          count(*)::int as total,
          count(*) filter (where u.created_at > now() - interval '7 days')::int as last7,
          count(*) filter (where u.created_at > now() - interval '30 days')::int as last30
        from users u
        where ${REAL_HOST}
        group by 1, 2, 3
        order by total desc
        limit 50
      `);
      const sources = rows.rows;
      const meta = await metaAdsReport();
      const metaSignups = sources.filter((r) => r.source && (META_SOURCES as readonly string[]).includes(r.source)).reduce((n, r) => n + r.total, 0);
      const metaSpend = meta.configured ? meta.campaigns.reduce((n, c) => n + c.spendCents, 0) : 0;
      return {
        sources,
        meta,
        metaSignups,
        metaSpendCents: metaSpend,
        costPerMetaSignupCents: meta.configured ? costPerSignupCents(metaSpend, metaSignups) : null,
      };
    });

    // --- printer accounts -----------------------------------------------------------
    // Is live mail held because a printer hasn't been paid? (lib/print/funding.ts;
    // cached 5 minutes, ?fresh=1 re-checks now.)
    admin.get("/admin/print/funding", { schema: { querystring: z.object({ fresh: z.string().optional() }) } }, async (req) =>
      printFundingReport({ fresh: (req.query as { fresh?: string }).fresh === "1" }),
    );

    // --- printed cards ------------------------------------------------------------
    // Totals for the period (?days=, default all time), monthly totals for the
    // last 12 months by provider and country, and the 50 newest orders. Test
    // orders and our own accounts are left out everywhere, like video revenue.
    admin.get(
      "/admin/print",
      { schema: { querystring: z.object({ days: z.coerce.number().int().min(1).max(3650).optional() }) } },
      async (req) => {
        const { days } = req.query as { days?: number };
        const since = days ? new Date(Date.now() - days * 86_400_000).toISOString() : null;
        const inPeriod = (col: ReturnType<typeof sql.raw>) =>
          sql`(${since}::timestamptz is null or ${col} >= ${since}::timestamptz)`;

        const totals = await db.execute<PrintTotalsRow>(sql`
          select
            -- A mixed order is two rows (postcards + its hand-out pack part,
            -- migration 0029): orders count once; cards and money add up.
            count(distinct ${ORDER_KEY})::int as orders,
            coalesce(sum(o.quantity), 0)::int as cards,
            coalesce(sum(o.retail_cents), 0)::int as retail_cents,
            count(distinct ${ORDER_KEY}) filter (where o.provider_cost_cents is not null)::int as costed_orders,
            coalesce(sum(o.retail_cents) filter (where o.provider_cost_cents is not null), 0)::int as costed_retail_cents,
            coalesce(sum(o.provider_cost_cents), 0)::int as cost_cents,
            -- Holiday cards (source greeting): inside the totals, and on their own.
            count(distinct ${ORDER_KEY}) filter (where o.source = 'greeting')::int as holiday_orders,
            coalesce(sum(o.quantity) filter (where o.source = 'greeting'), 0)::int as holiday_cards,
            coalesce(sum(o.retail_cents) filter (where o.source = 'greeting'), 0)::int as holiday_retail_cents,
            coalesce(sum(o.retail_cents) filter (where o.source = 'greeting' and o.provider_cost_cents is not null), 0)::int as holiday_costed_retail_cents,
            coalesce(sum(o.provider_cost_cents) filter (where o.source = 'greeting'), 0)::int as holiday_cost_cents,
            (select count(*) from events e join users u on u.id = e.host_id
               where ${REAL_HOST} and ${inPeriod(sql.raw("e.created_at"))})::int as events_created,
            (select count(distinct o.event_id) from print_orders o
               join users u on u.id = o.host_id join events e on e.id = o.event_id
               where ${BILLABLE_PRINT} and ${inPeriod(sql.raw("e.created_at"))})::int as events_with_print,
            (select count(distinct ${ORDER_KEY}) from print_orders o join users u on u.id = o.host_id
               where o.refund_needed and not o.test_mode and ${REAL_HOST})::int as refund_needed
          from print_orders o join users u on u.id = o.host_id
          where ${BILLABLE_PRINT} and ${inPeriod(sql.raw("o.paid_at"))}
        `);

        const months = await db.execute<PrintMonthRow>(sql`
          select
            to_char(date_trunc('month', o.paid_at), 'YYYY-MM') as month,
            o.provider,
            ${PRINT_COUNTRY} as country,
            count(*)::int as orders,
            sum(o.quantity)::int as cards,
            sum(o.retail_cents)::int as retail_cents,
            coalesce(sum(o.retail_cents) filter (where o.provider_cost_cents is not null), 0)::int as costed_retail_cents,
            coalesce(sum(o.provider_cost_cents), 0)::int as cost_cents
          from print_orders o join users u on u.id = o.host_id
          where ${BILLABLE_PRINT} and o.paid_at >= date_trunc('month', now()) - interval '11 months'
          group by 1, 2, 3
          order by 1 desc, 2, 3
        `);

        // Every real, non-test order past checkout (abandoned checkouts left
        // out), so cancelled/failed ones waiting for a refund are visible.
        const recent = await db.execute<PrintRecentRow>(sql`
          select o.id, o.parent_order_id, o.source, o.event_id, e.title as event_title, g.title as greeting_title, o.provider,
                 o.delivery_mode, o.quantity, o.retail_cents, o.provider_cost_cents, o.status, o.refund_needed, o.created_at
          from print_orders o
          join users u on u.id = o.host_id
          left join events e on e.id = o.event_id
          left join greetings g on g.id = o.greeting_id
          where not o.test_mode and ${REAL_HOST} and o.paid_at is not null
          order by o.refund_needed desc, o.created_at desc
          limit 50
        `);

        // Business cards (admin-only, source business_card): our own spend, not
        // revenue (admins are never REAL_HOST), so listed on their own, test
        // orders included and marked.
        const businessCards = await db.execute<BusinessCardRow>(sql`
          select o.id, u.email, o.business_card->>'company' as company, o.quantity, o.charge_cents,
                 o.provider_cost_cents, o.status, o.test_mode, o.refund_needed, o.tracking_url, o.created_at
          from print_orders o join users u on u.id = o.host_id
          where o.source = 'business_card' and o.paid_at is not null
          order by o.created_at desc
          limit 20
        `);

        const t = totals.rows[0];
        const summary = summarizePrint({
          orders: t.orders,
          cards: t.cards,
          retailCents: t.retail_cents,
          costedOrders: t.costed_orders,
          costedRetailCents: t.costed_retail_cents,
          costCents: t.cost_cents,
          eventsCreated: t.events_created,
          eventsWithPrint: t.events_with_print,
        });

        // Merge rows that normalise to the same country (e.g. null and 'US').
        const monthly = new Map<string, { month: string; provider: string; country: string; orders: number; cards: number; retailCents: number; costCents: number; marginCents: number }>();
        for (const m of months.rows) {
          const country = printCountry(m.country, null);
          const key = `${m.month}|${m.provider}|${country}`;
          const row = monthly.get(key) ?? { month: m.month, provider: m.provider, country, orders: 0, cards: 0, retailCents: 0, costCents: 0, marginCents: 0 };
          row.orders += m.orders;
          row.cards += m.cards;
          row.retailCents += m.retail_cents;
          row.costCents += m.cost_cents;
          row.marginCents += m.costed_retail_cents - m.cost_cents;
          monthly.set(key, row);
        }

        return {
          days: days ?? null,
          summary: { ...summary, refundNeeded: t.refund_needed },
          holiday: summarizeHoliday(
            {
              orders: t.holiday_orders,
              cards: t.holiday_cards,
              retailCents: t.holiday_retail_cents,
              costedRetailCents: t.holiday_costed_retail_cents,
              costCents: t.holiday_cost_cents,
            },
            t.retail_cents,
          ),
          monthly: [...monthly.values()],
          businessCards: businessCards.rows.map((b) => ({
            id: b.id,
            orderedBy: b.email,
            company: b.company,
            quantity: b.quantity,
            chargeCents: b.charge_cents,
            costCents: b.provider_cost_cents,
            status: b.status,
            testMode: b.test_mode,
            refundNeeded: b.refund_needed,
            trackingUrl: b.tracking_url,
            createdAt: new Date(b.created_at).toISOString(),
          })),
          recent: recent.rows.map((r) => ({
            id: r.id,
            source: r.source,
            // Mixed orders: the hand-out pack row names the order it belongs to.
            partOf: r.parent_order_id,
            eventId: r.event_id,
            eventTitle: printOrderLabel(r.source, r.event_title, r.greeting_title),
            provider: r.provider,
            mode: r.delivery_mode,
            quantity: r.quantity,
            retailCents: r.retail_cents,
            costCents: r.provider_cost_cents,
            marginCents: orderMarginCents(r.retail_cents, r.provider_cost_cents),
            status: r.status,
            refundNeeded: r.refund_needed,
            createdAt: new Date(r.created_at).toISOString(),
          })),
        };
      },
    );

    // --- users -------------------------------------------------------------------
    admin.get(
      "/admin/users",
      { schema: { querystring: z.object({ q: z.string().max(200).optional() }) } },
      async (req) => {
        const { q } = req.query as { q?: string };
        const term = q?.trim();
        const rows = await db
          .select({
            id: users.id,
            email: users.email,
            displayName: users.displayName,
            role: users.role,
            createdAt: users.createdAt,
            testAsHost: users.testAsHost,
            testOwnerId: users.testOwnerId,
            isInternal: users.isInternal,
            internalLabel: users.internalLabel,
            markedTest: users.markedTest,
            events: sql<number>`(select count(*) from events e where e.host_id = ${users.id})::int`,
            greetings: sql<number>`(select count(*) from greetings g where g.host_id = ${users.id})::int`,
          })
          .from(users)
          .where(term ? or(ilike(users.email, `%${term}%`), ilike(users.displayName, `%${term}%`)) : undefined)
          .orderBy(desc(users.createdAt))
          .limit(200);
        return { users: rows.map(({ testOwnerId, ...u }) => ({ ...u, testHost: testOwnerId !== null })) };
      },
    );

    // Internal / marked-test flags. Neither changes a price, a gate or email:
    // they only keep an account out of customer counts and revenue.
    admin.post(
      "/admin/users/:id/flags",
      {
        schema: {
          params: z.object({ id: z.string().uuid() }),
          body: z.object({
            isInternal: z.boolean().optional(),
            internalLabel: z.string().trim().max(60).nullish(),
            markedTest: z.boolean().optional(),
          }),
        },
      },
      async (req, reply) => {
        const { id } = req.params as { id: string };
        const body = req.body as { isInternal?: boolean; internalLabel?: string | null; markedTest?: boolean };
        const [u] = await db
          .select({ role: users.role, testOwnerId: users.testOwnerId })
          .from(users)
          .where(eq(users.id, id))
          .limit(1);
        if (!u) return reply.code(404).send({ error: "not_found" });
        if (body.markedTest !== undefined && !mayMarkTest(u)) return reply.code(409).send({ error: "cannot_mark_test" });
        if (body.isInternal !== undefined && !mayMarkInternal(u)) return reply.code(409).send({ error: "cannot_mark_internal" });

        const patch: Partial<typeof users.$inferInsert> = {};
        if (body.isInternal !== undefined) {
          patch.isInternal = body.isInternal;
          patch.internalLabel = body.isInternal ? (body.internalLabel || null) : null;
        } else if (body.internalLabel !== undefined) {
          patch.internalLabel = body.internalLabel || null;
        }
        if (body.markedTest !== undefined) patch.markedTest = body.markedTest;
        if (Object.keys(patch).length === 0) return reply.code(400).send({ error: "nothing_to_change" });

        const [updated] = await db
          .update(users)
          .set(patch)
          .where(eq(users.id, id))
          .returning({ id: users.id, isInternal: users.isInternal, internalLabel: users.internalLabel, markedTest: users.markedTest });
        req.log.info({ admin: req.userId, user: id, patch }, "admin changed account flags");
        return updated;
      },
    );

    // --- events -------------------------------------------------------------------
    admin.get(
      "/admin/events",
      { schema: { querystring: z.object({ q: z.string().max(200).optional() }) } },
      async (req) => {
        const { q } = req.query as { q?: string };
        const term = q?.trim();
        const rows = await db
          .select({
            id: events.id,
            title: events.title,
            status: events.status,
            startsAt: events.startsAt,
            createdAt: events.createdAt,
            hostEmail: users.email,
            hostTest: sql<boolean>`(${users.testOwnerId} is not null or ${users.markedTest} or ${users.role} = 'admin')`,
            guests: sql<number>`(select count(*) from guests x where x.event_id = ${events.id})::int`,
            attending: sql<number>`(select count(*) from guests x where x.event_id = ${events.id} and x.rsvp_status = 'attending')::int`,
          })
          .from(events)
          .innerJoin(users, eq(users.id, events.hostId))
          .where(term ? or(ilike(events.title, `%${term}%`), ilike(users.email, `%${term}%`)) : undefined)
          .orderBy(desc(events.createdAt))
          .limit(200);
        return { events: rows };
      },
    );

    // --- video invite orders (the refund queue first) ----------------------------
    admin.get(
      "/admin/video-invites",
      { schema: { querystring: z.object({ refundNeeded: z.enum(["1"]).optional() }) } },
      async (req) => {
        const { refundNeeded } = req.query as { refundNeeded?: "1" };
        const rows = await db
          .select({
            id: videoInvites.id,
            eventId: videoInvites.eventId,
            eventTitle: events.title,
            hostEmail: users.email,
            tier: videoInvites.tier,
            status: videoInvites.status,
            provider: videoInvites.provider,
            priceCents: videoInvites.priceCents,
            testMode: videoInvites.testMode,
            refundNeeded: videoInvites.refundNeeded,
            stripePaymentIntent: videoInvites.stripePaymentIntent,
            error: videoInvites.error,
            attempts: videoInvites.attempts,
            createdAt: videoInvites.createdAt,
            paidAt: videoInvites.paidAt,
          })
          .from(videoInvites)
          .innerJoin(events, eq(events.id, videoInvites.eventId))
          .innerJoin(users, eq(users.id, videoInvites.hostId))
          .where(
            refundNeeded
              ? and(eq(videoInvites.refundNeeded, true), sql`${videoInvites.status} <> 'refunded'`)
              : undefined,
          )
          .orderBy(desc(videoInvites.refundNeeded), desc(videoInvites.createdAt))
          .limit(200);
        return { orders: rows };
      },
    );

    // --- cash gifts (disputes first: the platform is liable) ---------------------
    admin.get("/admin/gifts", async () => {
      const rows = await db
        .select({
          id: gifts.id,
          eventTitle: events.title,
          hostEmail: users.email,
          guestName: gifts.guestName,
          amountCents: gifts.amountCents,
          platformFeeCents: gifts.platformFeeCents,
          totalCents: gifts.totalCents,
          status: gifts.status,
          testMode: gifts.testMode,
          stripePaymentIntent: gifts.stripePaymentIntent,
          destinationAccount: gifts.destinationAccount,
          createdAt: gifts.createdAt,
          paidAt: gifts.paidAt,
          disputedAt: gifts.disputedAt,
        })
        .from(gifts)
        .innerJoin(events, eq(events.id, gifts.eventId))
        .innerJoin(users, eq(users.id, gifts.hostId))
        .where(sql`${gifts.status} <> 'expired'`)
        .orderBy(sql`(${gifts.status} = 'disputed') desc`, desc(gifts.createdAt))
        .limit(300);
      return { gifts: rows };
    });

    // Ops refunded the order in Stripe: record it (failed -> refunded).
    admin.post(
      "/admin/video-invites/:id/refunded",
      { schema: { params: z.object({ id: z.string().uuid() }) } },
      async (req, reply) => {
        const { id } = req.params as { id: string };
        const [row] = await db
          .update(videoInvites)
          .set({ status: "refunded", refundNeeded: false, updatedAt: new Date() })
          .where(and(eq(videoInvites.id, id), eq(videoInvites.status, "failed")))
          .returning({ id: videoInvites.id, status: videoInvites.status });
        if (!row) return reply.code(409).send({ error: "not_failed" });
        req.log.info({ admin: req.userId, order: id }, "video invite marked refunded");
        return row;
      },
    );
  });
}
