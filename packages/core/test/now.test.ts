import { describe, expect, it } from "vitest";
import type { InterestPeriod } from "../src/bonds/couponPeriods.ts";
import type { BondTerms } from "../src/bonds/terms.ts";
import type { HoldingSnapshot, InstrumentItem, TransactionItem } from "../src/db/items.ts";
import { DEFAULT_ASSUMPTIONS, type HoldSellInput } from "../src/holdsell/holdSell.ts";
import type { RiskRow } from "../src/holdsell/risk.ts";
import type { LimitsReport } from "../src/limits/limits.ts";
import type { RetailTerms } from "../src/mf/retailRates.ts";
import { attention } from "../src/now/attention.ts";
import { mainPayments, nextBack, type UpcomingPayment, upcomingPayments } from "../src/now/upcoming.ts";

const TODAY = "2026-12-30";
const holding = (h: Partial<HoldingSnapshot>) =>
  ({
    account: "Broker",
    isin: "PL0000000001",
    code: "DS1028",
    name: "DS",
    type: "BOND_LISTED",
    currency: "PLN",
    quantity: 10,
    value: 10_000,
    cost: 9_000,
    ...h,
  }) as HoldingSnapshot;
const instrument = (i: Partial<InstrumentItem>) =>
  ({ isin: "PL0000000001", code: "DS1028", name: "DS", type: "BOND_LISTED", currency: "PLN", ...i }) as InstrumentItem;
const tx = (t: Partial<TransactionItem>) =>
  ({ account: "Broker", isin: "PL0000000001", currency: "PLN", amount: 0, ...t }) as TransactionItem;
const terms = (periods: BondTerms["periods"], maturity: string): BondTerms => ({
  isin: "PL0000000001",
  code: "DS1028",
  nominal: 1000,
  currency: "PLN",
  couponType: "FIXED",
  couponRate: 0.05,
  maturity,
  periods,
});
const input = (over: Partial<HoldSellInput>): HoldSellInput => ({
  today: TODAY,
  holdings: [],
  instruments: new Map(),
  transactions: [],
  couponPeriods: new Map(),
  referenceIndex: new Map(),
  offers: [],
  assumptions: DEFAULT_ASSUMPTIONS,
  ...over,
});
const yearly = terms([{ start: "2026-10-25", end: "2027-10-25", paymentDate: "2027-10-25" }], "2027-10-25");
const listed = (over: Partial<HoldSellInput> = {}, t = yearly) =>
  input({ holdings: [holding({})], instruments: new Map([["PL0000000001", instrument({ terms: t })]]), ...over });

describe("upcomingPayments", () => {
  it("gives this month and the next eleven, the coupon and the redemption after the tax withheld", () => {
    const u = upcomingPayments(listed(), []);
    expect([u.months.length, u.months[0]!.month, u.months.at(-1)!.month]).toEqual([12, "2026-12", "2027-11"]);
    expect(u.payments.map((p) => [p.kind, p.gross, p.tax, p.net])).toEqual([
      ["coupon", 500, 95, 405],
      ["redemption", 10_000, 190, 9_810],
    ]); // 19% of 500, and of the gain over 9 000
    expect(u.months.find((m) => m.month === "2027-10")).toEqual({ month: "2027-10", income: 405, back: 9_810 });
  });
  it("withholds nothing in IKE/IKZE and where you declare the tax yourself", () => {
    expect(upcomingPayments(listed({ holdings: [holding({ account: "IKE Bossa" })] }), []).payments[0]!.tax).toBe(0);
    expect(upcomingPayments(listed(), [{ account: "Broker", taxMode: "SELF" }]).payments[0]!.tax).toBe(0);
  });
  it("still shows a coupon whose period has ended but which isn't paid yet, until it's booked", () => {
    const due = terms(
      [
        { start: "2025-12-28", end: "2026-12-28", paymentDate: "2026-12-31" },
        { start: "2026-12-28", end: "2027-12-28", paymentDate: "2027-12-28" },
      ],
      "2027-12-28",
    );
    const dates = (t: TransactionItem[]) =>
      upcomingPayments(listed({ transactions: t }, due), []).payments.map((p) => p.date);
    expect(dates([])).toEqual(["2026-12-31"]);
    expect(dates([tx({ type: "COUPON", date: "2026-12-30", amount: 500 })])).toEqual([]);
  });
  it("leaves bonds bought after a corporate coupon's record day out of that coupon", () => {
    const isin = "PLXXX0000011";
    const periods = [
      { isin, start: "2026-10-05", end: "2027-01-05", recordDate: "2026-12-28", paymentDate: "2027-01-05", rate: 0.08 },
      { isin, start: "2027-01-05", end: "2027-04-05", recordDate: "2027-03-28", paymentDate: "2027-04-05" },
    ] as InterestPeriod[];
    const u = upcomingPayments(
      input({
        holdings: [holding({ isin, code: "XXX0427", type: "BOND_CORPORATE", quantity: 10, cost: 1000 })],
        instruments: new Map([
          [
            isin,
            instrument({ isin, code: "XXX0427", name: "Xxx (WIBOR 3M + 3.3%)", type: "BOND_CORPORATE", nominal: 100 }),
          ],
        ]),
        couponPeriods: new Map([[isin, periods]]),
        transactions: [
          tx({ isin, type: "BUY", date: "2026-11-02", quantity: 6 }),
          tx({ isin, type: "BUY", date: "2026-12-29", quantity: 4 }),
        ],
      }),
      [],
    );
    const [first, second] = u.payments.filter((p) => p.kind === "coupon");
    expect(first!.gross).toBeCloseTo(6 * 2.02, 2); // 100 × 8% × 92/365
    expect(first!.projected).toBeUndefined();
    expect(second).toMatchObject({ projected: true });
    expect(second!.gross).toBeCloseTo(10 * 1.92, 2); // the assumed 4,5% + 3,3% over 90 days
  });
  it("pays a capitalising retail bond lot by lot at maturity, taxed on its interest; says why a bond is missing", () => {
    const retail: RetailTerms = {
      series: "TOS1027",
      isin: "PL0000000001",
      kind: "TOS",
      termMonths: 36,
      periodMonths: 12,
      capitalises: true,
      rates: [0.05, 0.05, 0.05],
      publishedInterest: [],
      saleStart: "2024-10-01",
      saleEnd: "2024-10-31",
    };
    const u = upcomingPayments(
      input({
        holdings: [
          holding({ type: "BOND_RETAIL", code: "TOS1027" }),
          holding({ isin: "PL0000000002", code: "OLD0127" }),
        ],
        instruments: new Map([
          ["PL0000000001", instrument({ type: "BOND_RETAIL", retail })],
          ["PL0000000002", instrument({ isin: "PL0000000002" })],
        ]),
        transactions: [
          tx({ type: "BUY", date: "2024-10-05", valueDate: "2024-10-05", quantity: 4 }),
          tx({ type: "BUY", date: "2024-10-20", valueDate: "2024-10-20", quantity: 6 }),
        ],
      }),
      [],
    );
    expect(u.payments.map((p) => p.date)).toEqual(["2027-10-05", "2027-10-20"]);
    expect(u.payments[1]!.gross).toBeCloseTo(6 * 100 * 1.05 ** 3, 0);
    expect(u.payments[1]!.tax).toBeCloseTo((u.payments[1]!.gross - 600) * 0.19, 1);
    expect(u.unknown).toEqual([{ account: "Broker", isin: "PL0000000002", code: "OLD0127", reason: "no terms" }]);
  });
});

describe("mainPayments and nextBack", () => {
  const p = (date: string, kind: UpcomingPayment["kind"], code: string, net: number, account = "a") =>
    ({ date, kind, code, isin: code, account, gross: net, tax: 0, net }) as UpcomingPayment;
  const list = [
    p("2027-02-12", "coupon", "K", 57),
    p("2027-04-26", "coupon", "D", 284),
    p("2027-04-26", "coupon", "D", 87, "b"),
    p("2027-05-12", "coupon", "K", 55),
    p("2027-08-12", "redemption", "K", 4000),
    p("2027-11-15", "redemption", "E", 4372),
    p("2027-11-15", "redemption", "E", 8755, "b"),
  ];
  it("keeps money back over small coupons, a bond's accounts together, by date", () => {
    expect(mainPayments(list, 4).map((x) => [x.date, x.code, x.net, x.account])).toEqual([
      ["2027-02-12", "K", 57, "a"],
      ["2027-04-26", "D", 371, "a, b"],
      ["2027-08-12", "K", 4000, "a"],
      ["2027-11-15", "E", 13127, "a, b"],
    ]);
    expect(mainPayments(list, 1).map((x) => x.code)).toEqual(["K"]);
  });
  it("names the next day money comes back, or nothing", () => {
    expect(nextBack(list)).toEqual({ date: "2027-08-12", codes: ["K"], net: 4000 });
    expect(nextBack(list.slice(0, 4))).toBeUndefined();
  });
});

describe("attention", () => {
  const limits = (left: number): LimitsReport =>
    ({
      years: [
        {
          year: 2026,
          IKE: { limit: 28_260, paidIn: 28_260 - left, left, transfers: 0 },
          IKZE: { paidIn: 0, transfers: 0 },
        },
      ],
      accounts: { IKE: ["IKE Bossa"], IKZE: [] },
    }) as LimitsReport;
  const kinds = (i: Omit<Parameters<typeof attention>[0], "today">, today = TODAY) =>
    attention({ today, ...i }).map((x) => x.kind);
  it("is empty when nothing is wrong", () => {
    expect(
      attention({ today: TODAY, issues: [], limits: limits(0), verdicts: [], targets: null, payments: [] }),
    ).toEqual([]);
  });
  it("reminds of unused IKE room only late in the year, and of an overpayment always", () => {
    expect(attention({ today: TODAY, limits: limits(500) })).toEqual([
      {
        kind: "limit-left",
        text: "IKE 2026: room left, 2 days to use it",
        amount: 500,
        action: "Limits",
        to: "#/cash-flows",
      },
    ]);
    expect(kinds({ limits: limits(500) }, "2026-06-01")).toEqual([]);
    expect(kinds({ limits: limits(-10) }, "2026-06-01")).toEqual(["limit-over"]);
  });
  it("lists classes outside their band, sells, weak issuers and money back within 30 days", () => {
    const targets = {
      targets: { SHARES: 40, BONDS: 60, CASH: 0, OTHER: 0 },
      bands: { SHARES: 5, BONDS: 5, CASH: 2, OTHER: 0 },
    };
    expect(
      attention({ today: TODAY, targets, byClass: { SHARES: 300, BONDS: 700, CASH: 0, OTHER: 0 } }).map((x) => x.text),
    ).toEqual(["Shares 10,0 pp under target", "Bonds 10,0 pp over target"]);
    const v = (code: string, decision: string, weak = false, gain = 0.01) =>
      ({
        code,
        account: "a",
        isin: code,
        decision,
        held: { yieldIfHeld: 0.02, alternative: { yield: 0.02 + gain } },
        cautions: weak ? [{ kind: "weak-issuer", text: "" }] : [],
      }) as unknown as RiskRow;
    expect(
      attention({ today: TODAY, verdicts: [v("A", "SELL"), v("A", "SELL"), v("B", "HOLD", true)] }).map((x) => [
        x.text,
        x.to,
      ]),
    ).toEqual([
      ["Selling pays more than keeping: A", "#/hold-sell"],
      ["Weak issuer: B", "#/hold-sell?row=a%23B"],
    ]);
    expect(attention({ today: TODAY, verdicts: [v("A", "SELL", false, 0.004)] })).toEqual([]); // not worth the effort
    const euro = { ...v("DE", "SELL"), cautions: [{ kind: "currency", text: "" }] } as unknown as RiskRow;
    expect(attention({ today: TODAY, verdicts: [euro] })[0]!.text).toBe(
      "Selling pays more than keeping: DE (exchange rate not counted)",
    );
    const p = (date: string, kind: UpcomingPayment["kind"]) => ({ date, kind, code: "DS", net: 10 }) as UpcomingPayment;
    expect(
      attention({
        today: TODAY,
        payments: [p("2026-12-31", "redemption"), p("2027-01-02", "coupon"), p("2027-02-15", "redemption")],
      }).map((x) => x.text),
    ).toEqual(["DS is repaid tomorrow"]);
  });
});
