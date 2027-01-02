import { describe, expect, it } from "vitest";
import type { TransactionItem } from "../src/db/items.ts";
import { contributionLimits, limitKindOf, parseLimitsFile, setYearLimits } from "../src/limits/limits.ts";
import { checkManualTransaction } from "../src/transactions/manual.ts";

let n = 0;
const tx = (
  account: string,
  date: string,
  type: TransactionItem["type"],
  amount: number,
  extra: Partial<TransactionItem> = {},
): TransactionItem =>
  ({
    PK: `ACCT#${account}`,
    SK: `TX#${date}#${++n}`,
    GSI1PK: "TX",
    GSI1SK: `${date}#${n}`,
    id: String(n),
    account,
    date,
    type,
    amount,
    currency: "PLN",
    source: "test",
    ...extra,
  }) as TransactionItem;

describe("limitKindOf", () => {
  it("tells IKE from IKZE by the account's name, and nothing for other accounts", () => {
    expect(limitKindOf("IKE Bossa")).toBe("IKE");
    expect(limitKindOf("IKE PKO BP Obligacje")).toBe("IKE");
    expect(limitKindOf("IKZE Bossa")).toBe("IKZE");
    expect(limitKindOf("ikze mBank")).toBe("IKZE");
    expect(limitKindOf("Bossa")).toBeUndefined();
    expect(limitKindOf("Strike Fund")).toBeUndefined();
  });
});

describe("contributionLimits", () => {
  // Shaped as the real history: an opening transfer in (marked), a move between two IKEs (one side marked or not, it
  // cancels out), a returned IKZE overpayment.
  const txs = [
    tx("IKE PKO", "2022-03-10", "DEPOSIT", 120234.71, { limitTransfer: true }),
    tx("IKE PKO", "2022-05-01", "DEPOSIT", 7000),
    tx("IKE PKO", "2022-09-09", "DEPOSIT", 10766),
    tx("IKZE Bossa", "2023-03-01", "DEPOSIT", 17766),
    tx("IKZE Bossa", "2023-07-13", "WITHDRAWAL", -5283),
    tx("IKE PKO", "2025-09-19", "WITHDRAWAL", -256917.95, { limitTransfer: true }),
    tx("IKE Bossa", "2025-09-22", "DEPOSIT", 256917.95, { limitTransfer: true }),
    tx("IKE Bossa", "2025-12-01", "DEPOSIT", 26019),
    tx("IKE Bossa", "2025-12-02", "BUY", -26000, { isin: "IE00B3RBWM25", quantity: 200 }),
    tx("Bossa", "2025-12-03", "DEPOSIT", 100000),
  ];
  const limits = [
    { year: 2022, IKE: 17766, IKZE: 10659.6 },
    { year: 2023, IKZE: 12483 },
    { year: 2025, IKE: 26019, IKZE: 15611.4 },
    { year: 2026, IKE: 28260 },
  ];
  const r = contributionLimits(txs, limits, 2026);
  const year = (y: number) => r.years.find((e) => e.year === y)!;

  it("lists every year with money in or out, a limit, or the current one, newest first", () => {
    expect(r.years.map((y) => y.year)).toEqual([2026, 2025, 2023, 2022]);
    expect(r.accounts).toEqual({ IKE: ["IKE Bossa", "IKE PKO"], IKZE: ["IKZE Bossa"] });
  });
  it("counts deposits − withdrawals of every account of a kind, not transfers and not other accounts", () => {
    expect(year(2022).IKE).toEqual({ limit: 17766, paidIn: 17766, left: 0, transfers: 120234.71 });
    expect(year(2025).IKE).toEqual({ limit: 26019, paidIn: 26019, left: 0, transfers: 0 });
  });
  it("a returned overpayment frees the limit again", () => {
    expect(year(2023).IKZE).toEqual({ limit: 12483, paidIn: 12483, left: 0, transfers: 0 });
    expect(year(2023).IKE).toEqual({ paidIn: 0, transfers: 0 });
  });
  it("what's left, and nothing left without a limit", () => {
    expect(year(2026).IKE).toEqual({ limit: 28260, paidIn: 0, left: 28260, transfers: 0 });
    expect(year(2026).IKZE).toEqual({ paidIn: 0, transfers: 0 });
  });
  it("over the limit: negative left", () => {
    const over = contributionLimits(
      [tx("IKE Bossa", "2026-01-05", "DEPOSIT", 30000)],
      [{ year: 2026, IKE: 28260 }],
      2026,
    );
    expect(over.years[0]!.IKE.left).toBe(-1740);
  });
});

describe("limits setting", () => {
  it("sets, replaces and removes a year's limits", () => {
    let s = setYearLimits([], 2026, { IKE: 28260, IKZE: 16956 });
    s = setYearLimits(s, 2025, { IKE: 26019 });
    expect(s).toEqual([
      { year: 2025, IKE: 26019 },
      { year: 2026, IKE: 28260, IKZE: 16956 },
    ]);
    s = setYearLimits(s, 2026, { IKE: 28260, IKZE: null });
    expect(s[1]).toEqual({ year: 2026, IKE: 28260 });
    expect(setYearLimits(s, 2025, {})).toEqual([{ year: 2026, IKE: 28260 }]);
  });
  it("reads the backup file, one entry per year", () => {
    expect(parseLimitsFile('[{"year":2026,"IKE":28260},{"year":2025,"IKZE":15611.4}]')).toEqual([
      { year: 2025, IKZE: 15611.4 },
      { year: 2026, IKE: 28260 },
    ]);
    expect(() => parseLimitsFile('[{"year":2026,"IKE":1},{"year":2026,"IKZE":2}]')).toThrow();
    expect(() => parseLimitsFile('[{"year":2026,"IKE":-1}]')).toThrow();
  });
});

describe("limitTransfer in the form", () => {
  const base = { date: "2026-01-05", currency: "PLN", amount: 1000 } as const;
  it("only on a deposit or withdrawal of an IKE or IKZE", () => {
    expect(
      checkManualTransaction({ ...base, account: "IKE Bossa", type: "DEPOSIT", limitTransfer: true }, new Set()),
    ).toEqual([]);
    expect(
      checkManualTransaction({ ...base, account: "Bossa", type: "DEPOSIT", limitTransfer: true }, new Set()),
    ).toHaveLength(1);
    expect(
      checkManualTransaction({ ...base, account: "IKE Bossa", type: "INTEREST", limitTransfer: true }, new Set()),
    ).toHaveLength(1);
  });
});
