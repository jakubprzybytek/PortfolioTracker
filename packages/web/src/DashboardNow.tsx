import { useState } from "react";
import type { LimitsReport, PortfolioChange, QualityReportItem, Targets } from "@portfolio/core";
import { attention } from "@portfolio/core/now/attention";
import { valueByClass } from "@portfolio/core/valuation/history";
import { PaymentLine, UpcomingMonths, UpcomingTotals, useUpcoming } from "./cashflows/Upcoming.tsx";
import { fmtNum, fmtPct, fmtPln, signClass, today } from "./format.ts";
import { Skeleton } from "./Placeholders.tsx";
import { toHash } from "./route.ts";
import type { Snapshot } from "./types.ts";
import { useApi } from "./useApi.ts";
import { useVerdicts } from "./verdicts.ts";

const PERIOD: Record<number, string> = { 1: "1 day", 7: "7 days", 30: "30 days" };
const signed = (v: number) => `${v > 0 ? "+" : ""}${fmtPln(v)}`;
/** Payments listed on the Dashboard; the rest is one click away. */
const NEXT = 4;

/** The total, what changed over a day, a week or a month without the deposits, and what moved it. */
function Change({ snapshot, loading }: { snapshot: Snapshot | undefined; loading: boolean }) {
  const { data, error } = useApi<{ changes: PortfolioChange[] }>("/portfolio/changes");
  const [days, setDays] = useState(7);
  const c = data?.changes.find((x) => x.days === days) ?? data?.changes.at(-1);
  const totals = snapshot?.totals;
  return (
    <section className="panel now-change" aria-label="What changed">
      <div data-testid="total-all" className="now-total">
        <h3>Total</h3>
        <div className="value">{loading ? <span className="skeleton-bar" /> : fmtPln(totals ? totals.value + (totals.cash ?? 0) : undefined)}</div>
        {totals && <div className="note muted">positions {fmtPln(totals.value)} + cash</div>}
      </div>
      {!data && !error && <Skeleton height={130} testId="now-change-skeleton" />}
      {error && <p className="error">{error}</p>}
      {c && data && (
        <div data-testid="now-change">
          {/* biome-ignore lint/a11y/useSemanticElements: a segmented control; a <fieldset> would bring its own box and legend */}
          <span className="segmented" role="group" aria-label="Change over">
            {data.changes.map((x) => (
              <button key={x.days} type="button" className={x === c ? "active" : ""} aria-pressed={x === c} onClick={() => setDays(x.days)}>
                {PERIOD[x.days]}
              </button>
            ))}
          </span>
          <p className="now-gain" title={`Since ${c.from}${c.deposits ? `; ${signed(c.deposits)} put in or taken out, not counted` : ""}`}>
            <strong className={signClass(c.gain)} data-testid="now-gain">
              {signed(c.gain)}
            </strong>{" "}
            {c.pct !== null && <span className={signClass(c.gain)}>{fmtPct(c.pct)}</span>} <span className="muted">without deposits</span>
          </p>
          <ul className="now-movers">
            {c.movers.map((m) => (
              <li key={m.isin}>
                <a href={toHash("instrument", { isin: m.isin })} title={m.name}>
                  {m.code}
                </a>
                <span className={signClass(m.gain)}>{signed(m.gain)}</span>
              </li>
            ))}
            {c.movers.length === 0 && <li className="muted">Nothing moved.</li>}
          </ul>
        </div>
      )}
      {data && !c && <p className="muted">The first change shows a day after the first valuation.</p>}
    </section>
  );
}

/** The few things worth acting on (core/now/attention.ts), or that there are none. */
function Attention({ snapshot }: { snapshot: Snapshot | undefined }) {
  const quality = useApi<QualityReportItem | null>("/quality");
  const limits = useApi<LimitsReport>("/limits");
  const targets = useApi<{ targets: Targets | null }>("/targets");
  const verdicts = useVerdicts();
  const upcoming = useUpcoming();
  const parts = [quality, limits, targets, verdicts, upcoming];
  const ready = !!snapshot && parts.every((p) => p.data !== undefined || p.error);
  const failed = parts.some((p) => p.error && p.data === undefined);
  const items = ready
    ? attention({ today: today(), issues: quality.data?.issues, limits: limits.data, verdicts: verdicts.data?.rows, targets: targets.data?.targets, byClass: valueByClass(snapshot), payments: upcoming.data?.payments })
    : [];
  return (
    <section className="panel now-attention" data-testid="attention" aria-label="Needs your attention">
      <h3>Needs your attention</h3>
      {!ready && <Skeleton height={130} testId="attention-skeleton" />}
      {ready && items.length === 0 && !failed && (
        <p className="muted" data-testid="attention-none">
          Nothing right now.
        </p>
      )}
      <ul>
        {items.map((i) => (
          <li key={`${i.kind}${i.text}`} data-testid="attention-item" data-kind={i.kind}>
            <span>
              {i.text}
              {i.amount !== undefined && <span className="muted nowrap"> {fmtNum(i.amount, 0)} zł</span>}
            </span>
            {i.to === "targets" ? (
              <button type="button" className="link" onClick={() => document.getElementById("targets")?.scrollIntoView({ behavior: "smooth" })}>
                {i.action}
              </button>
            ) : (
              <a href={i.to}>{i.action}</a>
            )}
          </li>
        ))}
      </ul>
      {ready && failed && <p className="muted">Some checks couldn't be loaded, so this list may be incomplete.</p>}
    </section>
  );
}

function ComingUp() {
  const { data: d, error, loading } = useUpcoming();
  if (d && d.payments.length === 0) return null;
  const more = d ? d.payments.length - NEXT : 0;
  return (
    <section className="panel now-upcoming" data-testid="now-upcoming" aria-label="Coming up">
      <div className="now-head">
        <h3>Coming up</h3>
        {d && <UpcomingTotals months={d.months} />}
      </div>
      {error && <p className="error">{error}</p>}
      {!d && loading && <Skeleton height={170} testId="upcoming-skeleton" />}
      {d && (
        <div className="now-upcoming-body">
          <UpcomingMonths months={d.months} />
          <div>
            <ul className="up-payments">
              {d.payments.slice(0, NEXT).map((p) => (
                <PaymentLine key={`${p.date}${p.kind}${p.account}${p.isin}`} p={p} />
              ))}
            </ul>
            <a href="#/cash-flows?by=upcoming" data-testid="upcoming-all">
              {more > 0 ? `${more} more in 12 months` : "Month by month"}
            </a>
          </div>
        </div>
      )}
    </section>
  );
}

/** The top of the Dashboard: what changed, what needs you, and what's coming up. */
export function NowSection({ snapshot, loading }: { snapshot: Snapshot | undefined; loading: boolean }) {
  return (
    <div className="now" data-testid="now">
      <Change snapshot={snapshot} loading={loading} />
      <Attention snapshot={snapshot} />
      <ComingUp />
    </div>
  );
}
