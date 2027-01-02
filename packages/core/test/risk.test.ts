import { describe, expect, it } from "vitest";
import type { ReviewRow } from "../src/holdsell/holdSell.ts";
import { DEFAULT_ASSUMPTIONS } from "../src/holdsell/holdSell.ts";
import { type IssuerRisk, riskRulesOf, withRisk } from "../src/holdsell/risk.ts";

const row = (o: {
  code: string;
  type?: ReviewRow["type"];
  spread?: number;
  weight?: number;
  currency?: string;
  decision?: ReviewRow["decision"];
  account?: string;
}): ReviewRow =>
  ({
    account: o.account ?? "a",
    isin: `X${o.code}`,
    code: o.code,
    name: o.code,
    type: o.type ?? "BOND_CORPORATE",
    maturity: "2028-01-01",
    years: 2,
    held: { difference: 0 },
    bought: { weight: o.weight ?? 0.02, price: { currency: o.currency ?? "PLN" } },
    boughtSpread: o.spread ?? 0.02,
    decision: o.decision ?? "BUY",
  }) as unknown as ReviewRow;
const issuer = (code: string, reds: number, id = code): IssuerRisk => ({
  isin: `X${code}`,
  issuerId: id,
  issuer: id,
  dimensions: Array.from({ length: 6 }, (_, i) => ({ name: `Dimension ${i}`, signal: i < reds ? "red" : "green" })),
});
const judge = (r: ReviewRow, i: IssuerRisk[] | undefined) => {
  const [x] = withRisk([r], i);
  return { decision: x!.decision, heldBack: x!.heldBack, kinds: x!.cautions.map((c) => c.kind) };
};

describe("withRisk", () => {
  it("keeps 'buy more' for a scored issuer that pays the extra", () => {
    expect(judge(row({ code: "AAA0128" }), [issuer("AAA0128", 1)])).toEqual({
      decision: "BUY",
      heldBack: false,
      kinds: [],
    });
  });
  it("holds back a weak issuer (two reds), one without a scorecard, and all when Catalyst didn't answer", () => {
    expect(judge(row({ code: "AAA0128" }), [issuer("AAA0128", 2)])).toEqual({
      decision: "HOLD",
      heldBack: true,
      kinds: ["weak-issuer"],
    });
    expect(judge(row({ code: "AAA0128" }), []).kinds).toEqual(["not-scored"]);
    expect(judge(row({ code: "AAA0128" }), undefined)).toMatchObject({ decision: "HOLD", kinds: ["not-scored"] });
  });
  it("asks corporate bonds for the extra yield, not treasury bonds", () => {
    expect(judge(row({ code: "AAA0128", spread: 0.0086 }), [issuer("AAA0128", 0)])).toMatchObject({
      decision: "HOLD",
      kinds: ["low-extra"],
    });
    expect(judge(row({ code: "DS0432", type: "BOND_LISTED", spread: 0.0086 }), [])).toMatchObject({
      decision: "BUY",
      kinds: [],
    });
  });
  it("counts one issuer's bonds together, each bond once over its accounts", () => {
    const two = [row({ code: "AAA0128", weight: 0.03 }), row({ code: "AAA0129", weight: 0.03 })];
    expect(
      withRisk(two, [issuer("AAA0128", 0, "g"), issuer("AAA0129", 0, "g")]).map((r) => r.cautions[0]?.kind),
    ).toEqual(["issuer-share", "issuer-share"]);
    const same = [row({ code: "AAA0128", weight: 0.03 }), row({ code: "AAA0128", weight: 0.03, account: "b" })];
    expect(withRisk(same, [issuer("AAA0128", 0)]).map((r) => r.decision)).toEqual(["BUY", "BUY"]);
  });
  it("limits one bond's share, whatever its kind, and flags a foreign currency", () => {
    expect(judge(row({ code: "DS0432", type: "BOND_LISTED", weight: 0.29 }), [])).toMatchObject({
      decision: "HOLD",
      kinds: ["bond-share"],
    });
    expect(judge(row({ code: "DE1", type: "BOND_IBKR", currency: "EUR" }), [])).toMatchObject({
      decision: "HOLD",
      kinds: ["currency"],
    });
  });
  it("never turns risk into a sell, and leaves a sell as it is", () => {
    expect(judge(row({ code: "AAA0128", decision: "HOLD", spread: 0 }), [issuer("AAA0128", 5)])).toEqual({
      decision: "HOLD",
      heldBack: false,
      kinds: ["weak-issuer"],
    });
    expect(judge(row({ code: "DE1", type: "BOND_IBKR", currency: "EUR", decision: "SELL" }), []).decision).toBe("SELL");
  });
  it("takes the saved rules, else the defaults", () => {
    expect(riskRulesOf(DEFAULT_ASSUMPTIONS)).toEqual({ corporateExtra: 0.01, maxIssuer: 0.05, maxBond: 0.25 });
    expect(riskRulesOf({ ...DEFAULT_ASSUMPTIONS, corporateExtra: 0 }).corporateExtra).toBe(0);
  });
});
