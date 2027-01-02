import type { MoneyFlow } from "@portfolio/core";
import { fmtInt, fmtNum, fmtPln } from "../ui/format.ts";
import { type BalanceItem, balanceOf, MONEY_COLORS, type MoneyKey } from "./balance.ts";

const percent = (share: number) => (share < 0.005 ? "<1%" : `${fmtNum(share * 100, 0)}%`);

/** One side: its total, a bar split by what it's made of, and the same as a list; a line opens its figures below. */
function Side({
  title,
  total,
  items,
  testId,
  onPick,
}: {
  title: string;
  total: number;
  items: BalanceItem[];
  testId: string;
  onPick: (key: MoneyKey) => void;
}) {
  return (
    <div className="cf-side" data-testid={testId}>
      <div className="cf-side-head">
        <h3>{title}</h3>
        <strong title={fmtPln(total)}>{fmtInt(Math.round(total))} zł</strong>
      </div>
      <div className="cf-bar" aria-hidden>
        {items.map((i) => (
          <i
            key={i.key}
            style={{ flexGrow: i.share, background: MONEY_COLORS[i.key] }}
            title={`${i.label}: ${fmtPln(i.value)} (${percent(i.share)})`}
          />
        ))}
      </div>
      <ul>
        {items.map((i) => (
          <li key={i.key}>
            <button
              type="button"
              onClick={() => onPick(i.key)}
              title={i.hint}
              data-testid="cf-balance-item"
              data-key={i.key}
            >
              <i className="mix-dot" style={{ background: MONEY_COLORS[i.key] }} aria-hidden />
              <span className="cf-side-name">{i.label}</span>
              <span title={fmtPln(i.value)}>{fmtInt(Math.round(i.value))}</span>
              <span className="muted">{percent(i.share)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The year at a glance: where the money came from and where it went, two bars of the same length. */
export function BalancePanel({
  money,
  period,
  onPick,
}: {
  money: MoneyFlow;
  period: string;
  onPick: (key: MoneyKey) => void;
}) {
  const { came, went, total } = balanceOf(money);
  return (
    <section
      className="panel cf-balance"
      data-testid="cf-balance"
      aria-label={`Where the money came from and went, ${period}`}
    >
      {total === 0 ? (
        <p className="muted">No money moved in {period}.</p>
      ) : (
        <>
          <Side title={`Came from, ${period}`} total={total} items={came} testId="cf-came" onPick={onPick} />
          <Side title={`Went to, ${period}`} total={total} items={went} testId="cf-went" onPick={onPick} />
        </>
      )}
    </section>
  );
}
