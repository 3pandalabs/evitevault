import { describe, expect, it } from "vitest";
import { parseCookie } from "../../lib/referral";
import { GET } from "./route";

const get = (query: string, cookie?: string) =>
  GET(new Request(`https://rsvpvault.3pandalabs.com/get${query}`, { headers: cookie ? { cookie } : {} }));
const PLAY = "https://play.google.com/store/apps/details?id=com.threepandalabs.rsvpvault";

describe("/get", () => {
  it("keeps the code in the cookie sign-up reads, then opens Google Play", () => {
    const res = get("?ref=priya01");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${PLAY}&referrer=ref%3DPRIYA01`);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^rv_ref=PRIYA01\.\d{13}; Max-Age=2592000; Path=\/; SameSite=Lax; Secure$/);
    expect(parseCookie(cookie)?.code).toBe("PRIYA01");
  });

  it("the first code wins while it is fresh", () => {
    const res = get("?ref=SECOND1", `a=1; rv_ref=FIRST01.${Date.now() - 86_400_000}`);
    expect(res.headers.get("location")).toBe(`${PLAY}&referrer=ref%3DFIRST01`);
    expect(res.headers.get("set-cookie")).toBeNull();
    const old = get("?ref=SECOND1", `rv_ref=FIRST01.${Date.now() - 31 * 86_400_000}`);
    expect(old.headers.get("set-cookie")).toMatch(/^rv_ref=SECOND1\./);
  });

  it("no code or a bad one: just Google Play, no cookie", () => {
    for (const q of ["", "?ref=", "?ref=a%0d%0aX:1", "?ref=%3Cb%3E"]) {
      const res = get(q);
      expect(res.headers.get("location")).toBe(PLAY);
      expect(res.headers.get("set-cookie")).toBeNull();
    }
  });
});
