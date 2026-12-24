import { sweepNoRealGuests } from "../lib/referrals/index.js";

// Referral fraud check (c) "no_real_guests" (lib/referrals): a few times a
// day, flag referred users who activated by creating an event and had no RSVP
// from anyone but themselves by day 37. One UPDATE, idempotent (it only
// touches unflagged rows), so a second API copy or a missed tick is harmless.

const EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_RUN_MS = 11 * 60 * 1000;

export function startReferralFlagsJob(log: (msg: string) => void): void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const n = await sweepNoRealGuests();
      if (n > 0) log(`referral flags: no_real_guests=${n}`);
    } catch (err) {
      log(`referral flags failed: ${String(err)}`);
    } finally {
      running = false;
    }
  };
  setTimeout(() => {
    void tick();
    setInterval(() => void tick(), EVERY_MS).unref?.();
  }, FIRST_RUN_MS).unref?.();
}
