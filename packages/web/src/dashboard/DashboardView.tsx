import { yearToShow } from "@portfolio/core/valuation/returns";
import { type ReactNode, useState } from "react";
import type { AccountSummary, HistoryPoint, Snapshot, Status } from "../app/types.ts";
import { useApi } from "../app/useApi.ts";
import { LimitsSummary } from "../cashflows/Limits.tsx";
import type { YearsResponse } from "../performance/Returns.tsx";
import { CurrencyAllocation } from "../ui/Allocation.tsx";
import { fmtNum, fmtPct, fmtPln, fmtTime, type RangeKey, rangeFrom, today } from "../ui/format.ts";
import { InfoTip } from "../ui/InfoTip.tsx";
import { Skeleton } from "../ui/Placeholders.tsx";
import { RangePicker } from "../ui/RangePicker.tsx";
import { RefreshPrices } from "../ui/RefreshPrices.tsx";
import { type AccountsResponse, AccountsTable } from "./AccountsTable.tsx";
import { AllocationMap } from "./AllocationMap.tsx";
import { NowSection } from "./DashboardNow.tsx";
import { PortfolioChart } from "./PortfolioChart.tsx";
import { RegionsPanel } from "./Regions.tsx";
import { AssetMixPanel } from "./Targets.tsx";

/** Whole złoty: the top of the Dashboard is for the big picture (the exact amount in the tooltip). */
const zl = (v: number | undefined) => (v === undefined ? "–" : `${fmtNum(v, 0)} zł`);
const pct1 = (v: number) => `${fmtNum(v * 100, 1)}%`;
/** A return card's figures: after inflation, the one before in the note; without CPI the one before, saying so. */
const returnOf = (real: number | null | undefined, nominal: number | null | undefined) =>
  real != null && nominal != null
    ? { value: `${real > 0 ? "+" : ""}${pct1(real)}`, note: `after inflation; ${pct1(nominal)} before` }
    : {
        value: nominal != null ? `${nominal > 0 ? "+" : ""}${pct1(nominal)}` : "–",
        note: nominal != null ? "before inflation" : undefined,
      };

function Card({
  label,
  info,
  value,
  title,
  testId,
  note,
  loading,
  href,
}: {
  label: string;
  info?: ReactNode;
  value: string;
  title?: string | undefined;
  testId: string;
  note?: string | undefined;
  loading: boolean;
  href?: string;
}) {
  const body = (
    <>
      <div className="label">
        {label}
        {info}
      </div>
      <div className="value" title={title}>
        {loading ? <span className="skeleton-bar" /> : value}
      </div>
      {note && <div className="note muted">{note}</div>}
    </>
  );
  return href ? (
    <a className="card link-card" href={href} data-testid={testId}>
      {body}
    </a>
  ) : (
    <div className="card" data-testid={testId}>
      {body}
    </div>
  );
}

/**
 * The profit with its XIRR (both about your own money), and where it comes from (fully tracked accounts): open positions, sales and redemptions, income, fees outside
 * trades, and the rest (exchange-rate effects on cash, positions without a price), adding up to the profit.
 */
function ProfitRow({ summary, loading }: { summary?: AccountSummary; loading: boolean }) {
  const parts: { key: string; label: string; value?: number; title: string }[] = [
    {
      key: "unrealised",
      label: "Unrealised gain",
      value: summary?.unrealised,
      title: "Open positions: value now − what they cost (FIFO)",
    },
    {
      key: "realised",
      label: "Realised gain",
      value: summary?.realised,
      title: "Sales and redemptions: proceeds − what the units sold cost (FIFO); in PLN at NBP D-1, as for tax",
    },
    { key: "income", label: "Income", value: summary?.income, title: "Dividends, coupons and interest received" },
    {
      key: "fees",
      label: "Fees and taxes",
      value: summary === undefined ? undefined : summary.fees ? -summary.fees : 0,
      title: "Account fees, taxes, exchange fees (trade commissions are in the cost and the proceeds)",
    },
    {
      key: "other",
      label: "Currency and other",
      value: summary?.other,
      title: "The rest of the profit: exchange-rate effects on cash, a broker's spread, positions without a price",
    },
  ];
  return (
    <section className="breakdown panel" data-testid="profit-breakdown" aria-label="Profit breakdown">
      <div className="profit-total" data-testid="total-profit">
        <span className="label">Profit</span>
        <div className="value" title={fmtPln(summary?.profit)}>
          {loading ? <span className="skeleton-bar" /> : zl(summary?.profit)}
        </div>
        {summary?.xirr != null && (
          <div className="note muted">
            your money earned <span data-testid="total-xirr">{fmtPct(summary.xirr * 100)}</span> a year (XIRR){" "}
            <InfoTip label="XIRR" testId="info-xirr" more="xirr">
              <strong>XIRR</strong>: the annual return of your money, deposits and withdrawals on their days included
              (money-weighted), since {summary.firstDate}. The returns above leave deposits out (time-weighted), to
              compare with inflation and the benchmarks.
            </InfoTip>
          </div>
        )}
      </div>
      <div className="profit-parts">
        {parts.map((p) => (
          <div key={p.key} className="breakdown-part" title={p.title} data-testid={`profit-${p.key}`}>
            <span className="label">{p.label}</span>
            <span className="value" title={fmtPln(p.value)}>
              {loading ? <span className="skeleton-bar" /> : zl(p.value)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function DashboardView() {
  const [range, setRange] = useState<RangeKey>("1Y");

  const holdings = useApi<Snapshot>("/holdings");
  const history = useApi<HistoryPoint[]>("/portfolio/history", { from: rangeFrom(range), to: today() });
  const status = useApi<Status>("/status");
  const summaries = useApi<AccountsResponse>("/accounts");
  const years = useApi<YearsResponse>("/portfolio/years");
  const sum = summaries.data?.total;
  // Both time-weighted: the whole history (a year; as it is while under a year old) and the latest year worth showing.
  const since = years.data?.total;
  const perYear = since?.twrPerYear != null;
  const year = yearToShow(years.data?.years ?? []);
  const yearsLoading = !years.data && years.loading;
  const sumLoading = !summaries.data && summaries.loading;

  const snap = holdings.data;
  const totals = snap?.totals;
  const cash = totals?.cash;
  const cardsLoading = !snap && holdings.loading;
  const failedJobs = Object.entries(status.data?.jobs ?? {}).filter(([, j]) => j?.status === "failed");

  return (
    <>
      <header className="view-header">
        <h2 className="view-title">Dashboard</h2>
        <span className="view-meta">
          <span className="muted" data-testid="snapshot-date">
            {snap ? (
              <>
                <span className="wide-only">Valuation </span>as of <span className="nowrap">{snap.date}</span>
                {snap.computedAt && (
                  <>
                    {" "}
                    <span className="nowrap">{fmtTime(snap.computedAt)}</span>
                  </>
                )}
              </>
            ) : holdings.loading ? (
              "Loading…"
            ) : (
              (holdings.error ?? "")
            )}
          </span>
          <RefreshPrices />
        </span>
      </header>

      {holdings.error && !holdings.loading && (
        <p className="error callout" data-testid="holdings-error">
          {holdings.error}
        </p>
      )}
      {failedJobs.length > 0 && (
        <p className="error callout" data-testid="job-errors">
          <span>
            <strong>{failedJobs.length === 1 ? "A job failed" : `${failedJobs.length} jobs failed`}:</strong>{" "}
            {failedJobs
              .map(([name, j]) => `${name} (${j?.finishedAt?.slice(0, 16).replace("T", " ")}): ${j?.note ?? ""}`)
              .join("; ")}{" "}
            · <a href="#/status">Status</a>
          </span>
        </p>
      )}

      <NowSection snapshot={snap} />

      <section className="cards calm-cards" data-testid="totals">
        <Card
          loading={cardsLoading}
          label="Total"
          value={zl(totals && cash !== undefined ? totals.value + cash : totals?.value)}
          title={totals ? `${fmtPln(totals.value + (cash ?? 0))}: positions ${fmtPln(totals.value)} + cash` : undefined}
          testId="total-all"
          note={sum ? `${zl(sum.netDeposits)} paid in` : undefined}
        />
        <Card
          loading={yearsLoading}
          label={since ? `Return${perYear ? " a year" : ""}, since ${since.from.slice(0, 4)}` : "Return"}
          info={
            <InfoTip label="return" testId="info-return" more="xirr">
              <strong>Return</strong>: how well the investments did, whatever you paid in and when (time-weighted).
              Compare it with inflation, benchmarks and other years. <strong>XIRR</strong>, next to the profit, is what
              your own money earned, with the timing of your deposits (money-weighted).
            </InfoTip>
          }
          {...returnOf(perYear ? since?.realPerYear : since?.real, perYear ? since?.twrPerYear : since?.twr)}
          testId="total-return"
        />
        <Card
          loading={yearsLoading}
          label={
            year
              ? `Return in ${year.year}${year.partial && year.to.slice(0, 4) === today().slice(0, 4) ? " so far" : ""}`
              : "Return this year"
          }
          {...returnOf(year?.real, year?.twr)}
          title={
            year?.inflation != null
              ? `Inflation ${fmtPct(year.inflation * 100)}, the last month published: ${year.cpiThrough}`
              : undefined
          }
          testId="year-return"
          href="#/performance"
        />
      </section>
      <ProfitRow summary={sum} loading={sumLoading} />

      <div id="targets" />
      {snap ? (
        <AssetMixPanel snapshot={snap} />
      ) : (
        holdings.loading && (
          <div className="asset-mix">
            <Skeleton height={14} testId="asset-mix-skeleton" />
          </div>
        )
      )}

      <h2>
        Portfolio value <span className="muted chart-legend">positions + cash; dashed: net deposits</span>
      </h2>
      <section className="panel">
        <RangePicker value={range} onChange={setRange} busy={history.loading} testId="portfolio-range" />
        {history.error ? (
          <p className="error">{history.error}</p>
        ) : (
          <PortfolioChart history={history.data ?? []} loading={history.loading} />
        )}
      </section>

      <h2>Accounts</h2>
      <AccountsTable data={summaries} snapshot={snap} />
      <LimitsSummary />

      <h2>
        Regions <span className="muted chart-legend">shares by where the companies are; bond ETFs left out</span>
      </h2>
      {snap ? (
        <RegionsPanel snapshot={snap} />
      ) : (
        holdings.loading && (
          <div className="asset-mix">
            <Skeleton height={14} testId="region-mix-skeleton" />
          </div>
        )
      )}

      <h2>
        Allocation{" "}
        <span className="muted chart-legend">
          every asset over all accounts, and cash; click a group's name to zoom in
        </span>
      </h2>
      {snap ? (
        <>
          <AllocationMap snapshot={snap} />
          <CurrencyAllocation snapshot={snap} />
        </>
      ) : (
        holdings.loading && <Skeleton height={620} testId="allocation-skeleton" />
      )}
    </>
  );
}
