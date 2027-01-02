import { type CSSProperties, Fragment, type ReactNode } from "react";
import { fmtInt, fmtPln } from "../ui/format.ts";
import { SkeletonRows } from "../ui/Placeholders.tsx";
import { useNarrow } from "../ui/useNarrow.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** What a row is made of, under it when open. */
export interface FlowPart {
  id: string;
  label: string;
  title?: string;
  net: number[];
  total: number;
  /** An instrument's page. */
  href?: string;
}
export interface FlowRow {
  id: string;
  name: string;
  color: string;
  /** A dot in that colour by the name. */
  dot?: boolean;
  net: number[];
  total: number;
  parts: FlowPart[];
  /** Under the open row (a link to related figures). */
  more?: ReactNode;
}

interface Props {
  rows: FlowRow[] | undefined;
  total: FlowRow | undefined;
  /** The first column's header. */
  heading: string;
  year: number;
  open: string | null;
  onToggle: (id: string) => void;
  empty: string;
  loading: boolean;
}

/** Whole złoty in the grid (the exact amount in its tooltip), empty for nothing. */
const cell = (v: number) => (Math.round(v) === 0 ? "" : fmtInt(Math.round(v)));

/** Months across, a row per account or asset class; a row folds out into its parts. On a phone, two-line rows. */
export function FlowTable(props: Props) {
  return useNarrow() ? <NarrowTable {...props} /> : <WideTable {...props} />;
}

/** A month's figure, tinted by its size against the largest month shown: the row's colour for money in, grey for out. */
function Months({ net, color, max }: { net: number[]; color?: string; max?: number }) {
  return (
    <>
      {net.map((v, i) => {
        const strength = max && Math.round(v) !== 0 ? Math.round(6 + 22 * Math.sqrt(Math.abs(v) / max)) : 0;
        const style: CSSProperties | undefined = strength
          ? { background: `color-mix(in srgb, ${v > 0 ? color : "var(--faint)"} ${strength}%, transparent)` }
          : undefined;
        return (
          <td key={i} style={style} title={v ? `${MONTHS_LONG[i]}: ${fmtPln(v)}` : undefined}>
            {cell(v)}
          </td>
        );
      })}
    </>
  );
}

function WideTable({ rows, total, heading, year, open, onToggle, empty, loading }: Props) {
  const max = Math.max(0, ...(rows ?? []).flatMap((r) => r.net.map(Math.abs)));
  const lines = (r: FlowRow, isTotal: boolean) => {
    const isOpen = open === r.id && r.parts.length > 0;
    const folds = r.parts.length > 0;
    return (
      <Fragment key={r.id}>
        <tr
          className={`${folds ? "clickable" : ""}${isOpen ? " selected" : ""}${isTotal ? " total" : ""}`}
          onClick={folds ? () => onToggle(r.id) : undefined}
          data-testid={isTotal ? "cf-total" : "cf-row"}
          data-account={r.id}
        >
          <td className="left">
            {folds ? (
              <button type="button" className="link-button plain cf-name" aria-expanded={isOpen}>
                <span className="caret" aria-hidden>
                  {isOpen ? "▾" : "▸"}
                </span>
                <RowName row={r} />
              </button>
            ) : (
              <span className="cf-name">
                <span className="caret" aria-hidden />
                <RowName row={r} />
              </span>
            )}
          </td>
          <Months net={r.net} {...(isTotal ? {} : { color: r.color, max })} />
          <td className="cf-sum" title={fmtPln(r.total)} data-testid="cf-year-net">
            {fmtInt(Math.round(r.total) + 0)}
          </td>
        </tr>
        {isOpen &&
          r.parts.map((p) => (
            <tr className="sale-pair" key={p.id} data-testid={`cf-${p.id}`}>
              <td className="left" title={p.title}>
                {p.href ? <a href={p.href}>{p.label}</a> : p.label}
              </td>
              <Months net={p.net} />
              <td title={fmtPln(p.total)}>{cell(p.total)}</td>
            </tr>
          ))}
        {isOpen && r.more && (
          <tr className="sale-pair">
            <td className="left" colSpan={14}>
              {r.more}
            </td>
          </tr>
        )}
      </Fragment>
    );
  };
  return (
    <div className="table-wrap">
      <table className="static compact cf-table" data-testid="cf-table">
        <thead>
          <tr>
            <th className="left">{heading}</th>
            {MONTHS.map((m) => (
              <th key={m}>{m}</th>
            ))}
            <th>{year}</th>
          </tr>
        </thead>
        <tbody>
          {!rows && loading && <SkeletonRows rows={5} cols={14} />}
          {rows?.map((r) => lines(r, false))}
          {rows?.length === 0 && (
            <tr>
              <td className="left muted" colSpan={14}>
                {empty}
              </td>
            </tr>
          )}
          {rows && rows.length > 0 && total && lines(total, true)}
        </tbody>
      </table>
    </div>
  );
}

function RowName({ row }: { row: FlowRow }) {
  return (
    <>
      {row.dot && <i className="mix-dot class-dot" style={{ background: row.color }} aria-hidden />}
      {row.name}
    </>
  );
}

function NarrowTable({ rows, total, open, onToggle, empty, loading }: Props) {
  return (
    <ul className="hs-list panel cf-list" data-testid="cf-table">
      {!rows && loading && <li className="muted">Loading…</li>}
      {rows?.length === 0 && <li className="muted">{empty}</li>}
      {rows && rows.length > 0 && total && (
        <NarrowRow row={total} isTotal open={open === total.id} onToggle={() => onToggle(total.id)} />
      )}
      {rows?.map((r) => (
        <NarrowRow key={r.id} row={r} open={open === r.id} onToggle={() => onToggle(r.id)} />
      ))}
    </ul>
  );
}

/** Phones: the name and the year's figure, what it's made of under it; open, the months with any, then its instruments. */
function NarrowRow({
  row,
  isTotal = false,
  open,
  onToggle,
}: {
  row: FlowRow;
  isTotal?: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const figures = row.parts.filter((p) => !p.href);
  const instruments = row.parts.filter((p) => p.href);
  const months = row.net.map((v, i) => ({ i, v })).filter(({ i, v }) => v || figures.some((p) => p.net[i]));
  const line = (value: (p: FlowPart) => number) =>
    figures
      .filter((p) => Math.round(value(p)) !== 0)
      .map((p) => `${p.label.toLowerCase()} ${fmtInt(Math.round(value(p)))}`)
      .join(" · ");
  return (
    <li
      className={`${open ? "selected" : ""}${isTotal ? " cf-total" : ""}`}
      data-testid={isTotal ? "cf-total" : "cf-row"}
      data-account={row.id}
    >
      <button type="button" className="hs-item" onClick={onToggle} aria-expanded={open}>
        <span className="hs-line">
          <span>{isTotal ? <strong>{row.name}</strong> : <RowName row={row} />}</span>
          <span data-testid="cf-year-net">{fmtPln(row.total)}</span>
        </span>
        {line((p) => p.total) && <span className="hs-line muted">{line((p) => p.total)}</span>}
      </button>
      {open && (
        <>
          <ul className="sale-pairs" data-testid="cf-months">
            {months.length === 0 && <li className="muted">Nothing this year.</li>}
            {months.map(({ i, v }) => (
              <li key={i}>
                <span className="hs-line">
                  <span>{MONTHS_LONG[i]}</span>
                  <span>{fmtPln(v)}</span>
                </span>
                {line((p) => p.net[i]!) && <span className="hs-line muted">{line((p) => p.net[i]!)}</span>}
              </li>
            ))}
          </ul>
          {instruments.length > 0 && (
            <ul className="sale-pairs" data-testid="cf-instruments">
              {instruments.map((p) => (
                <li key={p.id}>
                  <span className="hs-line">
                    <a href={p.href} title={p.title}>
                      {p.label}
                    </a>
                    <span>{fmtPln(p.total)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {row.more && <p className="cf-more">{row.more}</p>}
        </>
      )}
    </li>
  );
}
