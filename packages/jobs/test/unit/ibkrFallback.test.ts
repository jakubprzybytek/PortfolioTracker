import { describe, expect, it, vi } from "vitest";
import { parseFlexStatement, type InstrumentItem, type PriceItem } from "@portfolio/core";

const repo = { queryPrices: vi.fn(), putPrices: vi.fn(async (items: PriceItem[]) => items.length) };
vi.mock("../../src/lib/context.ts", () => ({ repo, archiveRaw: vi.fn() }));
const { fallbackInstruments, fillFromIbkr, ibkrFallbackPrices } = await import("../../src/lib/ibkrJobs.ts");

// IBKR's prices of the Bund: a prior-period price on 12-03 and the mark on 12-04 (the shape of a real statement).
const STATEMENT = parseFlexStatement(`<FlexQueryResponse queryName="Positions" type="AF"><FlexStatements count="1">
<FlexStatement accountId="U0000000" fromDate="2026-12-03" toDate="2026-12-04" period="" whenGenerated="2026-12-05;06:05:00">
<OpenPositions>
<OpenPosition currency="EUR" assetCategory="BOND" symbol="DBR 0 11/15/27" description="DBR 0 11/15/27" conid="420668636" isin="DE0001102523" expiry="" reportDate="2026-12-04" position="8000" markPrice="97.41" positionValue="7792.8" levelOfDetail="SUMMARY" accruedInt="0" />
</OpenPositions><PriorPeriodPositions>
<PriorPeriodPosition currency="EUR" assetCategory="BOND" symbol="DBR 0 11/15/27" description="DBR 0 11/15/27" conid="420668636" isin="DE0001102523" expiry="" date="2026-12-03" price="97.38" />
</PriorPeriodPositions></FlexStatement></FlexStatements></FlexQueryResponse>`);

const bund = { isin: "DE0001102523", code: "DE0001102523", type: "BOND_IBKR", venue: "XSTU", currency: "EUR", active: true, sourceIds: { onvista: "STU" } } as unknown as InstrumentItem;
const stored = (date: string, status: "final" | "provisional") => ({ date, status, close: 97.4 }) as PriceItem;

describe("IBKR's marks for bonds priced from onvista", () => {
  it("only active IBKR bonds priced from onvista stand to get them", () => {
    const bill = { ...bund, isin: "US912797WJ22", venue: "IBKR", sourceIds: { ibkr: "929911231" } } as InstrumentItem;
    const calculated = { ...bund, isin: "DE0001102531", venue: "CALC", sourceIds: {} } as InstrumentItem;
    const sold = { ...bund, isin: "FR0014003513", active: false } as InstrumentItem;
    const etf = { ...bund, isin: "IE00B4L5Y983", type: "ETF" } as InstrumentItem;
    expect(fallbackInstruments([bund, bill, calculated, sold, etf])).toEqual([bund]);
  });

  it("fills the days without a final close, under the bond's venue, source ibkr", () => {
    const items = ibkrFallbackPrices(bund, STATEMENT, [stored("2026-12-03", "final"), stored("2026-12-04", "provisional")], "now");
    expect(items.map((i) => [i.SK, i.close, i.source, i.status])).toEqual([["PX#XSTU#2026-12-04", 97.41, "ibkr", "final"]]);
  });

  it("writes nothing when onvista's closes are all there", async () => {
    repo.queryPrices.mockResolvedValueOnce([stored("2026-12-03", "final"), stored("2026-12-04", "final")]);
    expect(await fillFromIbkr([bund], STATEMENT)).toEqual({ written: 0, notes: [] });
    expect(repo.putPrices).not.toHaveBeenCalled();
  });

  it("writes the missing days and says so", async () => {
    repo.queryPrices.mockResolvedValueOnce([]);
    expect(await fillFromIbkr([bund], STATEMENT)).toEqual({
      written: 2,
      notes: ["DE0001102523: no XSTU close for 2 days (2026-12-03 – 2026-12-04), IBKR's marks used"],
    });
    expect(repo.queryPrices).toHaveBeenLastCalledWith("DE0001102523", "XSTU", "2026-12-03", "2026-12-04");
  });
});
