import { ASSET_CLASSES, type AssetClass, assetClassOf } from "@portfolio/core/valuation/history";
import type { Holding } from "../app/types.ts";
import { CLASS_LABELS } from "./Allocation.tsx";
import { fmtNum } from "./format.ts";

// Subtle marks of the asset class's colour (as in the asset mix), always next to words that say the same: a dot by a
// class's name, a thin bar with an account's mix. Rows get a strip from the class name `classStrip` (base.css).

/** The class of a row whose left edge shows its asset class, in a table with `class-strips`. */
export const classStrip = (cls: AssetClass) => `cls-${cls}`;

export function ClassDot({ cls }: { cls: AssetClass }) {
  return <i className={`mix-dot class-dot mix-${cls}`} aria-hidden />;
}

interface Mix {
  holdings: Holding[];
  cash?: number;
}

function classValues({ holdings, cash = 0 }: Mix) {
  const values = Object.fromEntries(ASSET_CLASSES.map((c) => [c, 0])) as Record<AssetClass, number>;
  for (const h of holdings) values[assetClassOf(h)] += h.value ?? 0;
  values.CASH += cash;
  const shown = ASSET_CLASSES.filter((c) => values[c] > 0);
  return { values, shown, total: shown.reduce((s, c) => s + values[c], 0) };
}

/** The value of the largest of these accounts: its bar is the full one. */
export const largestMix = (accounts: Mix[]) => Math.max(0, ...accounts.map((a) => classValues(a).total));

/** What an account is made of: a small bar as long as its value against the `largest` account's, the shares in its tooltip. */
export function ClassMix({ largest, ...mix }: Mix & { largest: number }) {
  const { values, shown, total } = classValues(mix);
  if (!total) return null;
  const share = (c: AssetClass) => {
    const p = (values[c] / total) * 100;
    return p < 0.5 ? "<1%" : `${fmtNum(p, 0)}%`;
  };
  const text = shown.map((c) => `${CLASS_LABELS[c]} ${share(c)}`).join(", ");
  return (
    <span className="class-mix" role="img" aria-label={text} title={text} data-testid="class-mix">
      <span style={{ width: `${largest ? Math.min(100, (total / largest) * 100) : 100}%` }}>
        {shown.map((c) => (
          <i key={c} className={`mix-${c}`} style={{ flexGrow: values[c] / total }} />
        ))}
      </span>
    </span>
  );
}
