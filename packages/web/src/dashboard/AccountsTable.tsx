import { Fragment, useState } from "react";
import type { AccountSummary, Snapshot } from "../app/types.ts";
import { ClassMix, largestMix } from "../ui/ClassMarks.tsx";
import { fmtMoney, fmtPct, fmtPln, signClass } from "../ui/format.ts";
import { SkeletonRows } from "../ui/Placeholders.tsx";

const mixOf = (snapshot: Snapshot, account: string) => ({
  holdings: snapshot.holdings.filter((h) => h.account === account),
  cash: snapshot.accounts?.[account]?.cash ?? 0,
});
const pct = (v: number | null) => (v === null ? "–" : fmtPct(v * 100));

function Row({
  a,
  total = false,
  snapshot,
  largest = 0,
}: {
  a: AccountSummary;
  total?: boolean;
  snapshot?: Snapshot | undefined;
  largest?: number;
}) {
  return (
    <tr
      className={total ? "total" : a.closed ? "closed" : ""}
      data-testid={total ? "accounts-total" : "account-row"}
      data-account={a.account}
      title={a.closed ? `Closed: emptied on ${a.lastDate}. Its profit stays in the total.` : ""}
    >
      <td className="left">
        {total ? (
          "Total"
        ) : (
          <>
            {a.closed ? <span className="sub">└ {a.account}</span> : a.account}
            {a.closed && <span className="flag">closed {a.lastDate}</span>}
            {!a.closed && snapshot && <ClassMix {...mixOf(snapshot, a.account)} largest={largest} />}
          </>
        )}
      </td>
      <td>{fmtPln(a.cash)}</td>
      <td>{fmtPln(a.netDeposits)}</td>
      <td
        title={`positions ${fmtPln(a.positions)} + cash ${fmtPln(a.cash)}; profit ${fmtPln(a.profit)} (total − net deposits)`}
      >
        {fmtPln(a.total)}
      </td>
      <td className={signClass(a.unrealised)}>{fmtPln(a.unrealised)}</td>
      <td className={signClass(a.realised)}>{fmtPln(a.realised)}</td>
      <td className={signClass(a.xirr)} title={`Money-weighted annual return since ${a.firstDate}`}>
        {pct(a.xirr)}
      </td>
      <td>{fmtPln(a.income)}</td>
      <td>{fmtPln(a.costs)}</td>
    </tr>
  );
}

/** The account in its own currency (IBKR: EUR), under its PLN row. */
function BaseRow({ a }: { a: AccountSummary }) {
  const b = a.base!;
  return (
    <tr
      className={`base-row${a.closed ? " closed" : ""}`}
      data-testid="account-base-row"
      data-account={a.account}
      title={`${a.account} in ${b.currency}: deposits in ${b.currency} as made, others at the NBP rate of the day before; the total at today's rate`}
    >
      <td className="left">
        <span className="sub">└ in {b.currency}</span>
      </td>
      <td></td>
      <td>{fmtMoney(b.netDeposits, b.currency)}</td>
      <td title={`profit ${fmtMoney(b.profit, b.currency)}`}>{fmtMoney(b.total, b.currency)}</td>
      <td colSpan={2}></td>
      <td className={signClass(b.xirr)}>{pct(b.xirr)}</td>
      <td colSpan={2}></td>
    </tr>
  );
}

/**
 * Per account: money put in, its value now, profit and the annual return (XIRR); total of the fully tracked accounts.
 * Closed accounts (emptied) come last, folded into one row ("▸ n closed accounts"); they stay in the total.
 */
/** `GET /accounts`. */
export interface AccountsResponse {
  date: string;
  accounts: AccountSummary[];
  total: AccountSummary;
}

/** The request's state, as the Dashboard loads it. */
export interface AccountsData {
  data?: AccountsResponse;
  error?: string;
  loading: boolean;
}

/** `snapshot`: for each open account's mix of asset classes, a small bar under its name (none until it's loaded). */
export function AccountsTable({ data, snapshot }: { data: AccountsData; snapshot?: Snapshot | undefined }) {
  const [showClosed, setShowClosed] = useState(false);
  if (data.error) return <p className="error callout">{data.error}</p>;
  const open = data.data?.accounts.filter((a) => !a.closed) ?? [];
  const closed = data.data?.accounts.filter((a) => a.closed) ?? [];
  const largest = snapshot ? largestMix(open.map((a) => mixOf(snapshot, a.account))) : 0;
  return (
    <div className="table-wrap">
      <table data-testid="accounts-table" className="static accounts">
        <thead>
          <tr>
            <th className="left">Account</th>
            <th>Cash</th>
            <th title="Deposits − withdrawals (transfers between your accounts count on both sides)">Net deposits</th>
            <th title="Positions + cash; the split and the profit (total − net deposits) in each cell's tooltip">
              Total
            </th>
            <th title="Open positions: value now − what they cost (FIFO)">Unrealised</th>
            <th title="Sales and redemptions: proceeds − what the units sold cost (FIFO), PLN at NBP D-1">Realised</th>
            <th title="Money-weighted annual return (XIRR) of deposits, withdrawals and today's total">XIRR</th>
            <th title="Coupons, interest and dividends received">Income</th>
            <th title="Commissions, fees and taxes paid">Costs</th>
          </tr>
        </thead>
        <tbody>
          {!data.data && <SkeletonRows rows={6} cols={9} />}
          {open.map((a) => (
            <Fragment key={a.account}>
              <Row a={a} snapshot={snapshot} largest={largest} />
              {a.base && <BaseRow a={a} />}
            </Fragment>
          ))}
          {closed.length > 0 && (
            <tr className="closed" data-testid="closed-accounts">
              <td className="left" colSpan={9}>
                <button
                  type="button"
                  className="link expand"
                  aria-expanded={showClosed}
                  onClick={() => setShowClosed((s) => !s)}
                  data-testid="toggle-closed"
                >
                  {showClosed ? "▾" : "▸"} {closed.length} closed account{closed.length > 1 ? "s" : ""}
                </button>
              </td>
            </tr>
          )}
          {showClosed && closed.map((a) => <Row key={a.account} a={a} />)}
          {data.data && <Row a={data.data.total} total />}
        </tbody>
      </table>
    </div>
  );
}
