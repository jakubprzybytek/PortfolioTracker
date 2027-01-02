// "Needs your attention" (the top of the Dashboard): the few things worth acting on now, most pressing first, from what
// the views already know: data problems, IKE/IKZE limits, sell verdicts, weak issuers, targets and maturities.

import { daysBetween, type IsoDate } from "../dates.ts";
import type { RiskRow } from "../holdsell/risk.ts";
import type { LimitsReport } from "../limits/limits.ts";
import type { QualityIssue } from "../quality/quality.ts";
import { rebalance, type Targets } from "../targets/targets.ts";
import type { AssetClass } from "../valuation/history.ts";
import type { UpcomingPayment } from "./upcoming.ts";

export interface AttentionItem {
  kind: "data" | "limit-over" | "sell" | "weak-issuer" | "target" | "matures" | "limit-left";
  text: string;
  /** The amount it's about, PLN. */
  amount?: number;
  /** What the link says and where it goes: a view's hash, or "targets" (the asset mix on the same page). */
  action: string;
  to: string;
}

export interface AttentionInput {
  today: IsoDate;
  issues?: Pick<QualityIssue, "code">[];
  limits?: LimitsReport;
  verdicts?: RiskRow[];
  targets?: Targets | null;
  byClass?: Record<AssetClass, number>;
  payments?: UpcomingPayment[];
}

const CLASS: Record<AssetClass, string> = { SHARES: "Shares", BONDS: "Bonds", CASH: "Cash", OTHER: "Other assets" };
/** From this month on, unused IKE/IKZE room is worth a reminder: it's gone on 1 January. */
const LIMIT_REMINDER_MONTH = 10;
/** A "sell" is listed only when switching gains at least this much a year: verdicts move with daily prices, and small differences come and go. */
export const SELL_WORTH = 0.005;
/** Money back within this many days needs a plan. */
const MATURES_DAYS = 30;
const codes = (list: string[]) => {
  const u = [...new Set(list)];
  return u.length > 3 ? `${u.slice(0, 3).join(", ")} and ${u.length - 3} more` : u.join(", ");
};
const one = (x: number) => x.toFixed(1).replace(".", ",");
const days = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

export function attention(i: AttentionInput): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (i.issues?.length)
    items.push({
      kind: "data",
      text: `Prices to check: ${codes(i.issues.map((x) => x.code))}`,
      action: "Status",
      to: "#/status",
    });

  const year = Number(i.today.slice(0, 4));
  const row = i.limits?.years.find((y) => y.year === year);
  const kinds = (["IKE", "IKZE"] as const).filter(
    (k) => (i.limits?.accounts[k].length ?? 0) > 0 && row?.[k].left !== undefined,
  );
  for (const k of kinds)
    if (row![k].left! < 0)
      items.push({
        kind: "limit-over",
        text: `${k} ${year} is over its limit`,
        amount: -row![k].left!,
        action: "Limits",
        to: "#/cash-flows",
      });

  const sell = (i.verdicts ?? []).filter(
    (r) => r.decision === "SELL" && r.held.alternative.yield - r.held.yieldIfHeld >= SELL_WORTH,
  );
  // Against an alternative in PLN a foreign bond's yield leaves out the exchange rate: said, not hidden.
  const foreign = (r: RiskRow) => r.cautions.some((c) => c.kind === "currency");
  for (const [rows, note] of [
    [sell.filter((r) => !foreign(r)), ""],
    [sell.filter(foreign), " (exchange rate not counted)"],
  ] as const)
    if (rows.length)
      items.push({
        kind: "sell",
        text: `Selling pays more than keeping: ${codes(rows.map((r) => r.code))}${note}`,
        action: "Compare",
        to: "#/hold-sell",
      });
  const weak = (i.verdicts ?? []).filter((r) => r.cautions.some((c) => c.kind === "weak-issuer"));
  if (weak.length)
    items.push({
      kind: "weak-issuer",
      text: `Weak issuer: ${codes(weak.map((r) => r.code))}`,
      action: "Why",
      to: `#/hold-sell?row=${encodeURIComponent(`${weak[0]!.account}#${weak[0]!.isin}`)}`,
    });

  if (i.targets && i.byClass)
    for (const r of rebalance(i.byClass, i.targets, "SELL_AND_BUY"))
      if (r.status !== "WITHIN")
        items.push({
          kind: "target",
          text: `${CLASS[r.assetClass]} ${one(Math.abs(r.diff))} pp ${r.status === "OVER" ? "over" : "under"} target`,
          amount: Math.abs(r.trade),
          action: "Rebalance",
          to: "targets",
        });

  for (const p of i.payments ?? []) {
    const left = daysBetween(i.today, p.date);
    if (p.kind === "redemption" && left >= 0 && left <= MATURES_DAYS)
      items.push({
        kind: "matures",
        text: `${p.code} is repaid ${days(left)}`,
        amount: p.net,
        action: "Coming up",
        to: "#/cash-flows?by=upcoming",
      });
  }

  if (Number(i.today.slice(5, 7)) >= LIMIT_REMINDER_MONTH) {
    const left = daysBetween(i.today, `${year}-12-31`) + 1;
    for (const k of kinds)
      if (row![k].left! > 0)
        items.push({
          kind: "limit-left",
          text: `${k} ${year}: room left, ${left === 1 ? "last day" : `${left} days to use it`}`,
          amount: row![k].left!,
          action: "Limits",
          to: "#/cash-flows",
        });
  }
  return items;
}
