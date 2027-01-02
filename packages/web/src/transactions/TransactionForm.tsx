import { valueBondAtSettlement } from "@portfolio/core/bonds/accrued";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { api, apiSend } from "../app/api.ts";
import type { AccountSummary, Instrument, Transaction, TransactionRow } from "../app/types.ts";
import { useApi } from "../app/useApi.ts";
import { limitHint, useLimits } from "../cashflows/Limits.tsx";
import { addDays, fmtMoney, fmtNum, parseNum, TX_TYPE_LABELS, today, typeLabel } from "../ui/format.ts";
import { InfoTip } from "../ui/InfoTip.tsx";
import { useNarrow } from "../ui/useNarrow.ts";
import { InstrumentPicker } from "./InstrumentPicker.tsx";
import { type TxType, TYPE_GROUPS } from "./txTypes.ts";

// The "Add transaction" form (docs/ui.md): a dialog over the Transactions view, for a new transaction or one
// being edited. The server checks it again (POST/PUT /transactions) and revalues from its date.

/** Money out: stored as a negative amount (the form takes the size only). */
const MONEY_OUT = new Set<string>(["BUY", "FEE", "TAX", "WITHDRAWAL", "EXCHANGE"]);
/** Currencies money can be in (plus an instrument's own). */
const CURRENCIES = ["PLN", "EUR", "USD"];
const NEEDS_INSTRUMENT = new Set<string>(["BUY", "SELL", "COUPON", "DIVIDEND", "REDEMPTION", "SPLIT", "WRITE_OFF"]);
const HAS_QUANTITY = new Set<string>(["BUY", "SELL", "REDEMPTION"]);
/** No money moves: a split changes the units, a write-off closes them at 0 (the issuer defaulted). */
const NO_AMOUNT = new Set<string>(["SPLIT", "WRITE_OFF"]);
/** Money in that tax can be withheld from: the form takes the gross and the tax, and stores the net. */
const TAXED = new Set<string>(["SELL", "COUPON", "DIVIDEND", "INTEREST", "REDEMPTION"]);
const NEW = "__new__";
/** "Other instrument…": the instrument list shows only the account's own until this is chosen. */
const OTHER = "__other__";
const NEW_ACCOUNT = "__new_account__";
/** The note field: as tall as its text (about 60 characters a line), 3 to 10 lines. */
const noteRows = (note: string) =>
  Math.min(
    10,
    Math.max(
      3,
      note.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 60)), 0),
    ),
  );

type NewKind = "treasury" | "etf" | "corporate" | "manual";
const NEW_KINDS: { kind: NewKind; label: string }[] = [
  { kind: "treasury", label: "Treasury bond: listed (DS1030) or retail (EDO1036)" },
  { kind: "etf", label: "ETF" },
  { kind: "corporate", label: "Corporate bond (Catalyst)" },
  { kind: "manual", label: "Other asset, valued by hand" },
];

const str = (n: number | undefined) => (n === undefined ? "" : String(n).replace(".", ","));

const isBond = (i: Instrument) => i.type === "BOND_LISTED" || i.type === "BOND_CORPORATE" || i.type === "BOND_IBKR";
const nominalOf = (i: Instrument) => i.terms?.nominal ?? i.nominal ?? 1000;

/**
 * Value of one unit at `price` in the currency paid (bonds: % of nominal; retail: PLN per 100 PLN bond): as is when
 * paid in the instrument's currency, × the broker's rate when paid in PLN for a foreign one.
 */
function unitValue(i: Instrument, price: number, paidIn: string, fx: number | undefined): number {
  const rate = paidIn === i.currency ? 1 : paidIn === "PLN" ? (fx ?? NaN) : NaN;
  if (isBond(i)) return (price / 100) * nominalOf(i) * rate;
  return price * rate;
}

/**
 * A listed bond's accrued interest per bond for a trade on `date`: to its settlement day (T+2), as the broker's note
 * charges it. Undefined when the app can't compute it: no terms (most corporate bonds), an indexed bond (needs the
 * reference index), a period without a rate, or paid in another currency.
 */
function accruedAtSettlement(
  i: Instrument,
  date: string,
  paidIn: string,
): { perBond: number; settlementDate: string } | undefined {
  if (
    (i.type !== "BOND_LISTED" && i.type !== "BOND_CORPORATE") ||
    !i.terms ||
    i.terms.couponType === "INDEXED" ||
    paidIn !== i.currency
  )
    return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const v = valueBondAtSettlement(i.terms, date);
  return v.problem ? undefined : { perBond: v.accruedInterest, settlementDate: v.settlementDate };
}

const priceLabel = (i: Instrument | undefined): string =>
  !i
    ? "Price"
    : isBond(i)
      ? "Clean price, % of nominal"
      : i.type === "BOND_RETAIL"
        ? "Price per bond, PLN"
        : `Price, ${i.currency}`;

function Field({
  label,
  children,
  hint,
  wide,
}: {
  label: string;
  children: ReactNode;
  hint?: ReactNode;
  wide?: boolean;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is `children`
    <label className={`form-field${wide ? " wide" : ""}`}>
      <span>{label}</span>
      {children}
      {hint && <small className="faint">{hint}</small>}
    </label>
  );
}

/** `type`: the type a new transaction starts as (chosen in the "Add transaction" menu); Buy by default. */
export function TransactionForm({
  editing,
  type: initialType,
  onClose,
  onSaved,
}: {
  editing?: Transaction;
  type?: TxType;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const instruments = useApi<Instrument[]>("/instruments");
  const summaries = useApi<{ accounts: AccountSummary[] }>("/accounts");
  // The same request as the Transactions view's, so usually cached already: which instruments each account has had.
  const txs = useApi<TransactionRow[]>("/transactions");
  // On a phone the instrument is chosen in a sheet of its own (the native dropdown can't be styled).
  const narrow = useNarrow();
  // Accounts in use: a closed one (nothing left in it) only when the transaction being edited is in it (added below).
  const accounts = useMemo(
    () => (summaries.data?.accounts ?? []).filter((a) => !a.closed).map((a) => a.account),
    [summaries.data],
  );
  const [date, setDate] = useState(editing?.date ?? today());
  const [account, setAccount] = useState(editing?.account ?? accounts[0] ?? "");
  const [newAccount, setNewAccount] = useState("");
  const [type, setType] = useState<TxType>((editing?.type as TxType) ?? initialType ?? "BUY");
  const [isin, setIsin] = useState(editing?.isin ?? "");
  const [quantity, setQuantity] = useState(str(editing?.quantity));
  const [price, setPrice] = useState(str(editing?.price));
  const [fxRate, setFxRate] = useState(str(editing?.fxRate));
  const [fee, setFee] = useState(str(editing?.fee));
  // With tax withheld the field shows the gross: the stored (net) amount plus the tax.
  const [amount, setAmount] = useState(
    editing ? str(Math.round((Math.abs(editing.amount) + (editing.tax ?? 0)) * 100) / 100) : "",
  );
  const [tax, setTax] = useState(str(editing?.tax));
  // A redemption's last interest, gross (new ones only): saved as a coupon of its own, the tax withheld from it.
  const [interest, setInterest] = useState("");
  const [amountTouched, setAmountTouched] = useState(!!editing);
  const [ratio, setRatio] = useState(str(editing?.ratio));
  // The currency of the amount and the fee (an account's own currency by default); an exchange's other side.
  const [currency, setCurrency] = useState(editing?.currency ?? "PLN");
  const [currencyTouched, setCurrencyTouched] = useState(!!editing);
  const [toAmount, setToAmount] = useState(str(editing?.toAmount));
  const [toCurrency, setToCurrency] = useState(editing?.toCurrency ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [limitTransfer, setLimitTransfer] = useState(editing?.limitTransfer ?? false);
  const limits = useLimits();
  const [showAll, setShowAll] = useState(false);
  // A retail bond's interest start (valueDate): empty = the buy's date, so it follows the date until set by hand.
  const [interestFrom, setInterestFrom] = useState(
    editing?.valueDate && editing.valueDate !== editing.date ? editing.valueDate : "",
  );
  // A new instrument, added on save.
  const [kind, setKind] = useState<NewKind>("treasury");
  const [fields, setFields] = useState({ code: "", isin: "", ticker: "", name: "", currency: "EUR", nominal: "1000" });
  const [found, setFound] = useState<{ text: string; ok: boolean } | null>(null);
  // The treasury series "Find" found, not tracked yet (added on save): it drives the price, amount and interest date.
  const [pending, setPending] = useState<Instrument | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Opened before the accounts were known: take the first once they are.
  useEffect(() => {
    if (!account && accounts.length) setAccount(accounts[0]!);
  }, [account, accounts]);

  // Another account: back to its own instruments.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on the account's change only
  useEffect(() => setShowAll(false), [account]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const list = useMemo(
    () =>
      [...(instruments.data ?? [])].sort((a, b) => Number(b.active) - Number(a.active) || a.code.localeCompare(b.code)),
    [instruments.data],
  );
  // Instruments the account has had a transaction in: none for a new account or a cash-only one (undefined: not known yet).
  const onAccount = useMemo(() => {
    if (account === NEW_ACCOUNT) return new Set<string>();
    if (!txs.data) return undefined;
    const s = new Set<string>();
    for (const t of txs.data) if (t.account === account && t.isin) s.add(t.isin);
    return s;
  }, [txs.data, account]);
  // The account's own (and the one chosen), unless "Other instrument…" was picked.
  const filtered = !showAll && !!onAccount && list.some((i) => !onAccount.has(i.isin) && i.isin !== isin);
  const shown = filtered ? list.filter((i) => onAccount!.has(i.isin) || i.isin === isin) : list;
  // Loading until both the instruments and the account's own are known, so the list never shows every instrument for
  // a moment before narrowing (if the transactions fail to load, every instrument, as before).
  const listLoading = (instruments.loading && !instruments.data) || (!onAccount && txs.loading);
  const inst =
    list.find((i) => i.isin === isin) ??
    (isin === NEW && kind === "treasury" && pending?.code === fields.code.trim().toUpperCase() ? pending : undefined);
  const retailBuy = inst?.type === "BOND_RETAIL" && type === "BUY";
  const needsInstrument = NEEDS_INSTRUMENT.has(type);
  // Default currency: in an account kept in several currencies (IBKR), a trade in the instrument's currency and the
  // rest in the account's own; elsewhere PLN.
  const base = summaries.data?.accounts.find((a) => a.account === account)?.base?.currency ?? "PLN";
  const cur = currencyTouched ? currency : base !== "PLN" ? (needsInstrument && inst ? inst.currency : base) : "PLN";
  const otherCur = toCurrency || (cur === "PLN" ? (base !== "PLN" ? base : "EUR") : cur === base ? "PLN" : base);
  const currencyOptions = [...new Set([...CURRENCIES, ...(inst ? [inst.currency] : []), cur])];
  // Paid in PLN for an instrument in another currency (Bossa): the broker's rate is needed.
  const foreign = !!inst && inst.currency !== "PLN" && cur === "PLN";

  // NBP rate for a foreign instrument, as a starting point for the broker's rate.
  useEffect(() => {
    if (!foreign || !inst || fxRate || editing) return;
    let cancelled = false;
    api<{ date: string; value: number }[]>(`/indicators/fx-${inst.currency.toLowerCase()}`, {
      from: addDays(date, -10),
      to: date,
    })
      .then((r) => !cancelled && r.length && setFxRate(str(r.at(-1)!.value)))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [foreign, inst, date, fxRate, editing]);

  // Retail bonds are bought and redeemed at 100 PLN (a rollover buy is cheaper: change it).
  useEffect(() => {
    if (inst?.type === "BOND_RETAIL" && HAS_QUANTITY.has(type) && !price) setPrice("100");
  }, [inst, type, price]);

  const q = parseNum(quantity);
  const p = parseNum(price);
  const fx = parseNum(fxRate);
  const f = parseNum(fee) ?? 0;
  // Listed bonds: the accrued interest the buyer pays the seller on top of the clean price.
  const accrued = inst && (type === "BUY" || type === "SELL") ? accruedAtSettlement(inst, date, cur) : undefined;
  // Suggested size of the amount: the trade value (buy: without the fee, which comes on top; sell: net of it).
  const suggested = useMemo(() => {
    if (!inst || !HAS_QUANTITY.has(type) || q === undefined || p === undefined) return undefined;
    const value = q * (unitValue(inst, p, cur, fx) + (accrued?.perBond ?? 0));
    if (!Number.isFinite(value)) return undefined;
    return Math.round((type === "SELL" ? value - f : value) * 100) / 100;
  }, [inst, type, q, p, fx, f, cur, accrued]);
  const amountShown = amountTouched ? amount : str(suggested);
  const size = parseNum(amountShown);
  // An IKE or IKZE deposit or withdrawal: the transfer box, and for a deposit what's left of the year's limit.
  const acctName = account === NEW_ACCOUNT ? newAccount.trim() : account;
  const limitAccount = /\bIKZ?E\b/i.test(acctName);
  const showTransfer = limitAccount && (type === "DEPOSIT" || type === "WITHDRAWAL");
  const limitNote = limitAccount
    ? limitHint(limits.data, {
        account: acctName,
        type,
        date,
        amountPln: cur === "PLN" && size !== undefined && Number.isFinite(size) ? Math.abs(size) : undefined,
        transfer: limitTransfer,
        editing,
      })
    : undefined;
  // With tax paid, the amount typed is the gross and the net is stored.
  const taxed = TAXED.has(type);
  const taxPaid = taxed ? parseNum(tax) : undefined;
  const t = taxPaid !== undefined && Number.isFinite(taxPaid) ? Math.abs(taxPaid) : 0;
  // All interest is a coupon (the Wiki's "Redemptions and interest"): a redemption, or a retail bond's early one (a
  // sale), takes its interest here; the amount is then the principal and the tax comes off the interest.
  const earlyRetail = type === "SELL" && inst?.type === "BOND_RETAIL";
  const withInterest = (type === "REDEMPTION" || earlyRetail) && !editing;
  const gi = withInterest ? parseNum(interest) : undefined;
  const interestGross = gi !== undefined && Number.isFinite(gi) && gi !== 0 ? Math.abs(gi) : 0;
  const interestNet = Math.round((interestGross - t) * 100) / 100;
  const signed = NO_AMOUNT.has(type)
    ? 0
    : size === undefined
      ? undefined
      : MONEY_OUT.has(type)
        ? -Math.abs(size)
        : Math.round((Math.abs(size) - (interestGross ? 0 : t)) * 100) / 100;
  const cashEffect =
    signed === undefined
      ? undefined
      : type === "BUY"
        ? signed - f
        : interestGross
          ? Math.round((signed + interestNet) * 100) / 100
          : signed;
  // The accrued interest per bond the amount implies (amount less the clean value), to check against the calculation.
  const impliedAccrued =
    accrued && size !== undefined && q && p !== undefined && inst
      ? Math.round(((Math.abs(size) + (type === "SELL" ? f : 0)) / q - unitValue(inst, p, cur, fx)) * 100) / 100
      : undefined;
  const bondHint =
    !inst || !isBond(inst) || (type !== "BUY" && type !== "SELL")
      ? undefined
      : !accrued
        ? type === "BUY"
          ? "Suggested: price × nominal. Add accrued interest, as on your broker's note."
          : undefined
        : impliedAccrued === undefined || Math.abs(impliedAccrued - accrued.perBond) < 0.015
          ? `Clean price + accrued interest ${fmtNum(accrued.perBond)} a bond to the settlement on ${accrued.settlementDate}${type === "SELL" ? ", less the fee" : ""}: as on your broker's note.`
          : `Implies ${fmtNum(impliedAccrued)} accrued interest a bond; the app calculates ${fmtNum(accrued.perBond)} to the settlement on ${accrued.settlementDate}. Check it against your broker's note.`;

  async function lookup() {
    setFound(null);
    setPending(null);
    try {
      const r = await api<{ tracked: boolean; instrument: Instrument }>("/instruments/lookup", {
        code: fields.code.trim(),
      });
      if (r.tracked) {
        setIsin(r.instrument.isin);
        setFound({ text: `${r.instrument.code} is already tracked: selected.`, ok: true });
      } else {
        // Not saved yet: valued like a tracked one in the form (active: what a new instrument starts as).
        setPending({ ...r.instrument, active: true });
        setFound({ text: `${r.instrument.name} · ${r.instrument.isin} · added when you save`, ok: true });
      }
    } catch (e) {
      setFound({ text: (e as Error).message, ok: false });
    }
  }
  /** Quantity, price or rate changed: the amount follows the trade again (type over it last to set your own). */
  const tradeInput = (setter: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setter(e.target.value);
    setAmountTouched(false);
  };

  async function save() {
    setError(null);
    const acct = account === NEW_ACCOUNT ? newAccount.trim() : account;
    if (!acct) return setError("Choose an account");
    if (needsInstrument && !isin) return setError("Choose an instrument");
    for (const [label, v] of [
      ["Quantity", q],
      ["Price", p],
      ["FX rate", fx],
      ["Fee", parseNum(fee)],
      ["Amount", size],
      ["Tax paid", taxPaid],
      ["Ratio", parseNum(ratio)],
    ] as const)
      if (v !== undefined && !Number.isFinite(v)) return setError(`${label}: not a number`);
    if (!NO_AMOUNT.has(type) && signed === undefined) return setError("Enter the amount");
    if (t && signed !== undefined && signed < 0) return setError("Tax paid is more than the gross amount");
    if (interestGross && interestNet < 0) return setError("Tax paid is more than the interest");
    if (type === "WRITE_OFF" && !(q !== undefined && q > 0)) return setError("Enter how many units are written off");
    const got = parseNum(toAmount);
    if (type === "EXCHANGE" && (got === undefined || !Number.isFinite(got) || got <= 0))
      return setError("Enter what you got");
    if (type === "EXCHANGE" && otherCur === cur) return setError("Choose two different currencies");
    setBusy(true);
    try {
      let instrumentIsin = isin;
      if (needsInstrument && isin === NEW) {
        const body =
          kind === "treasury"
            ? { kind, code: fields.code }
            : kind === "etf"
              ? {
                  kind,
                  isin: fields.isin.toUpperCase(),
                  ticker: fields.ticker,
                  name: fields.name,
                  currency: fields.currency.toUpperCase(),
                }
              : kind === "corporate"
                ? {
                    kind,
                    isin: fields.isin.toUpperCase(),
                    code: fields.code,
                    name: fields.name,
                    nominal: Number(fields.nominal),
                  }
                : { kind, code: fields.code, name: fields.name };
        instrumentIsin = (await apiSend<Instrument>("POST", "/instruments", body)).isin;
      }
      const tx = {
        date,
        account: acct,
        type,
        ...(needsInstrument || (type === "INTEREST" && isin) ? { isin: instrumentIsin } : {}),
        ...((HAS_QUANTITY.has(type) || type === "WRITE_OFF") && q !== undefined ? { quantity: q } : {}),
        ...(HAS_QUANTITY.has(type) && p !== undefined ? { price: p } : {}),
        ...(foreign && fx !== undefined ? { fxRate: fx } : {}),
        ...(type === "SPLIT" ? { ratio: parseNum(ratio) } : {}),
        amount: signed ?? 0,
        ...(f ? { fee: f } : {}),
        ...(retailBuy ? { valueDate: interestFrom || date } : {}),
        ...(type === "EXCHANGE" ? { toAmount: got, toCurrency: otherCur } : {}),
        currency: cur,
        ...(t ? { tax: t } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(showTransfer && limitTransfer ? { limitTransfer: true } : {}),
      };
      if (editing)
        await apiSend("PUT", `/transactions/${editing.id}`, tx, { account: editing.account, date: editing.date });
      else if (interestGross) {
        // Two transactions: the principal back (no tax), and the interest as a coupon with the tax withheld from it.
        const { tax: _t, ...principal } = tx;
        await apiSend("POST", "/transactions", principal);
        await apiSend("POST", "/transactions", {
          date,
          account: acct,
          type: "COUPON",
          isin: instrumentIsin,
          amount: interestNet,
          currency: cur,
          ...(t ? { tax: t } : {}),
          note: `${note.trim() ? `${note.trim()} ` : ""}${earlyRetail ? "Interest paid with the early redemption" : "Interest paid with the redemption"}`,
        });
      } else await apiSend("POST", "/transactions", tx);
      onSaved(
        editing
          ? "Transaction updated."
          : interestGross
            ? `${earlyRetail ? "Sale" : "Redemption"} and its interest added.`
            : "Transaction added.",
      );
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function remove() {
    if (!editing) return;
    setBusy(true);
    try {
      await apiSend("DELETE", `/transactions/${editing.id}`, undefined, {
        account: editing.account,
        date: editing.date,
      });
      onSaved("Transaction deleted.");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const set = (k: keyof typeof fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFields((s) => ({ ...s, [k]: e.target.value }));

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a click outside the form closes it; Escape does the same from the keyboard
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={editing ? "Edit transaction" : "Add transaction"}
        data-testid="tx-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <header className="modal-header">
          <h2>{editing ? "Edit transaction" : "Add transaction"}</h2>
          <button type="button" className="chart-panel-close" onClick={onClose} aria-label="Close" disabled={busy}>
            ✕
          </button>
        </header>

        <div className="form-grid">
          <Field label="Date">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required data-testid="tx-date" />
          </Field>
          <Field
            label="Type"
            hint={
              type === "REDEMPTION" || type === "COUPON" || earlyRetail ? (
                <span>
                  Interest at maturity, rollovers{" "}
                  <InfoTip label="Redemptions and interest" testId="info-redemption" more="redemption">
                    <strong>Interest is always a coupon</strong>, whatever the bond (COI, EDO, listed …): the
                    Redemption, or the Sale of an early redemption, is the principal at 100, and the interest paid with
                    it a coupon with its tax. The field "Interest paid with it" saves both. An early redemption's fee
                    taken from the principal: a fee on the sale. A rollover (<em>zamiana</em>): the redemption, then a
                    Buy of the new series at the rollover price.
                  </InfoTip>
                </span>
              ) : undefined
            }
          >
            <select value={type} onChange={(e) => setType(e.target.value as TxType)} data-testid="tx-type">
              {TYPE_GROUPS.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.types.map((t) => (
                    <option key={t} value={t}>
                      {TX_TYPE_LABELS[t] ?? t}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
          <Field label="Account" wide={account === NEW_ACCOUNT}>
            <select value={account} onChange={(e) => setAccount(e.target.value)} data-testid="tx-account">
              {/* The one being edited is always an option: before the accounts arrive (else "New account…" would show), and when closed. */}
              {(account && account !== NEW_ACCOUNT && !accounts.includes(account)
                ? [account, ...accounts]
                : accounts
              ).map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
              <option value={NEW_ACCOUNT}>New account…</option>
            </select>
            {account === NEW_ACCOUNT && (
              <input
                value={newAccount}
                onChange={(e) => setNewAccount(e.target.value)}
                placeholder="Account name"
                data-testid="tx-new-account"
              />
            )}
          </Field>

          {(needsInstrument || type === "INTEREST") && (
            <Field label={type === "INTEREST" ? "Instrument (optional)" : "Instrument"} wide>
              {narrow ? (
                <InstrumentPicker
                  list={shown}
                  value={isin}
                  onChange={setIsin}
                  onShowAll={filtered ? () => setShowAll(true) : undefined}
                  accountLabel={account === NEW_ACCOUNT ? "this account" : account}
                  loading={listLoading}
                  allowNew={needsInstrument}
                  allowNone={type === "INTEREST"}
                  newValue={NEW}
                />
              ) : (
                <select
                  value={isin}
                  onChange={(e) => (e.target.value === OTHER ? setShowAll(true) : setIsin(e.target.value))}
                  disabled={listLoading}
                  data-testid="tx-instrument"
                >
                  <option value="">{listLoading ? "Loading…" : "Choose…"}</option>
                  {[
                    { label: "Tracked", items: shown.filter((i) => i.active) },
                    { label: "No longer held", items: shown.filter((i) => !i.active) },
                  ]
                    .filter((g) => g.items.length)
                    .map((g) => (
                      <optgroup key={g.label} label={g.label}>
                        {g.items.map((i) => (
                          <option key={i.isin} value={i.isin}>
                            {i.code} · {i.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  {filtered && <option value={OTHER}>Other instrument…</option>}
                  {needsInstrument && <option value={NEW}>➕ New instrument…</option>}
                </select>
              )}
              {/* One line, always there: the chosen instrument, else why the list is short (once the account's
                  transactions load; the dropdown on a computer), else blank. So nothing below moves when either arrives. */}
              <small className="faint one-line">
                {inst
                  ? `${typeLabel(inst.type)} · ${inst.isin} · ${inst.currency}`
                  : filtered && !narrow
                    ? shown.length
                      ? `Only those in ${account === NEW_ACCOUNT ? "this account" : account}; more under "Other instrument…"`
                      : `None in ${account === NEW_ACCOUNT ? "a new account" : account} yet: see "Other instrument…"`
                    : " "}
              </small>
            </Field>
          )}

          {isin === NEW && needsInstrument && (
            <fieldset className="new-instrument wide" data-testid="tx-new-instrument">
              <legend>New instrument</legend>
              <select value={kind} onChange={(e) => setKind(e.target.value as NewKind)} data-testid="tx-new-kind">
                {NEW_KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.label}
                  </option>
                ))}
              </select>
              {kind === "treasury" && (
                <div className="inline">
                  <input
                    value={fields.code}
                    onChange={set("code")}
                    onBlur={() =>
                      fields.code.trim() && pending?.code !== fields.code.trim().toUpperCase() && void lookup()
                    }
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      if (fields.code.trim()) void lookup();
                    }}
                    placeholder="Code, e.g. EDO1036"
                    data-testid="tx-new-code"
                  />
                  <button
                    type="button"
                    onClick={() => void lookup()}
                    disabled={!fields.code.trim()}
                    data-testid="tx-lookup"
                  >
                    Find
                  </button>
                </div>
              )}
              {kind === "etf" && (
                <>
                  <input
                    value={fields.ticker}
                    onChange={set("ticker")}
                    placeholder="Ticker, e.g. AMS:VWRL or FRA:EUNK"
                  />
                  <input value={fields.isin} onChange={set("isin")} placeholder="ISIN" />
                  <input value={fields.name} onChange={set("name")} placeholder="Name" />
                  <input
                    value={fields.currency}
                    onChange={set("currency")}
                    placeholder="Currency (EUR)"
                    maxLength={3}
                  />
                </>
              )}
              {kind === "corporate" && (
                <>
                  <input value={fields.code} onChange={set("code")} placeholder="Code, e.g. KRU0628" />
                  <input value={fields.isin} onChange={set("isin")} placeholder="ISIN" />
                  <input
                    value={fields.name}
                    onChange={set("name")}
                    placeholder="Issuer and coupon, e.g. Kruk S.A. (WIBOR 3M + 4%)"
                  />
                  <select value={fields.nominal} onChange={set("nominal")}>
                    <option value="1000">Nominal 1000 PLN</option>
                    <option value="100">Nominal 100 PLN</option>
                  </select>
                </>
              )}
              {kind === "manual" && (
                <>
                  <input value={fields.code} onChange={set("code")} placeholder="Short code, e.g. FLAT-KRK" />
                  <input value={fields.name} onChange={set("name")} placeholder="Name" />
                </>
              )}
              {found && <small className={found.ok ? "faint" : "error"}>{found.text}</small>}
            </fieldset>
          )}

          {HAS_QUANTITY.has(type) && (
            <>
              <Field label="Quantity">
                <input
                  inputMode="decimal"
                  value={quantity}
                  onChange={tradeInput(setQuantity)}
                  data-testid="tx-quantity"
                />
              </Field>
              <Field label={priceLabel(inst)}>
                <input inputMode="decimal" value={price} onChange={tradeInput(setPrice)} data-testid="tx-price" />
              </Field>
            </>
          )}
          {retailBuy && (
            <Field
              label="Interest from"
              hint={
                interestFrom
                  ? "Set by hand: issued later, or a rollover"
                  : "The date, unless the bonds were issued later"
              }
            >
              <input
                type="date"
                value={interestFrom || date}
                onChange={(e) => setInterestFrom(e.target.value === date ? "" : e.target.value)}
                required
                data-testid="tx-interest-from"
              />
            </Field>
          )}
          {foreign && HAS_QUANTITY.has(type) && (
            <Field label={`Rate, PLN per ${inst!.currency}`} hint="Your broker's rate (prefilled: NBP)">
              <input inputMode="decimal" value={fxRate} onChange={tradeInput(setFxRate)} data-testid="tx-fx" />
            </Field>
          )}
          {type === "WRITE_OFF" && (
            <Field
              label="Quantity written off"
              hint="The units lost. Nothing comes back: they close at 0 and their cost becomes a loss."
            >
              <input
                inputMode="decimal"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                data-testid="tx-quantity"
              />
            </Field>
          )}
          {type === "SPLIT" ? (
            <Field label="Units per unit before" hint="100:1 split: 100">
              <input
                inputMode="decimal"
                value={ratio}
                onChange={(e) => setRatio(e.target.value)}
                data-testid="tx-ratio"
              />
            </Field>
          ) : type === "WRITE_OFF" ? null : (
            <>
              <Field
                label={
                  type === "BUY"
                    ? "Amount paid (without the fee)"
                    : type === "SELL" && interestGross
                      ? "Principal (without the interest, after the fee)"
                      : type === "SELL"
                        ? `Amount received (after the fee${t ? ", before tax" : ""})`
                        : type === "EXCHANGE"
                          ? "You gave"
                          : interestGross
                            ? "Principal (without the interest)"
                            : t
                              ? "Gross amount (before tax)"
                              : "Amount"
                }
                hint={
                  bondHint ? (
                    <span data-testid="tx-accrued-hint">{bondHint}</span>
                  ) : (
                    limitNote && (
                      <span className={limitNote.over ? "status-failed" : undefined} data-testid="tx-limit-hint">
                        {limitNote.text}
                      </span>
                    )
                  )
                }
              >
                <div className="with-currency">
                  <input
                    inputMode="decimal"
                    value={amountShown}
                    onChange={(e) => {
                      setAmountTouched(true);
                      setAmount(e.target.value);
                    }}
                    data-testid="tx-amount"
                  />
                  <select
                    value={cur}
                    onChange={(e) => {
                      setCurrencyTouched(true);
                      setCurrency(e.target.value);
                    }}
                    aria-label="Currency"
                    data-testid="tx-currency"
                  >
                    {currencyOptions.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </Field>
              {withInterest && (
                <Field
                  label={`Interest paid with it, gross, ${cur} (optional)`}
                  hint={
                    interestGross
                      ? "Saved as a coupon of its own; the tax below comes off it"
                      : "The interest the statement shows (after an early redemption's fee). Saved as a coupon"
                  }
                >
                  <input
                    inputMode="decimal"
                    value={interest}
                    onChange={(e) => setInterest(e.target.value)}
                    data-testid="tx-interest"
                  />
                </Field>
              )}
              {taxed && (
                <Field
                  label={`Tax paid, ${cur} (optional)`}
                  hint={
                    interestGross
                      ? "Withheld from the interest"
                      : t
                        ? "Saved: the amount less the tax, and the tax itself"
                        : "Withheld at source: give it, and the amount above is the gross"
                  }
                >
                  <input
                    inputMode="decimal"
                    value={tax}
                    onChange={(e) => setTax(e.target.value)}
                    data-testid="tx-tax"
                  />
                </Field>
              )}
              {type === "EXCHANGE" && (
                <Field label="You got">
                  <div className="with-currency">
                    <input
                      inputMode="decimal"
                      value={toAmount}
                      onChange={(e) => setToAmount(e.target.value)}
                      data-testid="tx-to-amount"
                    />
                    <select
                      value={otherCur}
                      onChange={(e) => setToCurrency(e.target.value)}
                      aria-label="Currency received"
                      data-testid="tx-to-currency"
                    >
                      {[...new Set([...CURRENCIES, otherCur])].map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                </Field>
              )}
              {(HAS_QUANTITY.has(type) || type === "EXCHANGE") && (
                <Field label={`Fee, ${cur}`}>
                  <input
                    inputMode="decimal"
                    value={fee}
                    onChange={(e) => setFee(e.target.value)}
                    data-testid="tx-fee"
                  />
                </Field>
              )}
            </>
          )}
          {showTransfer && (
            <label className="form-check wide" data-testid="tx-limit-transfer">
              <input type="checkbox" checked={limitTransfer} onChange={(e) => setLimitTransfer(e.target.checked)} />
              Transfer from or to another IKE/IKZE: doesn't count towards the limit
            </label>
          )}
          <Field label="Note" wide>
            <textarea
              rows={noteRows(note)}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              data-testid="tx-note"
            />
          </Field>
        </div>

        <p className="form-summary" data-testid="tx-summary">
          {cashEffect !== undefined && !NO_AMOUNT.has(type) ? (
            <>
              Cash in {account === NEW_ACCOUNT ? newAccount || "the new account" : account}:{" "}
              <strong className={cashEffect < 0 ? "neg" : "pos"}>
                {fmtMoney(type === "EXCHANGE" ? cashEffect - f : cashEffect, cur)}
              </strong>
              {type === "EXCHANGE" && parseNum(toAmount) !== undefined && (
                <>
                  , <strong className="pos">+{fmtMoney(parseNum(toAmount)!, otherCur)}</strong>
                  {size ? (
                    <span className="faint">
                      {" "}
                      (rate {fmtNum(size / parseNum(toAmount)!, 4)} {cur} per {otherCur})
                    </span>
                  ) : null}
                </>
              )}
              {(type === "BUY" || type === "EXCHANGE") && f > 0 && (
                <span className="faint"> (incl. fee {fmtNum(f)})</span>
              )}
              {interestGross > 0 && size !== undefined ? (
                <span className="faint">
                  {" "}
                  ({fmtNum(Math.abs(size))} principal + {fmtNum(interestGross)} interest{t ? ` − ${fmtNum(t)} tax` : ""}
                  )
                </span>
              ) : (
                t > 0 &&
                size !== undefined && (
                  <span className="faint">
                    {" "}
                    ({fmtNum(Math.abs(size))} gross − {fmtNum(t)} tax)
                  </span>
                )
              )}
            </>
          ) : (
            <span className="faint">
              {type === "SPLIT"
                ? "A split changes the number of units only."
                : type === "WRITE_OFF"
                  ? "No cash moves: the units close at 0 and their remaining cost is a realised loss. Money recovered later goes in as its own transaction."
                  : "Enter the amount."}
            </span>
          )}
        </p>
        {error && (
          <p className="error" role="alert" data-testid="tx-error">
            {error}
          </p>
        )}

        <footer className="modal-footer">
          {editing &&
            (confirmDelete ? (
              <span className="confirm">
                Delete this transaction?{" "}
                <button
                  type="button"
                  className="danger"
                  onClick={() => void remove()}
                  disabled={busy}
                  data-testid="tx-delete-confirm"
                >
                  Delete
                </button>{" "}
                <button type="button" onClick={() => setConfirmDelete(false)} disabled={busy}>
                  Keep
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="danger-link"
                onClick={() => setConfirmDelete(true)}
                disabled={busy}
                data-testid="tx-delete"
              >
                Delete
              </button>
            ))}
          <span className="spacer" />
          <button type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy} data-testid="tx-save">
            {busy && <span className="spinner" aria-hidden />}
            {editing ? "Save" : "Add"}
          </button>
        </footer>
      </form>
    </div>
  );
}
