import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/lib/context.ts", () => ({ repo: {} }));
const { parsePriceInformation } = await import("../../src/lib/boerseFrankfurt.ts");
const { frankfurtPriceItem } = await import("../../src/lib/foreignMixJobs.ts");

// The API's answer for the Bund on 2026-12-14 (fields trimmed to those used, plus a few others).
const BUND = {
  changeToPrevDayAbsolute: 0.002,
  closingPricePrevTradingDay: 97.368,
  currency: { originalValue: "EUR", translations: { others: "Euro" } },
  dayHigh: 97.383,
  dayLow: 97.34,
  isin: "DE0001102523",
  lastPrice: 97.37,
  mic: "XFRA",
  priceFixings: 3,
  timestampLastPrice: "2026-12-14T17:00:13+01:00",
  tradedInPercent: true,
  tradingTimeEnd: "17:30:00",
  tradingTimeStart: "08:00:00",
  turnoverInEur: 46154.78,
  turnoverNominal: 47400,
};

describe("Börse Frankfurt's last price", () => {
  it("is the day's close once trading has ended (17:30 Frankfurt time)", () => {
    const p = parsePriceInformation(BUND, new Date("2026-12-14T21:10:00Z"))!;
    expect(p).toEqual({
      date: "2026-12-14",
      close: 97.37,
      high: 97.383,
      low: 97.34,
      volume: 47400,
      time: "2026-12-14T16:00:13.000Z",
      currency: "EUR",
      closed: true,
    });
    const item = frankfurtPriceItem({ isin: "DE0001102523", currency: "EUR" }, p, "now");
    expect([item.SK, item.venue, item.status, item.source, item.traded, item.quoteTime]).toEqual([
      "PX#XFRA#2026-12-14",
      "XFRA",
      "final",
      "boerse-frankfurt",
      true,
      undefined,
    ]);
  });

  it("is a provisional quote during trading", () => {
    const p = parsePriceInformation(BUND, new Date("2026-12-14T16:10:00Z"))!; // 17:10 in Frankfurt
    expect(p.closed).toBe(false);
    const item = frankfurtPriceItem({ isin: "DE0001102523", currency: "EUR" }, p, "now");
    expect([item.status, item.quoteTime]).toEqual(["provisional", "2026-12-14T16:00:13.000Z"]);
  });

  it("is an earlier day's close when nothing has been priced today", () => {
    expect(parsePriceInformation(BUND, new Date("2026-12-15T09:00:00Z"))!.closed).toBe(true);
  });

  it("is missing when the bond has no price", () => {
    expect(parsePriceInformation({ lastPrice: null, timestampLastPrice: null }, new Date())).toBeUndefined();
  });

  it("is quoted, not traded, on a day with no turnover", () => {
    const p = parsePriceInformation({ ...BUND, turnoverNominal: 0 }, new Date("2026-12-14T21:10:00Z"))!;
    expect(frankfurtPriceItem({ isin: "DE0001102523", currency: "EUR" }, p, "now").traded).toBe(false);
  });
});
