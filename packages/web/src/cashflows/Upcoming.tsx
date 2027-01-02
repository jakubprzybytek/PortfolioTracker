import type { Upcoming, UpcomingMonth, UpcomingPayment } from "@portfolio/core";
import { toHash } from "../app/route.ts";
import { useApi } from "../app/useApi.ts";
import { fmtCompact, fmtPln } from "../ui/format.ts";
import { ChartPlaceholder } from "../ui/Placeholders.tsx";

export const useUpcoming = () => useApi<Upcoming>("/upcoming");

const monthName = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const monthLong = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const at = (month: string) => new Date(`${month}-15T00:00:00Z`);
const KIND: Record<UpcomingPayment["kind"], string> = { coupon: "Coupon", interest: "Interest", redemption: "Repaid" };
const sum = (ms: UpcomingMonth[], k: "income" | "back") => ms.reduce((s, m) => s + m[k], 0);

/** Income and money back over the period, each with its colour: the legend and the totals in one. */
export function UpcomingTotals({ months }: { months: UpcomingMonth[] }) {
  return (
    <p className="up-totals" data-testid="up-totals">
      <span>
        <i className="mix-dot up-income" aria-hidden /> Coupons and interest{" "}
        <strong>{fmtPln(sum(months, "income"))}</strong>
      </span>
      <span>
        <i className="mix-dot up-back" aria-hidden /> Money back <strong>{fmtPln(sum(months, "back"))}</strong>
      </span>
    </p>
  );
}

/**
 * Twelve months as columns: what comes in as coupons and interest, and the money back. Redemptions can be a hundred
 * times a coupon, so each kind has its own row and scale; the amounts are written over the columns.
 */
export function UpcomingMonths({
  months,
  selected,
  onSelect,
}: {
  months: UpcomingMonth[];
  selected?: string | undefined;
  onSelect?: (month: string | undefined) => void;
}) {
  const rows = [
    ["income", "Coupons and interest"],
    ["back", "Money back"],
  ] as const;
  const columns = (
    <>
      {rows.map(([k, label]) => {
        const max = Math.max(...months.map((m) => m[k]));
        if (!(max > 0)) return null;
        return (
          <div
            className="up-row"
            key={k}
            role="img"
            aria-label={`${label}: ${months
              .filter((m) => m[k] > 0)
              .map((m) => `${monthLong.format(at(m.month))} ${fmtPln(m[k])}`)
              .join(", ")}`}
          >
            {months.map((m) => (
              <span
                key={m.month}
                className={m.month === selected ? "active" : ""}
                title={m[k] > 0 ? `${monthLong.format(at(m.month))}: ${fmtPln(m[k])}` : undefined}
              >
                {m[k] > 0 && <small>{fmtCompact(m[k])}</small>}
                {m[k] > 0 && <i className={`up-${k}`} style={{ height: Math.max(3, (m[k] / max) * 44) }} />}
              </span>
            ))}
          </div>
        );
      })}
    </>
  );
  return (
    <div className="up-months" data-testid="up-months">
      {columns}
      <div className="up-axis">
        {months.map((m, i) => {
          const name = monthName.format(at(m.month));
          const label =
            i === 0 || m.month.endsWith("-01") ? (
              <>
                {name}
                <small>{m.month.slice(0, 4)}</small>
              </>
            ) : (
              name
            );
          return onSelect ? (
            <button
              key={m.month}
              type="button"
              aria-pressed={m.month === selected}
              disabled={!m.income && !m.back}
              onClick={() => onSelect(m.month === selected ? undefined : m.month)}
              data-month={m.month}
            >
              {label}
            </button>
          ) : (
            <span key={m.month}>{label}</span>
          );
        })}
      </div>
    </div>
  );
}

/** One payment on a line: day, what and from which bond, where, how much reaches the account. */
export function PaymentLine({ p }: { p: UpcomingPayment }) {
  const tip = [
    `${p.name}, ${p.account}`,
    `Before tax ${fmtPln(p.gross)}`,
    p.tax ? `Tax withheld ${fmtPln(p.tax)}` : "No tax withheld",
    p.projected ? "Rests on the rates assumed in Buy, hold or sell" : "",
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <li title={tip} data-testid="up-payment" data-code={p.code} data-kind={p.kind}>
      <span className="up-day">
        {p.date.slice(8)} {monthName.format(at(p.date.slice(0, 7)))}
      </span>
      <span className="up-what">
        <i className={`mix-dot ${p.kind === "redemption" ? "up-back" : "up-income"}`} aria-hidden />{" "}
        <a href={toHash("instrument", { isin: p.isin })}>{p.code}</a>{" "}
        <span className="muted">
          {KIND[p.kind].toLowerCase()} · {p.account}
        </span>
      </span>
      <strong>
        {p.projected && (
          <span className="muted" title="Estimated">
            ≈{" "}
          </span>
        )}
        {fmtPln(p.net)}
      </strong>
    </li>
  );
}

/** Cash flows, "Coming up": the twelve months, and every payment under its month (or the chosen month's). */
export function UpcomingPanel({
  month,
  onMonth,
}: {
  month?: string | undefined;
  onMonth: (month: string | undefined) => void;
}) {
  const { data: d, error, loading } = useUpcoming();
  if (error) return <p className="error callout">{error}</p>;
  if (!d || d.payments.length === 0)
    return (
      <section className="panel">
        <ChartPlaceholder loading={loading} height={220}>
          No payments from bonds in the next twelve months.
        </ChartPlaceholder>
      </section>
    );
  const shown = d.months.filter((m) => (month ? m.month === month : m.income || m.back));
  return (
    <div data-testid="upcoming">
      <section className="panel">
        <UpcomingTotals months={d.months} />
        <UpcomingMonths months={d.months} selected={month} onSelect={onMonth} />
      </section>
      <section className="panel up-list">
        {month && (
          <button type="button" className="link" onClick={() => onMonth(undefined)}>
            Show every month
          </button>
        )}
        {shown.map((m) => (
          <div key={m.month}>
            <h3>
              {monthLong.format(at(m.month))} <span>{fmtPln(m.income + m.back)}</span>
            </h3>
            <ul className="up-payments">
              {d.payments
                .filter((p) => p.date.startsWith(m.month))
                .map((p) => (
                  <PaymentLine key={`${p.date}${p.kind}${p.account}${p.isin}`} p={p} />
                ))}
            </ul>
          </div>
        ))}
      </section>
      <p className="muted cf-note">
        What reaches the account: after the tax a Polish broker or the Ministry withholds. ≈ rests on a rate not set yet
        (the assumptions are in <a href="#/hold-sell">Buy, hold or sell</a>). Bonds only: funds announce their
        dividends. In PLN, another currency at the latest rate.
      </p>
      {d.unknown.length > 0 && (
        <p className="muted cf-note" data-testid="up-unknown">
          Not included: {d.unknown.map((u) => `${u.code} (${u.account}): ${u.reason}`).join("; ")}.
        </p>
      )}
    </div>
  );
}
