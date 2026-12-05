import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InstrumentItem } from "@portfolio/core";

const repo = { listInstruments: vi.fn(), latestPrice: vi.fn() };
vi.mock("../../src/lib/context.ts", () => ({ repo, runJob: (_job: string, fn: () => unknown) => fn() }));
const ingest = vi.fn();
vi.mock("../../src/lib/onvistaJobs.ts", () => ({
  onvistaInstruments: (all: InstrumentItem[]) => all,
  ingestOnvistaRecent: (inst: InstrumentItem) => ingest(inst),
}));
const { coveredDespiteFailure, handler } = await import("../../src/handlers/eodBonds.ts");

const bond = (isin: string) => ({ isin, code: isin, venue: "XSTU" }) as InstrumentItem;
const DAY = "2026-12-08"; // a Tuesday

describe("eod-bonds when onvista fails", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    repo.listInstruments.mockResolvedValue([bond("DE0001102523"), bond("FR0014003513")]);
  });

  it("a price up to four days old covers a failure (IBKR's mark of the last US business day, a holiday Monday)", () => {
    expect(coveredDespiteFailure("2026-12-04", DAY)).toBe(true);
    expect(coveredDespiteFailure("2026-12-03", DAY)).toBe(false);
    expect(coveredDespiteFailure(undefined, DAY)).toBe(false);
  });

  it("covered failures leave the run ok, with a note", async () => {
    ingest.mockRejectedValue(new Error("HTTP 429"));
    repo.latestPrice.mockResolvedValue({ date: "2026-12-07" });
    const res = await handler({ date: DAY });
    expect(res).toEqual({
      itemsWritten: 0,
      note: "2 bonds; onvista failed for 2, IBKR's marks cover them: DE0001102523: HTTP 429 (latest price 2026-12-07); FR0014003513: HTTP 429 (latest price 2026-12-07)",
    });
  });

  it("a stale bond fails the run; the other bond's prices are written anyway", async () => {
    ingest.mockImplementation(async (inst: InstrumentItem) => {
      if (inst.isin === "FR0014003513") throw new Error("HTTP 429");
      return 3;
    });
    repo.latestPrice.mockResolvedValue({ date: "2026-12-01" });
    await expect(handler({ date: DAY })).rejects.toThrow("1/2 bonds failed: FR0014003513: HTTP 429 (latest price 2026-12-01)");
  });
});
