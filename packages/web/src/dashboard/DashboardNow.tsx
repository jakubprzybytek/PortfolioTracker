import type { LimitsReport, QualityReportItem, Targets } from "@portfolio/core";
import { attention } from "@portfolio/core/now/attention";
import { mainPayments, nextBack } from "@portfolio/core/now/upcoming";
import { valueByClass } from "@portfolio/core/valuation/history";
import type { Snapshot } from "../app/types.ts";
import { useApi } from "../app/useApi.ts";
import { PaymentLine, UpcomingMonths, UpcomingTotals, useUpcoming } from "../cashflows/Upcoming.tsx";
import { useVerdicts } from "../holdsell/verdicts.ts";
import { fmtNum, today } from "../ui/format.ts";
import { Skeleton } from "../ui/Placeholders.tsx";

/** Payments listed on the Dashboard; the rest is one click away. */
const NEXT = 4;
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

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
    ? attention({
        today: today(),
        issues: quality.data?.issues,
        limits: limits.data,
        verdicts: verdicts.data?.rows,
        targets: targets.data?.targets,
        byClass: valueByClass(snapshot),
        payments: upcoming.data?.payments,
      })
    : [];
  const next = nextBack(upcoming.data?.payments ?? []);
  return (
    <section className="panel now-attention" data-testid="attention" aria-label="Needs your attention">
      {!ready && <Skeleton height={64} testId="attention-skeleton" />}
      {ready && items.length === 0 && (
        <div className="now-calm" data-testid="attention-none">
          {!failed && (
            <span className="now-ok" aria-hidden>
              ✓
            </span>
          )}
          <div>
            <h3>{failed ? "Nothing found so far" : "Nothing needs you now"}</h3>
            {next && (
              <p className="muted" data-testid="attention-next">
                Next: {dayMonth.format(new Date(`${next.date}T00:00:00Z`))}, when {next.codes.join(" and ")}{" "}
                {next.codes.length > 1 ? "repay" : "repays"} {fmtNum(next.net, 0)} zł to reinvest.
              </p>
            )}
          </div>
        </div>
      )}
      {items.length > 0 && <h3>{items.length === 1 ? "1 thing needs you" : `${items.length} things need you`}</h3>}
      <ul>
        {items.map((i) => (
          <li key={`${i.kind}${i.text}`} data-testid="attention-item" data-kind={i.kind}>
            <span>
              {i.text}
              {i.amount !== undefined && <span className="muted nowrap"> {fmtNum(i.amount, 0)} zł</span>}
            </span>
            {i.to === "targets" ? (
              <button
                type="button"
                className="link"
                onClick={() => document.getElementById("targets")?.scrollIntoView({ behavior: "smooth" })}
              >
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
  return (
    <section className="panel now-upcoming" data-testid="now-upcoming" aria-label="Coming up">
      <div className="now-head">
        <h3>Coming up in 12 months</h3>
        {d && <UpcomingTotals months={d.months} />}
      </div>
      {error && <p className="error">{error}</p>}
      {!d && loading && <Skeleton height={170} testId="upcoming-skeleton" />}
      {d && (
        <div className="now-upcoming-body">
          <UpcomingMonths months={d.months} />
          <div>
            <ul className="up-payments">
              {mainPayments(d.payments, NEXT).map((p) => (
                <PaymentLine key={`${p.date}${p.kind}${p.account}${p.isin}`} p={p} />
              ))}
            </ul>
            <a href="#/cash-flows?by=upcoming" data-testid="upcoming-all">
              All payments, month by month
            </a>
          </div>
        </div>
      )}
    </section>
  );
}

/** The top of the Dashboard: what needs you, then what's coming up. No change since yesterday or last week: that's noise to a passive investor. */
export function NowSection({ snapshot }: { snapshot: Snapshot | undefined }) {
  return (
    <div className="now" data-testid="now">
      <Attention snapshot={snapshot} />
      <ComingUp />
    </div>
  );
}
