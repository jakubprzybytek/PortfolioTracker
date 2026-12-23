import { ASSET_CLASSES, type AssetClass, assetClassOf } from "@portfolio/core/valuation/history";
import { CLASS_LABELS } from "./Allocation.tsx";
import { fmtNum } from "./format.ts";
import type { Holding } from "./types.ts";

// Subtle marks of the asset class's colour (as in the asset mix), always next to words that say the same: a dot by a
// class's name, a thin bar with an account's mix. Rows get a strip from the class name `classStrip` (styles.css).

/** The class of a row whose left edge shows its asset class, in a table with `class-strips`. */
export const classStrip = (cls: AssetClass) => `cls-${cls}`;

export function ClassDot({ cls }: { cls: AssetClass }) {
  return <i className={`mix-dot class-dot mix-${cls}`} aria-hidden />;
}

/** What an account (or any set of positions with `cash`) is made of: a small bar, the shares in its tooltip. */
export function ClassMix({ holdings, cash = 0 }: { holdings: Holding[]; cash?: number }) {
  const values = Object.fromEntries(ASSET_CLASSES.map((c) => [c, 0])) as Record<AssetClass, number>;
  for (const h of holdings) values[assetClassOf(h)] += h.value ?? 0;
  values.CASH += cash;
  const shown = ASSET_CLASSES.filter((c) => values[c] > 0);
  const total = shown.reduce((s, c) => s + values[c], 0);
  if (!total) return null;
  const share = (c: AssetClass) => {
    const p = (values[c] / total) * 100;
    return p < 0.5 ? "<1%" : `${fmtNum(p, 0)}%`;
  };
  const text = shown.map((c) => `${CLASS_LABELS[c]} ${share(c)}`).join(", ");
  return (
    <span className="class-mix" role="img" aria-label={text} title={text} data-testid="class-mix">
      {shown.map((c) => (
        <i key={c} className={`mix-${c}`} style={{ flexGrow: values[c] / total }} />
      ))}
    </span>
  );
}
