import { describe, expect, it } from "vitest";
import {
  type AllocationNode,
  allocationTree,
  defaultIssuer,
  findNode,
  gainWithIncome,
  issuerOf,
} from "../src/allocation/tree.ts";
import { HEADING, squarify, treemap } from "../src/allocation/treemap.ts";
import type { SnapshotItem } from "../src/db/items.ts";

const h = (isin: string, code: string, name: string, type: string, value: number | null, extra: object = {}) => ({
  isin,
  code,
  name,
  type,
  value,
  account: "A",
  currency: "PLN",
  cost: value ?? 0,
  couponsReceived: 0,
  ...extra,
});
const HY = h("IE00BJK55C48", "AYE2", "iShares EUR High Yield Corp Bond ESG UCITS ETF", "ETF", 300, { currency: "EUR" });
const snap = (holdings: object[], accounts: object = {}, cash = 0) =>
  ({ holdings, accounts, totals: { value: 0, cost: 0, gain: 0, couponsReceived: 0, cash } }) as unknown as SnapshotItem;
const keys = (n: AllocationNode): string[] => n.children.flatMap((c) => [c.key, ...keys(c)]);

describe("issuer", () => {
  it("by type; a bond fund by its name; set by hand wins", () => {
    expect(defaultIssuer({ type: "BOND_IBKR", name: "US-T Govt Bill" })).toBe("GOVERNMENT");
    expect(defaultIssuer({ type: "BOND_CORPORATE", name: "Kruk S.A." })).toBe("CORPORATE");
    expect(defaultIssuer(HY)).toBe("CORPORATE");
    expect(defaultIssuer({ type: "ETF", name: "iShares Core EUR Govt Bond UCITS ETF" })).toBe("GOVERNMENT");
    expect(defaultIssuer({ type: "ETF", name: "Global Aggregate Bond UCITS ETF" })).toBeUndefined();
    expect(defaultIssuer({ type: "ETF", name: "Government and Corporate Bond ETF" })).toBeUndefined();
    expect(issuerOf({ type: "ETF", name: "Global Aggregate Bond UCITS ETF", issuer: "GOVERNMENT" })).toBe("GOVERNMENT");
  });
});

describe("allocationTree", () => {
  it("class › origin › issuer › asset; an ETF goes by what it holds; one asset over all accounts", () => {
    const t = allocationTree(
      snap([
        h("PL0000119236", "EDO0636", "EDO", "BOND_RETAIL", 500),
        h("PL0000117024", "IZ0836", "IZ", "BOND_LISTED", 100, { couponsReceived: 5 }),
        h("PL0000117024", "IZ0836", "IZ", "BOND_LISTED", 50, { account: "B", cost: 45 }),
        h("PLKRK0000713", "KRU0827", "Kruk", "BOND_CORPORATE", 80),
        h("US912797WJ22", "US912797WJ22", "US-T Govt Bill", "BOND_IBKR", 90, { currency: "USD" }),
        HY,
        h("IE00B3RBWM25", "VGWL", "FTSE All-World", "ETF", 400, { currency: "EUR" }),
        h("ZZHOUSE00000", "HOUSE", "House", "FUND_MANUAL", 10),
        h("PL0000000000", "GONE", "No value", "BOND_LISTED", null),
      ]),
    );
    expect(keys(t)).toEqual([
      "BONDS",
      "BONDS/Poland",
      "BONDS/Poland/Government",
      "BONDS/Poland/Government/Retail",
      "BONDS/Poland/Government/Retail/PL0000119236",
      "BONDS/Poland/Government/Listed",
      "BONDS/Poland/Government/Listed/PL0000117024",
      "BONDS/Poland/Corporate",
      "BONDS/Poland/Corporate/PLKRK0000713",
      "BONDS/Foreign",
      "BONDS/Foreign/Corporate",
      "BONDS/Foreign/Corporate/IE00BJK55C48",
      "BONDS/Foreign/Government",
      "BONDS/Foreign/Government/US912797WJ22",
      "SHARES",
      "SHARES/Foreign",
      "SHARES/Foreign/IE00B3RBWM25",
      "OTHER",
      "OTHER/Poland",
      "OTHER/Poland/ZZHOUSE00000",
    ]);
    const iz = findNode(t, "BONDS/Poland/Government/Listed/PL0000117024")!;
    expect(iz).toMatchObject({
      name: "IZ0836",
      value: 150,
      cost: 145,
      income: 5,
      positions: ["A|PL0000117024", "B|PL0000117024"],
    });
    expect(gainWithIncome(iz)).toBeCloseTo((155 / 145 - 1) * 100, 9);
    expect(findNode(t, "BONDS/Foreign/Government/US912797WJ22")!.name).toBe("US-T Govt Bill"); // no code of its own
    expect(findNode(t, "BONDS/Foreign/Corporate/IE00BJK55C48")!.asset).toMatchObject({ etf: true });
    expect(findNode(t, "BONDS/Nowhere")).toBeUndefined();
  });

  it("labels set by hand: a Eurobond's country, a bond fund's issuer; a fund whose name doesn't say has a group of its own", () => {
    const holdings = [
      h("XS1234567890", "XSPL", "Poland 2030", "BOND_IBKR", 10, { currency: "EUR" }),
      h("IE00AGG00000", "AGG", "Aggregate Bond ETF", "ETF", 20, { currency: "EUR" }),
    ];
    expect(keys(allocationTree(snap(holdings)))).toEqual(
      expect.arrayContaining(["BONDS/Foreign/Government/XS1234567890", "BONDS/Foreign/Issuer not set/IE00AGG00000"]),
    );
    const labelled = keys(
      allocationTree(snap(holdings), { XS1234567890: { country: "PL" }, IE00AGG00000: { issuer: "GOVERNMENT" } }),
    );
    expect(labelled).toEqual(
      expect.arrayContaining(["BONDS/Poland/Government/XS1234567890", "BONDS/Foreign/Government/IE00AGG00000"]),
    );
  });

  it("cash per currency over all accounts, with foreign cash positions; no gain; the total matches", () => {
    const t = allocationTree(
      snap(
        [h("EUR", "EUR", "EUR cash", "CURRENCY", 40, { currency: "EUR" }), HY],
        {
          A: { cash: 100 },
          B: {
            cash: 30,
            currencies: {
              PLN: { amount: 10, value: 10 },
              EUR: { amount: 5, value: 20 },
              USD: { amount: 1, value: null },
            },
          },
        },
        130,
      ),
    );
    expect(findNode(t, "CASH/Poland/PLN")!.value).toBe(110);
    expect(findNode(t, "CASH/Foreign/EUR")!.value).toBe(60);
    expect(gainWithIncome(findNode(t, "CASH")!)).toBeNull();
    expect(t.value).toBe(470);
    expect(gainWithIncome(t)).toBe(0); // the cash isn't a gain
  });
});

describe("treemap", () => {
  it("squarify fills the rectangle, areas in proportion", () => {
    const boxes = squarify(
      [6, 6, 4, 3, 2, 2, 1].map((value) => ({ value })),
      { x: 0, y: 0, w: 600, h: 400 },
    );
    for (const [i, b] of boxes) expect(b.w * b.h).toBeCloseTo((i.value / 24) * 240000, 4);
    expect(Math.max(...boxes.map(([, b]) => b.x + b.w))).toBeCloseTo(600, 6);
    expect(Math.max(...boxes.map(([, b]) => b.y + b.h))).toBeCloseTo(400, 6);
    expect(squarify([], { x: 0, y: 0, w: 10, h: 10 })).toEqual([]);
  });

  it("levels with one child share a box; a lone asset is a tile under its group's name; everything stays inside", () => {
    const t = allocationTree(
      snap([
        h("IE00B3RBWM25", "VGWL", "World", "ETF", 400, { currency: "EUR" }),
        h("IE00B3YCGJ38", "SPXS", "S&P 500", "ETF", 200, { currency: "EUR" }),
        h("ZZHOUSE00000", "HOUSE", "House", "FUND_MANUAL", 100),
      ]),
    );
    const boxes = treemap(t, 800, 500);
    expect(boxes.map((b) => [b.names.join(" · "), b.group])).toEqual([
      ["Shares · Foreign", true],
      ["VGWL", false],
      ["SPXS", false],
      ["Other", false],
    ]);
    expect(boxes[3]!.node.name).toBe("HOUSE");
    expect(boxes.map((b) => b.depth)).toEqual([0, 1, 1, 0]);
    // A tile keeps clear of its group's heading and edge
    const [g, t1] = boxes;
    expect(t1!.y).toBeGreaterThan(g!.y + HEADING);
    expect(t1!.x).toBeGreaterThan(g!.x + 2);
    for (const b of boxes) expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= 800 && b.y + b.h <= 500).toBe(true);
    expect(treemap(t, 0, 0)).toEqual([]);
  });
});
