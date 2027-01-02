// The IKE and IKZE yearly contribution limits (core/limits, ui.md "Cash flows"): the panel in Cash flows that lists
// and sets them per year, the Dashboard's block for the current year, and the form's "left in <year>" hint.

import type { KindYear, LimitKind, LimitsReport, LimitYear } from "@portfolio/core";
import { useState } from "react";
import { apiSend } from "../app/api.ts";
import { useApi } from "../app/useApi.ts";
import { fmtPln, parseNum, today } from "../ui/format.ts";
import { useNarrow } from "../ui/useNarrow.ts";

const KINDS: LimitKind[] = ["IKE", "IKZE"];

export const useLimits = () => useApi<LimitsReport>("/limits");

/** Złoty and grosze: "28 260,00 zł". */
const zl = (v: number) => fmtPln(v);
const grosze = new Intl.NumberFormat("pl-PL", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: "always",
} as unknown as Intl.NumberFormatOptions);
/** "28 260,00" (no currency, before "of … zł"). */
const amt = (v: number) => grosze.format(v);

/** Paid in against the limit as a thin bar: full = the limit used up, red past it. */
function LimitBar({ k }: { k: KindYear }) {
  if (k.limit === undefined) return null;
  const share = Math.min(1, Math.max(0, k.paidIn / k.limit));
  return (
    <span className={`limit-bar${(k.left ?? 0) < 0 ? " over" : ""}`} aria-hidden>
      <span style={{ width: `${share * 100}%` }} />
    </span>
  );
}

const tip = (kind: LimitKind, year: number, k: KindYear) =>
  [
    `${kind} ${year}: paid in ${fmtPln(k.paidIn)}`,
    k.limit !== undefined ? `limit ${fmtPln(k.limit)}, left ${fmtPln(k.left ?? 0)}` : "no limit set",
    k.transfers ? `transfers from or to another ${kind} not counted: ${fmtPln(k.transfers)}` : "",
  ]
    .filter(Boolean)
    .join("\n");

/** "28 260 of 28 260 zł", the bar, and what's left (red when over: an overpayment to return). */
function KindCell({ kind, year, k }: { kind: LimitKind; year: number; k: KindYear }) {
  return (
    <div className="limit-cell" title={tip(kind, year, k)} data-testid={`limit-${kind}`}>
      <span>{k.limit !== undefined ? `${amt(k.paidIn)} of ${zl(k.limit)}` : `${zl(k.paidIn)} paid in`}</span>
      <LimitBar k={k} />
      {k.limit !== undefined ? (
        <small className={(k.left ?? 0) < 0 ? "status-failed" : "muted"} data-testid={`limit-${kind}-left`}>
          {(k.left ?? 0) < 0 ? `${zl(-(k.left ?? 0))} over the limit` : `${zl(k.left ?? 0)} left`}
        </small>
      ) : (
        <small className="faint">no limit set</small>
      )}
    </div>
  );
}

/** A year's two limits being typed: the fields' values, Save (both empty removes the year's limits) and its error. */
function useLimitEdit(year: number, row: LimitYear | undefined, onDone: (saved: LimitsReport | null) => void) {
  const [values, setValues] = useState<Record<LimitKind, string>>({
    IKE: row?.IKE.limit?.toString().replace(".", ",") ?? "",
    IKZE: row?.IKZE.limit?.toString().replace(".", ",") ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const body: Partial<Record<LimitKind, number | null>> = {};
    for (const k of KINDS) {
      const v = values[k].trim() ? parseNum(values[k]) : null;
      if (v !== null && (v === undefined || !Number.isFinite(v) || v <= 0))
        return setError(`${k}: a positive amount in złoty, or empty`);
      body[k] = v ?? null;
    }
    setBusy(true);
    setError(null);
    try {
      onDone(await apiSend<LimitsReport>("PUT", `/limits/${year}`, body));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const input = (k: LimitKind) => (
    <input
      inputMode="decimal"
      value={values[k]}
      placeholder="limit, zł"
      aria-label={`${k} limit ${year}`}
      onChange={(e) => setValues({ ...values, [k]: e.target.value })}
      data-testid={`limit-input-${k}`}
    />
  );
  const actions = (
    <>
      <div className="limit-actions">
        <button type="button" className="primary" onClick={() => void save()} disabled={busy} data-testid="limit-save">
          Save
        </button>
        <button type="button" className="link" onClick={() => onDone(null)} disabled={busy}>
          Cancel
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </>
  );
  return { input, actions };
}

type EditProps = { year: number; row?: LimitYear; onDone: (saved: LimitsReport | null) => void };

/** Computer: the year's row with a field per kind. */
function EditRow({ year, row, onDone }: EditProps) {
  const { input, actions } = useLimitEdit(year, row, onDone);
  return (
    <tr className="limit-edit" data-testid="limit-edit">
      <td className="left">{year}</td>
      {KINDS.map((k) => (
        <td key={k} className="left">
          {input(k)}
        </td>
      ))}
      <td className="left">{actions}</td>
    </tr>
  );
}

/** Phone: the year's card with a labelled field per kind. */
function EditCard({ year, row, onDone }: EditProps) {
  const { input, actions } = useLimitEdit(year, row, onDone);
  return (
    <li className="limit-card limit-edit" data-testid="limit-edit">
      <div className="limit-card-head">
        <strong>{year}</strong>
      </div>
      {KINDS.map((k) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: the control is the input inside
        <label key={k} className="limit-kind">
          <span className="limit-kind-name">{k}</span>
          {input(k)}
        </label>
      ))}
      {actions}
    </li>
  );
}

/**
 * Cash flows: per year (newest first) each kind's limit, paid in and left; Edit sets a year's limits, "Set <next>
 * limits" adds the coming year's. A table on a computer, a card per year on a phone.
 */
export function LimitsPanel() {
  const limits = useLimits();
  const narrow = useNarrow();
  const [editing, setEditing] = useState<number | null>(null);
  const d = limits.data;
  const thisYear = Number(today().slice(0, 4));
  const listed = new Set(d?.years.map((y) => y.year));
  const rows: { year: number; row?: LimitYear }[] = [
    ...(editing !== null && !listed.has(editing) ? [{ year: editing }] : []),
    ...(d?.years.map((row) => ({ year: row.year, row })) ?? []),
  ];
  const done = (saved: LimitsReport | null) => {
    if (saved) limits.update(() => saved);
    setEditing(null);
  };
  const editButton = (year: number, row: LimitYear) => (
    <button
      type="button"
      className="link"
      onClick={() => setEditing(year)}
      disabled={editing !== null}
      data-testid="limit-edit-button"
    >
      {row.IKE.limit === undefined && row.IKZE.limit === undefined ? "Set" : "Edit"}
    </button>
  );
  return (
    <section className="panel cf-limits" data-testid="limits-panel">
      <h3>IKE and IKZE limits</h3>
      <p className="muted">
        How much may be paid in per calendar year, over all your accounts of each kind (IKE or IKZE in the account's
        name). Paid in = deposits − withdrawals of the year, so a returned overpayment frees the limit again; deposits
        and withdrawals marked as a transfer from or to another IKE or IKZE don't count.
      </p>
      {limits.error && <p className="error">{limits.error}</p>}
      {!d && limits.loading && <p className="muted">Loading…</p>}
      {narrow ? (
        <ul className="limit-cards">
          {rows.map(({ year, row }) =>
            editing === year ? (
              <EditCard key={year} year={year} row={row} onDone={done} />
            ) : (
              row && (
                <li key={year} className="limit-card" data-testid="limit-row" data-year={year}>
                  <div className="limit-card-head">
                    <strong>{year}</strong>
                    {editButton(year, row)}
                  </div>
                  {KINDS.map((k) => (
                    <div key={k} className="limit-kind">
                      <span className="limit-kind-name">{k}</span>
                      <KindCell kind={k} year={year} k={row[k]} />
                    </div>
                  ))}
                </li>
              )
            ),
          )}
        </ul>
      ) : (
        <div className="table-wrap">
          <table className="static limits-table">
            <thead>
              <tr>
                <th className="left">Year</th>
                <th className="left">IKE</th>
                <th className="left">IKZE</th>
                <th className="left" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ year, row }) =>
                editing === year ? (
                  <EditRow key={year} year={year} row={row} onDone={done} />
                ) : (
                  row && (
                    <tr key={year} data-testid="limit-row" data-year={year}>
                      <td className="left">{year}</td>
                      {KINDS.map((k) => (
                        <td key={k} className="left">
                          <KindCell kind={k} year={year} k={row[k]} />
                        </td>
                      ))}
                      <td className="left">{editButton(year, row)}</td>
                    </tr>
                  )
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
      {d && !listed.has(thisYear + 1) && editing === null && (
        <button
          type="button"
          className="link limit-next"
          onClick={() => setEditing(thisYear + 1)}
          data-testid="limit-next"
        >
          Set {thisYear + 1} limits
        </button>
      )}
    </section>
  );
}

/** Dashboard: this year's IKE and IKZE (only kinds with an account), a click opens Cash flows. */
export function LimitsSummary() {
  const limits = useLimits();
  const d = limits.data;
  const year = Number(today().slice(0, 4));
  const row = d?.years.find((y) => y.year === year);
  const kinds = KINDS.filter((k) => (d?.accounts[k].length ?? 0) > 0);
  if (!row || kinds.length === 0) return null;
  return (
    <a className="limits-summary panel" href="#/cash-flows" data-testid="limits-summary">
      {kinds.map((k) => {
        const v = row[k];
        return (
          <span key={k} className="limits-summary-row" title={tip(k, year, v)} data-testid={`limits-summary-${k}`}>
            <strong>
              {k} {year}
            </strong>
            {v.limit !== undefined ? (
              <>
                <span>
                  {amt(v.paidIn)} of {zl(v.limit)} paid in
                </span>
                <LimitBar k={v} />
                <span className={(v.left ?? 0) < 0 ? "status-failed" : (v.left ?? 0) === 0 ? "muted" : ""}>
                  {(v.left ?? 0) < 0 ? `${zl(-(v.left ?? 0))} over` : `${zl(v.left ?? 0)} left`}
                </span>
              </>
            ) : (
              <>
                <span>{zl(v.paidIn)} paid in</span>
                <span className="muted">set the {year} limit</span>
              </>
            )}
          </span>
        );
      })}
    </a>
  );
}

/**
 * The form's hint for a deposit to an IKE or IKZE: what's left of the year's limit with this deposit (the edited
 * deposit's old amount given back first), and a warning past it. Undefined when there's nothing to say.
 */
export function limitHint(
  report: LimitsReport | undefined,
  p: {
    account: string;
    type: string;
    date: string;
    amountPln?: number;
    transfer: boolean;
    editing?: {
      amount: number;
      date: string;
      account: string;
      type: string;
      limitTransfer?: boolean;
      currency: string;
    };
  },
): { text: string; over: boolean } | undefined {
  if (!report || p.type !== "DEPOSIT" || p.transfer) return undefined;
  const kind =
    KINDS.find((k) => report.accounts[k].includes(p.account)) ??
    (/\bIKZE\b/i.test(p.account) ? "IKZE" : /\bIKE\b/i.test(p.account) ? "IKE" : undefined);
  if (!kind) return undefined;
  const year = Number(p.date.slice(0, 4));
  const k = report.years.find((y) => y.year === year)?.[kind];
  if (k?.limit === undefined) return { text: `No ${kind} limit set for ${year} (Cash flows).`, over: false };
  const e = p.editing;
  const counted =
    e &&
    !e.limitTransfer &&
    e.currency === "PLN" &&
    (e.type === "DEPOSIT" || e.type === "WITHDRAWAL") &&
    e.date.slice(0, 4) === String(year) &&
    KINDS.find((x) => report.accounts[x].includes(e.account)) === kind
      ? e.amount
      : 0;
  const before = (k.left ?? 0) + counted;
  const after = before - (p.amountPln ?? 0);
  if (after < 0)
    return {
      text: `Over the ${kind} ${year} limit by ${zl(-after)}: ${zl(Math.max(0, before))} was left.`,
      over: true,
    };
  return {
    text: `${kind} ${year}: ${zl(before)} left${p.amountPln ? `, ${zl(after)} after this deposit` : ""}.`,
    over: false,
  };
}
