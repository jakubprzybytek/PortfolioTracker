import type { InstrumentItem } from "@portfolio/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const repo = { listInstruments: vi.fn(), latestPrice: vi.fn() };
const queueValuation = vi.fn();
vi.mock("../../src/lib/context.ts", () => ({
  repo,
  queueValuation,
  runJob: (_job: string, fn: () => unknown) => fn(),
}));
const ingest = vi.fn();
const rebuild = vi.fn();
vi.mock("../../src/lib/foreignMixJobs.ts", () => ({
  foreignMixInstruments: (all: InstrumentItem[]) => all,
  frankfurtInstruments: (all: InstrumentItem[]) => all.filter((i) => i.sourceIds["boerse-frankfurt"]),
  ingestFrankfurt: (inst: InstrumentItem) => ingest(inst),
  rebuildForeignMix: (inst: InstrumentItem, from: string, to: string) => rebuild(inst, from, to),
}));
const { coveredDespiteFailure, handler } = await import("../../src/handlers/eodBonds.ts");

const bond = (isin: string) =>
  ({ isin, code: isin, venue: "FOREIGN-MIX", sourceIds: { "boerse-frankfurt": "XFRA" } }) as unknown as InstrumentItem;
const bill = {
  isin: "US912797WJ22",
  code: "US912797WJ22",
  venue: "FOREIGN-MIX",
  sourceIds: { ibkr: "929911231" },
} as unknown as InstrumentItem;
const DAY = "2026-12-08"; // a Tuesday

describe("eod-bonds", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    repo.listInstruments.mockResolvedValue([bond("DE0001102523"), bond("FR0014003513"), bill]);
    rebuild.mockResolvedValue({ written: 0, removed: 0, disagreements: [] });
  });

  it("a price up to four days old covers a failure (IBKR's mark of the last US business day, a holiday Monday)", () => {
    expect(coveredDespiteFailure("2026-12-04", DAY)).toBe(true);
    expect(coveredDespiteFailure("2026-12-03", DAY)).toBe(false);
    expect(coveredDespiteFailure(undefined, DAY)).toBe(false);
  });

  it("counts Frankfurt's prices as written and rebuilds every bond's composite series over two weeks", async () => {
    ingest.mockResolvedValue({ date: DAY, rows: 1 });
    rebuild.mockResolvedValue({ written: 1, removed: 0, firstChanged: DAY, disagreements: [] });
    const res = await handler({ date: DAY });
    expect(res).toEqual({
      itemsWritten: 2,
      note: "3 bonds, 2 from Börse Frankfurt; 3 days of the composite series changed",
    });
    expect(rebuild.mock.calls.map((c) => [c[0].isin, c[1], c[2]])).toEqual([
      ["DE0001102523", "2026-11-24", DAY],
      ["FR0014003513", "2026-11-24", DAY],
      ["US912797WJ22", "2026-11-24", DAY],
    ]);
    expect(queueValuation).not.toHaveBeenCalled(); // today is valued at 22:30
  });

  it("revalues from an earlier day that changed, and reports venues that disagree", async () => {
    ingest.mockResolvedValue({ date: DAY, rows: 1 });
    rebuild.mockResolvedValueOnce({
      written: 2,
      removed: 0,
      firstChanged: "2026-12-04",
      disagreements: ["2026-12-04: XFRA 97.4 vs IBKR 97.5"],
    });
    const res = await handler({ date: DAY });
    expect(queueValuation).toHaveBeenCalledWith({ reason: "foreign bond prices", from: "2026-12-04" });
    expect(res.note).toContain("venues disagree: DE0001102523 2026-12-04: XFRA 97.4 vs IBKR 97.5");
  });

  it("covered failures leave the run ok, with a note", async () => {
    ingest.mockRejectedValue(new Error("HTTP 429"));
    repo.latestPrice.mockResolvedValue({ date: "2026-12-07" });
    const res = await handler({ date: DAY });
    expect(res.itemsWritten).toBe(0);
    expect(res.note).toContain(
      "Börse Frankfurt failed for 2, the latest prices are recent: DE0001102523: HTTP 429 (latest price 2026-12-07); FR0014003513: HTTP 429 (latest price 2026-12-07)",
    );
  });

  it("a stale bond fails the run; the other bond's prices are written anyway", async () => {
    ingest.mockImplementation(async (inst: InstrumentItem) => {
      if (inst.isin === "FR0014003513") throw new Error("HTTP 429");
      return { date: DAY, rows: 1 };
    });
    repo.latestPrice.mockResolvedValue({ date: "2026-12-01" });
    await expect(handler({ date: DAY })).rejects.toThrow(
      "1/2 bonds failed: FR0014003513: HTTP 429 (latest price 2026-12-01)",
    );
    expect(rebuild).toHaveBeenCalledTimes(3);
  });

  it("is idle with no bond listed in Frankfurt, so the watchdog expects no prices", async () => {
    repo.listInstruments.mockResolvedValue([bill]);
    const res = await handler({ date: DAY });
    expect(res).toMatchObject({ itemsWritten: 0, idle: true });
  });
});
