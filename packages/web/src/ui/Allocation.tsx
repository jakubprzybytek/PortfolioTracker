import type { AssetClass } from "@portfolio/core/valuation/history";
import type { Snapshot } from "../app/types.ts";
import { fmtNum, fmtPln } from "./format.ts";

interface Slice {
  key: string;
  label: string;
  value: number;
}

function Bars({ title, slices, testId }: { title: string; slices: Slice[]; testId: string }) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  return (
    <section className="allocation" data-testid={testId}>
      <h3>{title}</h3>
      {slices.map((s) => {
        const share = total ? s.value / total : 0;
        return (
          <div
            className="alloc-row"
            key={s.key}
            data-testid={`${testId}-${s.key}`}
            title={`${s.label}: ${fmtPln(s.value)}`}
          >
            <span className="alloc-label">{s.label}</span>
            <span className="alloc-bar" aria-hidden>
              <span style={{ width: `${(share * 100).toFixed(2)}%` }} />
            </span>
            <span className="alloc-pct">{fmtNum(share * 100, 1)}%</span>
            <span className="alloc-value muted">{fmtPln(s.value)}</span>
          </div>
        );
      })}
    </section>
  );
}

const sorted = (m: Map<string, Slice>) => [...m.values()].filter((s) => s.value > 0).sort((a, b) => b.value - a.value);

/**
 * Where the money is by currency (latest snapshot): positions of every account plus the cash of fully tracked accounts
 * (as in the totals), foreign cash in its own currency. By class, origin and issuer: AllocationMap.
 */
export function CurrencyAllocation({ snapshot }: { snapshot: Snapshot }) {
  const byCurrency = new Map<string, Slice>();
  const add = (key: string, value: number) => {
    const s = byCurrency.get(key) ?? { key, label: key, value: 0 };
    s.value += value;
    byCurrency.set(key, s);
  };
  for (const h of snapshot.holdings) if (h.value) add(h.currency, h.value);
  for (const a of Object.values(snapshot.accounts ?? {})) {
    if (!a.currencies) add("PLN", a.cash);
    else for (const [ccy, c] of Object.entries(a.currencies)) add(ccy, c.value ?? 0);
  }
  return (
    <div className="allocations">
      <Bars title="By currency" slices={sorted(byCurrency)} testId="alloc-currency" />
    </div>
  );
}

export const CLASS_LABELS: Record<AssetClass, string> = {
  SHARES: "Shares",
  BONDS: "Bonds",
  CASH: "Cash",
  OTHER: "Other",
};
/** The classes' colours, as in the asset mix (`.mix-*` in the CSS). */
export const CLASS_COLORS: Record<AssetClass, string> = {
  SHARES: "var(--mix-shares)",
  BONDS: "var(--mix-bonds)",
  CASH: "var(--mix-cash)",
  OTHER: "var(--mix-other)",
};
