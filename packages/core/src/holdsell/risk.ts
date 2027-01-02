// Buy, hold or sell with the risk counted (docs/ui.md, "Buy, hold or sell", Risk): the yields alone say "buy more" for
// any corporate bond that beats a treasury one by a fraction. Here "buy more" also has to pass the issuer's scorecard
// (the Catalyst module's), an extra yield asked of corporate bonds, the currency, and a limit on one issuer's and one
// bond's share. A bond that doesn't pass is a "hold", with the reason. Risk never turns a hold into a sell: it's shown.
//
// Pure and without imports of the database, so the web app applies it: PT's API gives the verdicts, Catalyst's the
// issuers (neither function reads the other's table).

import type { Decision, HoldSellAssumptions, ReviewRow } from "./holdSell.ts";
import { EVEN_BAND, sortReview } from "./order.ts";

/** A held bond's issuer, from the Catalyst module (GET /catalyst/signals). */
export interface IssuerRisk {
  isin: string;
  /** The company, or the group behind a financing vehicle; null: not linked to one. */
  issuerId: string | null;
  issuer: string | null;
  /** The scorecard's colours; null: the company isn't scored. */
  dimensions: { name: string; signal: "green" | "yellow" | "red" | "na" }[] | null;
}

export interface RiskRules {
  /** What a corporate bond must yield over the alternative, a year after tax, to be worth buying more of. */
  corporateExtra: number;
  /** The most of the portfolio in one corporate issuer, all its bonds together. */
  maxIssuer: number;
  /** The most of the portfolio in one bond of any kind. */
  maxBond: number;
}
export const DEFAULT_RISK_RULES: RiskRules = { corporateExtra: 0.01, maxIssuer: 0.05, maxBond: 0.25 };
export const riskRulesOf = (a: HoldSellAssumptions): RiskRules => ({
  corporateExtra: a.corporateExtra ?? DEFAULT_RISK_RULES.corporateExtra,
  maxIssuer: a.maxIssuer ?? DEFAULT_RISK_RULES.maxIssuer,
  maxBond: a.maxBond ?? DEFAULT_RISK_RULES.maxBond,
});

/**
 * This many red dimensions make an issuer weak. From the defaults study (docs/catalyst-default-calibration.md): 7 of
 * the 8 defaulters had two or more in their last report, and so do 10 of 40 companies still paying.
 */
export const WEAK_REDS = 2;

export interface Caution {
  kind: "weak-issuer" | "not-scored" | "low-extra" | "currency" | "issuer-share" | "bond-share";
  text: string;
}

export interface RiskRow extends ReviewRow {
  /** What the yields don't show. */
  cautions: Caution[];
  /** The yields alone said "buy more"; the risk rules made it a hold. */
  heldBack: boolean;
}

const pct = (x: number, d = 1) => `${(x * 100).toFixed(d).replace(".", ",")}%`;
const pp = (x: number) => `${(x * 100).toFixed(2).replace(".", ",")} pp`;

/** The verdicts with the risk counted. `issuers`: undefined when Catalyst couldn't be asked (no corporate "buy more" then). */
export function withRisk(
  rows: ReviewRow[],
  issuers: IssuerRisk[] | undefined,
  rules: RiskRules = DEFAULT_RISK_RULES,
): RiskRow[] {
  const byIsin = new Map((issuers ?? []).map((i) => [i.isin, i]));
  // Catalyst codes start with the issuer's three letters: the issuer of a bond not linked to a company.
  const issuerKey = (r: ReviewRow) => byIsin.get(r.isin)?.issuerId ?? `code:${r.code.slice(0, 3)}`;
  const issuerShare = new Map<string, number>();
  const counted = new Set<string>();
  for (const r of rows) {
    if (r.type !== "BOND_CORPORATE" || counted.has(r.isin)) continue;
    counted.add(r.isin); // `weight` is the bond's over all accounts
    issuerShare.set(issuerKey(r), (issuerShare.get(issuerKey(r)) ?? 0) + (r.bought?.weight ?? 0));
  }

  const judged = rows.map((r): RiskRow => {
    const cautions: Caution[] = [];
    /** The cautions that rule out buying more. */
    let blocked = false;
    const add = (kind: Caution["kind"], text: string) => {
      cautions.push({ kind, text });
      blocked = true;
    };
    if (r.type === "BOND_CORPORATE") {
      const i = byIsin.get(r.isin);
      const name = i?.issuer ?? r.code.slice(0, 3);
      const reds = i?.dimensions?.filter((d) => d.signal === "red").map((d) => d.name.toLowerCase()) ?? [];
      if (!i?.dimensions)
        add(
          "not-scored",
          issuers
            ? `${name} has no scorecard in Catalyst: its risk isn't known`
            : "the issuer's scorecard couldn't be loaded",
        );
      else if (reds.length >= WEAK_REDS) add("weak-issuer", `${name} is a weak issuer: red in ${reds.join(", ")}`);
      const share = issuerShare.get(issuerKey(r)) ?? 0;
      if (share > rules.maxIssuer)
        add(
          "issuer-share",
          `${name} is ${pct(share)} of the portfolio, over the ${pct(rules.maxIssuer)} set for one issuer`,
        );
      if (r.boughtSpread !== null && r.boughtSpread > EVEN_BAND && r.boughtSpread < rules.corporateExtra)
        add(
          "low-extra",
          `pays ${pp(r.boughtSpread)} over the alternative; a corporate bond should pay ${pp(rules.corporateExtra)} for its risk`,
        );
    }
    if (r.type === "BOND_IBKR" && r.bought && r.bought.price.currency !== "PLN")
      add(
        "currency",
        `in ${r.bought.price.currency}, against an alternative in PLN: a move of the exchange rate can outweigh the difference in yield`,
      );
    if (r.type !== "BOND_RETAIL" && (r.bought?.weight ?? 0) > rules.maxBond)
      add(
        "bond-share",
        `${r.code} is ${pct(r.bought!.weight!)} of the portfolio, over the ${pct(rules.maxBond)} set for one bond`,
      );
    const heldBack = r.decision === "BUY" && blocked;
    const decision: Decision = heldBack ? "HOLD" : r.decision;
    return { ...r, decision, cautions, heldBack };
  });
  return sortReview(judged);
}
