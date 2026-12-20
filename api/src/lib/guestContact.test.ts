import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mayContactGuests, owedByPendingJob } from "./guestContact.js";
import { eventWantsReminders } from "./features/reminders.js";

const now = new Date("2026-12-20T12:00:00Z");
const soon = new Date("2026-12-27T18:00:00Z");
const guest = { email: "a@example.com", invitedAt: null, inviteQueuedAt: new Date("2026-12-20T10:00:00Z") };

test("drafts never contact guests", () => {
  assert.equal(mayContactGuests({ status: "draft" }), false);
  assert.equal(mayContactGuests({ status: "cancelled" }), false);
  assert.equal(mayContactGuests({ status: "archived" }), false);
  assert.equal(mayContactGuests({ status: "published" }), true);
});

test("pending job: a draft's guests are never owed an invitation", () => {
  assert.equal(owedByPendingJob({ status: "draft", startsAt: soon }, guest, now), false);
});

test("pending job: only guests a host send queued", () => {
  const live = { status: "published", startsAt: soon };
  assert.equal(owedByPendingJob(live, guest, now), true);
  // Added on a draft (or from the Guests step without sending), then the event
  // went live by a WhatsApp share: not queued, so the job leaves them alone.
  assert.equal(owedByPendingJob(live, { ...guest, inviteQueuedAt: null }, now), false);
  assert.equal(owedByPendingJob(live, { ...guest, invitedAt: now }, now), false);
  assert.equal(owedByPendingJob(live, { ...guest, email: null }, now), false);
  assert.equal(owedByPendingJob({ status: "published", startsAt: new Date("2026-12-01T00:00:00Z") }, guest, now), false);
});

test("reminders skip drafts", () => {
  const ev = { status: "draft", remindersEnabled: true, startsAt: new Date(now.getTime() + 24 * 3600_000) };
  assert.equal(eventWantsReminders(ev as Parameters<typeof eventWantsReminders>[0], now), false);
});

// The SQL in the job and the routes must keep the rules above. Cheap source
// checks, because those paths need a database to run.
test("send paths keep the draft and queued guards", () => {
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  const job = src("../jobs/pendingInvitations.ts");
  assert.match(job, /eq\(events\.status, "published"\)/);
  assert.match(job, /isNotNull\(guests\.inviteQueuedAt\)/);
  assert.match(src("../jobs/reminders.ts"), /eq\(events\.status, "published"\)/);
  const guests = src("../routes/guests.ts");
  assert.match(guests, /mayContactGuests\(event\)/);
  assert.match(guests, /queueInvitations\(/);
  const ann = src("../routes/announcements.ts");
  assert.equal((ann.match(/mayContactGuests\(event\)/g) ?? []).length, 2);
});
