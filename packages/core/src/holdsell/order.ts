// The verdicts' order and the band that counts as "about the same": apart from holdSell.ts, so the web app can sort
// them again (risk.ts) without the bond maths.

import type { Decision, ReviewRow } from "./holdSell.ts";

/** Below this difference in annual yield, neither side is worth the switch: "about the same". */
export const EVEN_BAND = 0.002;

const DECISION_ORDER: Decision[] = ["SELL", "BUY", "HOLD", "MATURES"];

/** Sells first (the most to gain by it), then buys (the best yield), holds, and those maturing soon. */
export function sortReview<R extends ReviewRow>(rows: R[]): R[] {
  const rank = (r: ReviewRow) =>
    r.decision === "SELL"
      ? r.held.difference
      : r.decision === "BUY"
        ? -(r.boughtSpread ?? 0)
        : r.decision === "HOLD"
          ? r.held.difference
          : r.years;
  return [...rows].sort(
    (x, y) => DECISION_ORDER.indexOf(x.decision) - DECISION_ORDER.indexOf(y.decision) || rank(x) - rank(y),
  );
}
