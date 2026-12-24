import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  activatedInTime,
  cleanRefCode,
  daysSince,
  inReturnWindow,
  ipBurstFlag,
  isQualified,
  isRealGuestReply,
  networkPrefix,
  noRealGuestsFlag,
  nudgeConverts,
  nudgeDue,
  REF_IP_BURST_MAX,
  returnStamp,
  shouldTag,
  signupFlagReason,
  shouldTouch,
  showNudge,
  stampNudged,
} from "./policy.js";

const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date("2026-12-01T10:00:00Z");
const at = (days: number, extraMs = 0) => new Date(T0.getTime() + days * DAY + extraMs);

describe("referral codes", () => {
  it("uppercases and validates", () => {
    assert.equal(cleanRefCode("abc123"), "ABC123");
    assert.equal(cleanRefCode(" priya7 "), "PRIYA7");
    assert.equal(cleanRefCode("AB"), null);
    assert.equal(cleanRefCode("A".repeat(17)), null);
    assert.equal(cleanRefCode("AB-12"), null);
    assert.equal(cleanRefCode("ab c"), null);
    assert.equal(cleanRefCode(42), null);
    assert.equal(cleanRefCode(undefined), null);
  });

  it("tags when the counter is down, not when it says inactive", () => {
    assert.equal(shouldTag("error"), true);
    assert.equal(shouldTag({ active: true }), true);
    assert.equal(shouldTag({ active: false }), false);
  });
});

describe("qualification math", () => {
  const base = { refCode: "ABC", createdAt: T0, activatedAt: at(2), refReturnedAt: at(30), refFlag: false };

  it("counts days from sign-up", () => {
    assert.equal(daysSince(T0, T0), 0);
    assert.equal(daysSince(T0, at(1, -1)), 0);
    assert.equal(daysSince(T0, at(1)), 1);
  });

  it("activation within 7 days", () => {
    assert.equal(activatedInTime(T0, at(0)), true);
    assert.equal(activatedInTime(T0, at(7)), true);
    assert.equal(activatedInTime(T0, at(7, 1)), false);
    assert.equal(activatedInTime(T0, null), false);
    assert.equal(activatedInTime(T0, at(0, -1)), false);
  });

  it("return window is day 23..37 inclusive", () => {
    assert.equal(inReturnWindow(T0, at(23, -1)), false);
    assert.equal(inReturnWindow(T0, at(23)), true);
    assert.equal(inReturnWindow(T0, at(37)), true);
    assert.equal(inReturnWindow(T0, at(38, -1)), true);
    assert.equal(inReturnWindow(T0, at(38)), false);
  });

  it("qualified needs code, in-time activation, return, no flag", () => {
    assert.equal(isQualified(base), true);
    assert.equal(isQualified({ ...base, refCode: null }), false);
    assert.equal(isQualified({ ...base, activatedAt: at(8) }), false);
    assert.equal(isQualified({ ...base, activatedAt: null }), false);
    assert.equal(isQualified({ ...base, refReturnedAt: null }), false);
    assert.equal(isQualified({ ...base, refReturnedAt: at(22) }), false);
    assert.equal(isQualified({ ...base, refReturnedAt: at(40) }), false);
    assert.equal(isQualified({ ...base, refFlag: true }), false);
  });

  it("stamps the return only once, only inside the window, only for referred users", () => {
    const u = { refCode: "ABC", createdAt: T0, refReturnedAt: null };
    assert.equal(returnStamp(u, at(10)), null);
    assert.deepEqual(returnStamp(u, at(25)), at(25));
    assert.equal(returnStamp({ ...u, refReturnedAt: at(24) }, at(25)), null);
    assert.equal(returnStamp({ ...u, refCode: null }, at(25)), null);
    assert.equal(returnStamp(u, at(38)), null);
  });

  it("last_seen_at at most once a UTC day", () => {
    assert.equal(shouldTouch(null, T0), true);
    assert.equal(shouldTouch(new Date("2026-12-01T00:00:01Z"), new Date("2026-12-01T23:59:59Z")), false);
    assert.equal(shouldTouch(new Date("2026-12-01T23:59:59Z"), new Date("2026-12-02T00:00:01Z")), true);
  });
});

describe("fraud flags", () => {
  it("(a) device / (b) networks: hashes the /24 and /48, never the address", () => {
    assert.equal(networkPrefix("203.0.113.77"), "203.0.113.0/24");
    assert.equal(networkPrefix("203.0.113.5"), networkPrefix("203.0.113.200"));
    assert.notEqual(networkPrefix("203.0.113.5"), networkPrefix("203.0.114.5"));
    assert.equal(networkPrefix("::ffff:198.51.100.9"), "198.51.100.0/24");
    assert.equal(networkPrefix("2001:db8:abcd:12::1"), "2001:db8:abcd::/48");
    assert.equal(networkPrefix("2001:0db8:abcd:0099:0000:0000:0000:0001"), "2001:db8:abcd::/48");
    assert.equal(networkPrefix("2001:db8::1"), "2001:db8:0::/48");
    assert.equal(networkPrefix("999.1.1.1"), null);
    assert.equal(networkPrefix("nonsense"), null);
    assert.equal(networkPrefix(""), null);
  });

  it("(a) a second account on the same device is flagged", () => {
    const f = (d: number, b = 0, referred = true) =>
      signupFlagReason({ referred, earlierAccountsOnDevice: d, earlierBurstSignups: b });
    assert.equal(f(0), null);
    assert.equal(f(1), "same_device");
    assert.equal(f(1, 5), "same_device");
    assert.equal(f(0, 3), "ip_burst");
    assert.equal(f(0, 2), null);
    assert.equal(f(1, 5, false), null); // not referred: nothing to flag
  });

  it("(b) more than 3 sign-ups per code per network in 24h flags the extras", () => {
    assert.equal(REF_IP_BURST_MAX, 3);
    assert.equal(ipBurstFlag(0), false);
    assert.equal(ipBurstFlag(2), false); // this is the 3rd
    assert.equal(ipBurstFlag(3), true); // the 4th
    assert.equal(ipBurstFlag(10), true);
  });

  it("(c) a real guest is someone other than the host by user, email or device", () => {
    const host = { userId: "u1", email: "Host@Example.com", deviceHash: "d1" };
    assert.equal(isRealGuestReply(host, { responderUserId: null, email: "friend@example.com", deviceHash: "d2" }), true);
    assert.equal(isRealGuestReply(host, { responderUserId: null, email: null, deviceHash: null }), true);
    assert.equal(isRealGuestReply(host, { responderUserId: "u1", email: null, deviceHash: null }), false);
    assert.equal(isRealGuestReply(host, { responderUserId: null, email: "host@example.com ", deviceHash: null }), false);
    assert.equal(isRealGuestReply(host, { responderUserId: null, email: "x@example.com", deviceHash: "d1" }), false);
    assert.equal(
      isRealGuestReply({ ...host, deviceHash: null }, { responderUserId: null, email: "x@example.com", deviceHash: "d1" }),
      true,
    );
  });

  it("(c) no_real_guests is decided after day 37, only for event activation", () => {
    const u = { createdAt: T0, activatedVia: "event" };
    assert.equal(noRealGuestsFlag(u, 0, at(37)), null); // still day 37: wait
    assert.equal(noRealGuestsFlag(u, 0, at(38)), true);
    assert.equal(noRealGuestsFlag(u, 1, at(38)), false);
    assert.equal(noRealGuestsFlag({ ...u, activatedVia: "rsvp" }, 0, at(60)), false);
    assert.equal(noRealGuestsFlag({ ...u, activatedVia: null }, 0, at(60)), false);
  });
});

describe("nudges", () => {
  it("due after 14 days with no event in 30 days (or never)", () => {
    assert.equal(nudgeDue({ createdAt: T0, lastEventCreatedAt: null }, at(13)), false);
    assert.equal(nudgeDue({ createdAt: T0, lastEventCreatedAt: null }, at(14)), true);
    assert.equal(nudgeDue({ createdAt: T0, lastEventCreatedAt: at(1) }, at(20)), false);
    assert.equal(nudgeDue({ createdAt: T0, lastEventCreatedAt: at(1) }, at(31)), true);
    assert.equal(nudgeDue({ createdAt: T0, lastEventCreatedAt: at(40) }, at(60)), false);
  });

  it("a dismissed banner stays hidden 30 days", () => {
    const u = { createdAt: T0, lastEventCreatedAt: null };
    assert.equal(showNudge({ ...u, nudgeDismissedAt: null }, at(20)), true);
    assert.equal(showNudge({ ...u, nudgeDismissedAt: at(20) }, at(30)), false);
    assert.equal(showNudge({ ...u, nudgeDismissedAt: at(20) }, at(50)), true);
  });

  it("nudged_at stamps once per 30-day cycle", () => {
    assert.equal(stampNudged(null, at(20)), true);
    assert.equal(stampNudged(at(20), at(25)), false);
    assert.equal(stampNudged(at(20), at(50)), true);
  });

  it("converts when an event follows within 14 days, once per nudge", () => {
    assert.equal(nudgeConverts({ nudgedAt: null, nudgeConvertedAt: null }, at(20)), false);
    assert.equal(nudgeConverts({ nudgedAt: at(20), nudgeConvertedAt: null }, at(34)), true);
    assert.equal(nudgeConverts({ nudgedAt: at(20), nudgeConvertedAt: null }, at(34, 1)), false);
    assert.equal(nudgeConverts({ nudgedAt: at(20), nudgeConvertedAt: at(22) }, at(25)), false);
    assert.equal(nudgeConverts({ nudgedAt: at(50), nudgeConvertedAt: at(22) }, at(55)), true);
  });
});
