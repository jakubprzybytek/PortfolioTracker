import { describe, expect, it } from "vitest";
import { foreignMixChanges, foreignMixPrices, type PriceItem } from "../src/index.ts";

const BUND = "DE0001102523";
const px = (
  venue: string,
  date: string,
  close: number,
  status: "final" | "provisional" = "final",
  source = venue.toLowerCase(),
): PriceItem => ({
  PK: `INST#${BUND}`,
  SK: `PX#${venue}#${date}`,
  isin: BUND,
  venue,
  date,
  open: null,
  high: null,
  low: null,
  close,
  volume: 0,
  trades: 0,
  turnover: 0,
  traded: true,
  currency: "EUR",
  source,
  fetchedAt: "2026-12-15T21:10:00Z",
  status,
});

describe("the foreign bonds' composite series", () => {
  it("takes, per day, the best venue that has a price: Frankfurt, Stuttgart, IBKR, calculated", () => {
    const { prices } = foreignMixPrices([
      px("IBKR", "2026-12-02", 97.3),
      px("XSTU", "2026-12-02", 97.31, "final", "onvista"),
      px("CALC", "2026-12-03", 96),
      px("IBKR", "2026-12-03", 97.33),
      px("XFRA", "2026-12-15", 97.37, "final", "boerse-frankfurt"),
      px("IBKR", "2026-12-15", 97.36),
    ]);
    expect(prices.map((p) => [p.SK, p.venue, p.fromVenue, p.close, p.source])).toEqual([
      ["PX#FOREIGN-MIX#2026-12-02", "FOREIGN-MIX", "XSTU", 97.31, "onvista"],
      ["PX#FOREIGN-MIX#2026-12-03", "FOREIGN-MIX", "IBKR", 97.33, "ibkr"],
      ["PX#FOREIGN-MIX#2026-12-15", "FOREIGN-MIX", "XFRA", 97.37, "boerse-frankfurt"],
    ]);
  });

  it("prefers a final price of a lesser venue to a provisional quote of a better one", () => {
    const { prices } = foreignMixPrices([
      px("XFRA", "2026-12-15", 97.4, "provisional"),
      px("IBKR", "2026-12-15", 97.36),
    ]);
    expect(prices.map((p) => [p.fromVenue, p.status])).toEqual([["IBKR", "final"]]);
    expect(foreignMixPrices([px("XFRA", "2026-12-15", 97.4, "provisional")]).prices[0]!.status).toBe("provisional");
  });

  it("takes a calculated price only when no market has one, not even a provisional quote", () => {
    const { prices } = foreignMixPrices([
      px("CALC", "2026-12-15", 98.2),
      px("XFRA", "2026-12-15", 97.4, "provisional"),
      px("CALC", "2026-12-16", 98.21),
    ]);
    expect(prices.map((p) => [p.date, p.fromVenue])).toEqual([
      ["2026-12-15", "XFRA"],
      ["2026-12-16", "CALC"],
    ]);
  });

  it("reports days on which another venue's final price is more than 0.05 off (calculated prices aside)", () => {
    const { disagreements } = foreignMixPrices([
      px("XFRA", "2026-12-14", 97.37),
      px("IBKR", "2026-12-14", 97.355),
      px("XFRA", "2026-12-15", 97.5),
      px("IBKR", "2026-12-15", 97.4),
      px("CALC", "2026-12-15", 96),
    ]);
    expect(disagreements).toEqual(["2026-12-15: XFRA 97.5 vs IBKR 97.4"]);
  });

  it("ignores venues outside the composite", () => {
    expect(foreignMixPrices([px("XWAR", "2026-12-15", 100)]).prices).toEqual([]);
  });

  it("writes only the days that change, and removes days no venue has a price for any more", () => {
    const wanted = foreignMixPrices([px("XFRA", "2026-12-14", 97.37), px("IBKR", "2026-12-15", 97.4)]).prices;
    const stored = [
      { ...wanted[0]!, fetchedAt: "earlier" }, // same price, fetched again: unchanged
      { ...wanted[1]!, close: 97.3 }, // changed
      foreignMixPrices([px("IBKR", "2026-12-16", 97.5)]).prices[0]!, // gone
    ];
    const { put, remove } = foreignMixChanges(stored, wanted);
    expect(put.map((p) => p.date)).toEqual(["2026-12-15"]);
    expect(remove).toEqual(["2026-12-16"]);
  });
});
