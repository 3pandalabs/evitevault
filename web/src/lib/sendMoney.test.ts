import { describe, expect, it } from "vitest";
import { normaliseHandle, parseAmount, parseContact, payLink } from "./sendMoney";

describe("send money links", () => {
  it("normalises what people paste", () => {
    expect(normaliseHandle("venmo", "@meera-rao")).toBe("meera-rao");
    expect(normaliseHandle("venmo", "https://venmo.com/u/meera-rao")).toBe("meera-rao");
    expect(normaliseHandle("cashapp", "$meera")).toBe("meera");
    expect(normaliseHandle("cashapp", "cash.app/$meera")).toBe("meera");
    expect(normaliseHandle("paypal", "paypal.me/meerarao")).toBe("meerarao");
    expect(normaliseHandle("venmo", "ab")).toBeNull();
    expect(normaliseHandle("paypal", "meera rao")).toBeNull();
    expect(normaliseHandle("cashapp", "")).toBeNull();
  });

  it("accepts whole dollars 1-2000 only", () => {
    expect(parseAmount("$51")).toBe(51);
    expect(parseAmount("1,001")).toBe(1001);
    expect(parseAmount(0)).toBeNull();
    expect(parseAmount("10.50")).toBeNull();
    expect(parseAmount(2001)).toBeNull();
  });

  it("builds prefilled pay links", () => {
    expect(payLink("venmo", "@meera-rao", 21, "Happy Diwali!")).toBe(
      "https://venmo.com/meera-rao?txn=pay&amount=21&note=Happy+Diwali%21",
    );
    expect(payLink("cashapp", "$meera", "51", "x")).toBe("https://cash.app/$meera/51");
    expect(payLink("paypal", "meerarao", 101, "")).toBe("https://paypal.me/meerarao/101USD");
    expect(payLink("venmo", "@meera-rao", 0, "")).toBeNull();
    expect(payLink("paypal", "bad handle", 11, "")).toBeNull();
  });

  it("accepts a phone or an email for the no-username path", () => {
    expect(parseContact("(201) 555-0123")).toBe("2015550123");
    expect(parseContact("+1 201 555 0123")).toBe("+12015550123");
    expect(parseContact(" Meera@Example.com ")).toBe("meera@example.com");
    expect(parseContact("12345")).toBeNull();
    expect(parseContact("meera@")).toBeNull();
  });
});
