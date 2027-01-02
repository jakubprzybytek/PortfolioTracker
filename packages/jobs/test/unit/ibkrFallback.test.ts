// IBKR's marks for the foreign bonds of the composite venue (FOREIGN-MIX): always stored under the venue IBKR, where
// the composite series picks them up for the days the exchanges have no close for.

import { type InstrumentItem, type PriceItem, parseFlexStatement } from "@portfolio/core";
import { describe, expect, it, vi } from "vitest";

const repo = { queryPrices: vi.fn(), putPrices: vi.fn(async (items: PriceItem[]) => items.length) };
vi.mock("../../src/lib/context.ts", () => ({ repo, archiveRaw: vi.fn() }));
const { ibkrInstruments, storeIbkrPrices, unknownPositions } = await import("../../src/lib/ibkrJobs.ts");

// IBKR's prices of the Bund: a prior-period price on 12-03 and the mark on 12-04 (the shape of a real statement), and a
// position the app doesn't know.
const STATEMENT = parseFlexStatement(`<FlexQueryResponse queryName="Positions" type="AF"><FlexStatements count="1">
<FlexStatement accountId="U0000000" fromDate="2026-12-03" toDate="2026-12-04" period="" whenGenerated="2026-12-05;06:05:00">
<OpenPositions>
<OpenPosition currency="EUR" assetCategory="BOND" symbol="DBR 0 11/15/27" description="DBR 0 11/15/27" conid="420668636" isin="DE0001102523" expiry="" reportDate="2026-12-04" position="8000" markPrice="97.41" positionValue="7792.8" levelOfDetail="SUMMARY" accruedInt="0" />
<OpenPosition currency="EUR" assetCategory="BOND" symbol="BTPS 0 08/01/26" description="BTPS 0 08/01/26" conid="1" isin="IT0005454241" expiry="" reportDate="2026-12-04" position="1000" markPrice="99.9" positionValue="999" levelOfDetail="SUMMARY" accruedInt="0" />
</OpenPositions><PriorPeriodPositions>
<PriorPeriodPosition currency="EUR" assetCategory="BOND" symbol="DBR 0 11/15/27" description="DBR 0 11/15/27" conid="420668636" isin="DE0001102523" expiry="" date="2026-12-03" price="97.38" />
</PriorPeriodPositions></FlexStatement></FlexStatements></FlexQueryResponse>`);

const bund = {
  isin: "DE0001102523",
  code: "DE0001102523",
  type: "BOND_IBKR",
  venue: "FOREIGN-MIX",
  currency: "EUR",
  active: true,
  sourceIds: { "boerse-frankfurt": "XFRA" },
} as unknown as InstrumentItem;

describe("IBKR's marks", () => {
  it("are stored for instruments priced from IBKR alone and for the composite venue's bonds", () => {
    const bill = { ...bund, isin: "US912797WJ22", venue: "IBKR", sourceIds: { ibkr: "929911231" } } as InstrumentItem;
    const calculated = { ...bund, isin: "DE0001102531", venue: "CALC", sourceIds: {} } as InstrumentItem;
    const sold = { ...bund, isin: "FR0014003513", active: false } as InstrumentItem;
    expect(ibkrInstruments([bund, bill, calculated, sold])).toEqual([bund, bill]);
  });

  it("go under the venue IBKR, never the composite one", async () => {
    const written = await storeIbkrPrices([bund], STATEMENT);
    expect(written.get(bund.isin)).toBe(2);
    const items = repo.putPrices.mock.calls[0]![0];
    expect(items.map((i) => [i.SK, i.venue, i.close, i.source])).toEqual([
      ["PX#IBKR#2026-12-03", "IBKR", 97.38, "ibkr"],
      ["PX#IBKR#2026-12-04", "IBKR", 97.41, "ibkr"],
    ]);
  });

  it("list positions at IBKR the app doesn't know", () => {
    expect(unknownPositions([bund], STATEMENT)).toEqual([
      "IT0005454241 (BTPS 0 08/01/26) held at IBKR, not an instrument in the app",
    ]);
  });
});
