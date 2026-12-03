import { and, asc, eq, lte } from "drizzle-orm";
import { db } from "../db/index.js";
import { greetings, pandaVideos, scheduledSends } from "../db/schema.js";
import { env } from "../env.js";
import { buildGreetingEmail } from "../lib/emails/greeting.js";
import { buildPandaVideoEmail } from "../lib/emails/pandaVideo.js";
import { mergeSentRecipients } from "../lib/greetingRecipients.js";
import { greetingViewUrl } from "../lib/greetingViewLink.js";
import { mailerConfigured } from "../lib/mailer.js";
import { sendGuestMail } from "../lib/testMode/index.js";
import { deleteObject, getObjectBytes, pandaVideoPosterKey } from "../plugins/r2.js";

// Dispatches "send later" greeting emails whose time has come.
//
// A greeting send is otherwise stateless — the browser renders the card and the
// route inlines it on the spot — so scheduling stores the recipients, the send
// options and the rendered card (in R2) in a `scheduled_sends` row. This job is
// the other half: once a minute it picks up due rows and sends them through the
// same guest-mail path, so test-mode suppression and the daily allowance apply
// exactly as they do to an immediate send.
//
// Like pendingInvitations, it is a plain interval in the one API container, not
// a cron service: there is exactly one of these and nothing to keep in sync.

const EVERY_MS = 60 * 1000;
const FIRST_RUN_MS = 30 * 1000;
// A bound on one pass, not a budget — the gateway allowance is the real limit.
const MAX_PER_RUN = 50;
// After this many failed attempts a row is parked as failed rather than retried
// forever (a permanently bad address, say).
const MAX_ATTEMPTS = 3;

export type ScheduledRun = { sent: number; failed: number; retried: number };

export async function dispatchScheduledSends(log: (msg: string) => void): Promise<ScheduledRun> {
  const summary: ScheduledRun = { sent: 0, failed: 0, retried: 0 };
  // No mailer, nothing to do — leave the rows pending for when one is configured.
  if (!mailerConfigured()) return summary;

  // Reclaim rows a crashed run left mid-flight. Runs never overlap (the caller's
  // `running` guard), so any 'sending' row at the start of a run is a leftover
  // from a process that died between claiming and marking it — put it back so it
  // isn't stuck forever. At-least-once: a crash in the tiny window after the
  // gateway accepted it but before the mark could resend it, which for a
  // greeting is a far better failure than silently never arriving.
  await db
    .update(scheduledSends)
    .set({ status: "pending" })
    .where(eq(scheduledSends.status, "sending"));

  const due = await db
    .select({ id: scheduledSends.id })
    .from(scheduledSends)
    .where(and(eq(scheduledSends.status, "pending"), lte(scheduledSends.scheduledAt, new Date())))
    .orderBy(asc(scheduledSends.scheduledAt))
    .limit(MAX_PER_RUN);

  for (const { id } of due) {
    // Claim the row: pending → sending, conditional on it still being pending,
    // so two overlapping passes (or a restart mid-run) can never send it twice.
    const [row] = await db
      .update(scheduledSends)
      .set({ status: "sending" })
      .where(and(eq(scheduledSends.id, id), eq(scheduledSends.status, "pending")))
      .returning();
    if (!row) continue;

    try {
      // A panda video send (migration 0021) — no card image, no re-render:
      // the video sits behind its public /p/<id> page, so the mail is built
      // fresh here exactly as the immediate send builds it.
      if (row.pandaVideoId) {
        const [video] = await db
          .select()
          .from(pandaVideos)
          .where(eq(pandaVideos.id, row.pandaVideoId))
          .limit(1);
        if (!video) {
          await db
            .update(scheduledSends)
            .set({ status: "failed", error: "panda_video_deleted" })
            .where(eq(scheduledSends.id, row.id));
          continue;
        }
        const poster = await getObjectBytes(pandaVideoPosterKey(video.hostId, video.id))
          .then((b) => ({ content: b.toString("base64"), type: "image/jpeg" }))
          .catch(() => null);
        const messages = row.recipients.map((r) =>
          buildPandaVideoEmail({
            to: r.email,
            fromName: video.fromName,
            cardMessage: video.cardText,
            message: row.message?.trim() || null,
            viewUrl: `${env.WEB_ORIGIN}/p/${video.id}`,
            poster,
          }),
        );
        const result = await sendGuestMail(row.hostId, messages, (m) =>
          log(`scheduled panda send ${row.id}: ${m}`),
        );
        if (result.quotaExhausted && result.delivered === 0 && result.testSuppressed === 0) {
          await db
            .update(scheduledSends)
            .set({ status: "pending" })
            .where(eq(scheduledSends.id, row.id));
          log("scheduled sends: daily allowance spent, stopping until it resets");
          break;
        }
        if (result.delivered > 0 || result.testSuppressed > 0) {
          await db
            .update(scheduledSends)
            .set({ status: "sent", sentAt: new Date(), error: null })
            .where(eq(scheduledSends.id, row.id));
          // Record it on the video the same way an immediate send does, so a
          // dispatched email shows up in "Already sent to" (migration 0022).
          await db
            .update(pandaVideos)
            .set({ sentRecipients: mergeSentRecipients(video.sentRecipients ?? [], row.recipients) })
            .where(eq(pandaVideos.id, video.id));
          summary.sent += 1;
          log(`scheduled panda send ${row.id} delivered=${result.delivered} suppressed=${result.testSuppressed}`);
        } else {
          const attempts = row.attempts + 1;
          const giveUp = attempts >= MAX_ATTEMPTS;
          await db
            .update(scheduledSends)
            .set({
              status: giveUp ? "failed" : "pending",
              attempts,
              error: `delivered=0 failed=${result.failed}`,
            })
            .where(eq(scheduledSends.id, row.id));
          if (giveUp) summary.failed += 1;
          else summary.retried += 1;
        }
        continue;
      }

      if (!row.greetingId) {
        // Neither kind — a row no route of ours writes. Park it visibly.
        await db
          .update(scheduledSends)
          .set({ status: "failed", error: "no_target" })
          .where(eq(scheduledSends.id, row.id));
        continue;
      }

      const [greeting] = await db
        .select()
        .from(greetings)
        .where(eq(greetings.id, row.greetingId))
        .limit(1);
      if (!greeting) {
        // The greeting is gone (its delete should have cascaded this row away,
        // but guard anyway). Nothing to send.
        await db
          .update(scheduledSends)
          .set({ status: "failed", error: "greeting_deleted" })
          .where(eq(scheduledSends.id, row.id));
        continue;
      }

      let image: { content: string; type: string } | undefined;
      if (row.imageKey && row.imageType) {
        const bytes = await getObjectBytes(row.imageKey);
        image = { content: bytes.toString("base64"), type: row.imageType };
      }

      const subject = row.subject?.trim() || greeting.title;
      const message = row.message?.trim() ?? greeting.message ?? null;
      const viewUrl = await greetingViewUrl(row.greetingId, greeting.templateId, greeting.themeOverrides);
      const messages = row.recipients.map((r) =>
        buildGreetingEmail({
          to: r.email,
          title: subject,
          message,
          fromName: greeting.hostDisplayName,
          image,
          viewUrl,
        }),
      );

      const result = await sendGuestMail(row.hostId, messages, (m) =>
        log(`scheduled send ${row.id}: ${m}`),
      );

      // The allowance is spent. Put the row back to pending (no attempt spent)
      // and stop — next tick, or tomorrow, picks it up. Carrying on would burn
      // the rest of the batch into guaranteed rejections.
      if (result.quotaExhausted && result.delivered === 0 && result.testSuppressed === 0) {
        await db
          .update(scheduledSends)
          .set({ status: "pending" })
          .where(eq(scheduledSends.id, row.id));
        log("scheduled sends: daily allowance spent, stopping until it resets");
        break;
      }

      const reached = result.delivered > 0 || result.testSuppressed > 0;
      if (reached) {
        await db
          .update(scheduledSends)
          .set({ status: "sent", sentAt: new Date(), error: null })
          .where(eq(scheduledSends.id, row.id));
        // Record it on the greeting the same way an immediate send does —
        // otherwise a dispatched card vanished from "Scheduled" without ever
        // showing up in "Already sent to", leaving no trace it went out at all.
        await db
          .update(greetings)
          .set({
            sentRecipients: mergeSentRecipients(greeting.sentRecipients ?? [], row.recipients),
            updatedAt: new Date(),
          })
          .where(eq(greetings.id, row.greetingId));
        // The stored card has done its job; don't leave it in the bucket.
        if (row.imageKey) await deleteObject(row.imageKey).catch(() => {});
        summary.sent += 1;
        log(`scheduled send ${row.id} delivered=${result.delivered} suppressed=${result.testSuppressed}`);
      } else {
        // Nobody reached and not a quota stop — a real failure. Retry a couple
        // of times, then park it.
        const attempts = row.attempts + 1;
        const giveUp = attempts >= MAX_ATTEMPTS;
        await db
          .update(scheduledSends)
          .set({
            status: giveUp ? "failed" : "pending",
            attempts,
            error: `delivered=0 failed=${result.failed}`,
          })
          .where(eq(scheduledSends.id, row.id));
        if (giveUp) summary.failed += 1;
        else summary.retried += 1;
      }
    } catch (err) {
      // Any unexpected error (R2 read, DB) — count an attempt and leave it for
      // a retry, or park it if it has failed too often. Never throw out of here.
      const attempts = row.attempts + 1;
      const giveUp = attempts >= MAX_ATTEMPTS;
      await db
        .update(scheduledSends)
        .set({ status: giveUp ? "failed" : "pending", attempts, error: String(err).slice(0, 500) })
        .where(eq(scheduledSends.id, row.id))
        .catch(() => {});
      if (giveUp) summary.failed += 1;
      else summary.retried += 1;
      log(`scheduled send ${row.id} errored: ${String(err)}`);
    }
  }

  return summary;
}

// Started from index.ts. See pendingInvitations for why this is a plain
// interval rather than a cron service.
export function startScheduledSendsJob(log: (msg: string) => void): void {
  let running = false;

  const tick = async () => {
    if (running) return; // not re-entrant — a slow gateway pass must not overlap
    running = true;
    try {
      const result = await dispatchScheduledSends(log);
      if (result.sent || result.failed || result.retried) {
        log(
          `scheduled sends run: sent=${result.sent} failed=${result.failed} retried=${result.retried}`,
        );
      }
    } catch (err) {
      // Never throw out of a timer — an unhandled rejection would take the API
      // down over a queued greeting.
      log(`scheduled sends failed: ${String(err)}`);
    } finally {
      running = false;
    }
  };

  setTimeout(() => {
    void tick();
    setInterval(() => void tick(), EVERY_MS).unref?.();
  }, FIRST_RUN_MS).unref?.();
}
