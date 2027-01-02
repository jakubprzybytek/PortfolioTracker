import type { CashFlowReport, CashFlowRow, MoneyFlow } from "@portfolio/core";
import { CLASS_LABELS } from "./Allocation.tsx";
import { BalancePanel } from "./cashflows/BalancePanel.tsx";
import { MONEY_COLORS, type MoneyKey } from "./cashflows/balance.ts";
import { type Feed, FeedPanel } from "./cashflows/FeedPanel.tsx";
import { type FlowRow, FlowTable } from "./cashflows/FlowTable.tsx";
import { UpcomingPanel } from "./cashflows/Upcoming.tsx";
import { type Strip, YearStrips } from "./cashflows/YearStrips.tsx";
import { today } from "./format.ts";
import { LimitsPanel } from "./Limits.tsx";
import { ChartPlaceholder } from "./Placeholders.tsx";
import { toHash } from "./route.ts";
import { useApi } from "./useApi.ts";

export interface CashFlowsResponse extends CashFlowReport {
  /** Where the money came from and went, by asset class (over all accounts, or the one asked for). */
  money: MoneyFlow;
  feed: Feed;
}

const TOTAL = "total";
const CASH_LABEL = "Kept in cash";
const negate = (m: number[]) => m.map((v) => (v ? -v : 0));

/** An account's row: deposits less withdrawals, folding out into the two. */
const accountRow = (id: string, name: string, r: CashFlowRow, more?: FlowRow["more"]): FlowRow => ({
  id,
  name,
  color: MONEY_COLORS.deposits,
  net: r.net,
  total: r.totals.net,
  parts: [
    { id: "deposits", label: "Deposits", net: r.deposits, total: r.totals.deposits },
    {
      id: "withdrawals",
      label: "Withdrawals",
      net: negate(r.withdrawals),
      total: r.totals.withdrawals ? -r.totals.withdrawals : 0,
    },
  ],
  more,
});

/** Shares, bonds, other (the classes with any money ever), cash; the total folds out into where the money came from. */
function classRows(m: MoneyFlow): { rows: FlowRow[]; total: FlowRow } {
  const used = m.classes.filter((c) => c.totals.bought || c.totals.sold || m.byYear.some((y) => y[c.assetClass]));
  const rows: FlowRow[] = used.map((c) => ({
    id: c.assetClass,
    name: CLASS_LABELS[c.assetClass],
    color: MONEY_COLORS[c.assetClass],
    dot: true,
    net: c.net,
    total: c.total,
    parts:
      c.instruments.length === 0
        ? []
        : [
            { id: "bought", label: "Bought", title: "Fees included", net: c.bought, total: c.totals.bought },
            {
              id: "sold",
              label: "Sold or redeemed",
              title: "After fees",
              net: negate(c.sold),
              total: c.totals.sold ? -c.totals.sold : 0,
            },
            ...c.instruments.map((i) => ({
              id: `instrument-${i.isin}`,
              label: i.code,
              title: i.name,
              net: i.net,
              total: i.total,
              href: toHash("instrument", { isin: i.isin }),
            })),
          ],
  }));
  const moved = m.byYear.length > 0;
  if (moved)
    rows.push({
      id: "CASH",
      name: CASH_LABEL,
      color: MONEY_COLORS.CASH,
      dot: true,
      net: m.cash.net,
      total: m.cash.total,
      parts: [],
    });
  const came = [
    { id: "from-deposits", label: "Deposits less withdrawals", ...m.deposits },
    { id: "from-income", label: "Coupons, dividends, interest", ...m.income },
    {
      id: "from-costs",
      label: "Fees, tax, exchange difference",
      title: "Fees and taxes charged on their own, and currency exchanges against the NBP rate",
      ...m.costs,
    },
  ];
  const net = m.cash.net.map((_, i) => came.reduce((s, c) => s + c.net[i]!, 0));
  return {
    rows,
    total: { id: TOTAL, name: "Total", color: "", net, total: came.reduce((s, c) => s + c.total, 0), parts: came },
  };
}

/**
 * Cash flows: the chosen year's money, where it came from and where it went (two sides that balance), then every year
 * and the year's months, by account (deposits and withdrawals) or by asset class (bought less sold), the latter for all
 * accounts or one. By account also the IKE/IKZE limits and the link that serves the table to a spreadsheet.
 */
export function CashFlowsView(props: {
  params: Record<string, string>;
  setParams: (p: Record<string, string | undefined>) => void;
}) {
  return props.params["by"] === "upcoming" ? <UpcomingView {...props} /> : <PastFlows {...props} />;
}

/** The three ways to look: the past by account or by asset class, and what's coming up. */
function ViewSwitch({
  by,
  onPick,
}: {
  by: "account" | "class" | "upcoming";
  onPick: (by: "class" | "upcoming" | undefined) => void;
}) {
  const options = [
    ["account", "By account"],
    ["class", "By asset class"],
    ["upcoming", "Coming up"],
  ] as const;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a segmented control; a <fieldset> would bring its own box and legend
    <span className="segmented view-switch" role="group" aria-label="Show" data-testid="cf-by">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          className={by === key ? "active" : ""}
          aria-pressed={by === key}
          onClick={() => by !== key && onPick(key === "account" ? undefined : key)}
        >
          {label}
        </button>
      ))}
    </span>
  );
}

/** Coming up: what the bonds held still pay this month and in the next eleven. */
function UpcomingView({
  params,
  setParams,
}: {
  params: Record<string, string>;
  setParams: (p: Record<string, string | undefined>) => void;
}) {
  return (
    <>
      <header className="view-header with-switch cf-header">
        <h2 className="view-title">Cash flows</h2>
        <ViewSwitch by="upcoming" onPick={(by) => setParams({ year: params["year"], by })} />
      </header>
      <UpcomingPanel month={params["month"]} onMonth={(month) => setParams({ ...params, month })} />
    </>
  );
}

function PastFlows({
  params,
  setParams,
}: {
  params: Record<string, string>;
  setParams: (p: Record<string, string | undefined>) => void;
}) {
  const thisYear = Number(today().slice(0, 4));
  const year = Number(params["year"] ?? thisYear);
  const byClass = params["by"] === "class";
  // By account, `account` is the row folded out; by class it's the filter, and `class` the row folded out.
  const account = byClass ? params["account"] : undefined;
  const open = (byClass ? params["class"] : params["account"]) ?? null;
  const data = useApi<CashFlowsResponse>("/cash-flows", { year: String(year), account });
  // While another year or account loads, the last one stays, dimmed.
  const d = data.data;
  const stale = d !== undefined && (d.year !== year || d.money.account !== (account ?? null));

  const setYear = (y: number) => setParams({ ...params, year: y === thisYear ? undefined : String(y) });
  const setLens = (by: "class" | undefined, row?: string) =>
    setParams({ year: params["year"], by, [by ? "class" : "account"]: row });
  const toggle = (id: string) =>
    setParams({ ...params, [byClass ? "class" : "account"]: open === id ? undefined : id });
  const pick = (key: MoneyKey) => {
    if (key === "deposits" && !account) setLens(undefined, TOTAL);
    else
      setParams({
        year: params["year"],
        by: "class",
        account,
        class: key === "SHARES" || key === "BONDS" || key === "OTHER" ? key : TOTAL,
      });
  };

  // Every year from the first with any money to this one, so the time axis has no holes.
  const known = d ? (byClass ? d.money.byYear : d.byYear).map((y) => y.year) : [];
  const first = Math.min(year, thisYear, ...known);
  const years = Array.from({ length: Math.max(thisYear, year, ...known) - first + 1 }, (_, i) => first + i);
  const pickable = [
    ...new Set([thisYear, year, ...(d?.years ?? []), ...(d?.money.byYear.map((y) => y.year) ?? [])]),
  ].sort((a, b) => b - a);

  const table = d && (byClass ? classRows(d.money) : undefined);
  const rows =
    table?.rows ??
    d?.accounts.map((a) =>
      accountRow(
        a.account,
        a.account,
        a,
        <button
          type="button"
          className="link"
          onClick={() => setParams({ year: params["year"], by: "class", account: a.account })}
          data-testid="cf-account-classes"
        >
          What this account's money went into →
        </button>,
      ),
    );
  const total = table?.total ?? (d && accountRow(TOTAL, "Total", d.total));

  const perYear = <T extends { year: number }>(list: T[], value: (y: T) => number) =>
    years.map((y) => list.filter((x) => x.year === y).map(value)[0] ?? 0);
  const strips: Strip[] = !d
    ? []
    : byClass
      ? classRows(d.money).rows.map((r) => ({
          id: r.id,
          name: r.name,
          color: r.color,
          values: perYear(d.money.byYear, (y) => y[r.id as "SHARES"]),
        }))
      : [
          {
            id: "deposits",
            name: "Net deposits",
            color: MONEY_COLORS.deposits,
            values: perYear(d.byYear, (y) => y.net),
          },
        ];
  const detail = (y: number): [string, number][] => {
    if (byClass) return strips.map((s) => [s.name, s.values[years.indexOf(y)] ?? 0]);
    const r = d?.byYear.find((x) => x.year === y);
    return [
      ["Deposits", r?.deposits ?? 0],
      ["Withdrawals", r?.withdrawals ? -r.withdrawals : 0],
      ["Net", r?.net ?? 0],
    ];
  };
  const hasYears = strips.some((s) => s.values.some((v) => v !== 0));
  const missing = d && [...new Set([...(d.missingRates ?? []), ...(d.money.missingRates ?? [])])];

  return (
    <>
      <header className="view-header with-switch cf-header">
        <h2 className="view-title">Cash flows</h2>
        <ViewSwitch
          by={byClass ? "class" : "account"}
          onPick={(by) => (by === "upcoming" ? setParams({ year: params["year"], by }) : setLens(by))}
        />
        {byClass && (
          <label className="cf-pick cf-pick-account">
            <span className="muted">Account</span>
            <select
              value={account ?? ""}
              onChange={(e) => setParams({ ...params, account: e.target.value || undefined })}
              data-testid="cf-account"
            >
              <option value="">All accounts</option>
              {[...new Set([...(d?.money.accounts ?? []), ...(account ? [account] : [])])].map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="cf-pick">
          <span className="muted">Year</span>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} data-testid="cf-year">
            {pickable.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </header>
      {data.error && <p className="error callout">{data.error}</p>}
      {missing && missing.length > 0 && (
        <p className="error callout">No NBP rate for: {missing.join("; ")}. Those months are incomplete.</p>
      )}

      <div className={stale ? "cf-stale" : ""} aria-busy={stale || data.loading}>
        {d ? (
          <BalancePanel
            money={d.money}
            period={d.year === thisYear ? `${d.year} so far` : String(d.year)}
            onPick={pick}
          />
        ) : (
          <section className="panel cf-balance-loading">
            <ChartPlaceholder loading={data.loading} height={150}>
              No figures.
            </ChartPlaceholder>
          </section>
        )}

        <section className="panel cf-years">
          <h3>{byClass ? "Where money went per year" : "Net deposits per year"}</h3>
          {hasYears ? (
            <YearStrips
              strips={strips}
              years={years}
              selected={year}
              thisYear={thisYear}
              detail={detail}
              onSelect={setYear}
            />
          ) : (
            <ChartPlaceholder loading={data.loading} height={200}>
              {byClass ? "Nothing bought or sold yet." : "No deposits or withdrawals yet."}
            </ChartPlaceholder>
          )}
        </section>

        <FlowTable
          rows={rows}
          total={total}
          heading={byClass ? "Asset class" : "Account"}
          year={d?.year ?? year}
          open={open}
          onToggle={toggle}
          empty={byClass ? "No transactions yet." : `No deposits or withdrawals in ${d?.year ?? year}.`}
          loading={data.loading}
        />
        <p className="muted cf-note">
          {byClass
            ? "Bought (fees included) less sold and redeemed. Coupons, dividends and interest aren't deducted: they count as money that came in. Foreign currency is cash."
            : "Deposits less withdrawals. Transfers between your own accounts count on both sides."}{" "}
          In PLN, another currency at the NBP rate of the day before.
        </p>
      </div>

      {!byClass && (
        <>
          <LimitsPanel />
          <FeedPanel year={String(year)} feed={d?.feed} onChange={data.reload} />
        </>
      )}
    </>
  );
}
