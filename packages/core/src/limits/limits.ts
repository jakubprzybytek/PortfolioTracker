// The yearly IKE and IKZE contribution limits (ui.md, "Cash flows"): a limit per calendar year and kind, set in the
// app, and how much of it was paid in. The limit is per person, so every account of a kind counts together (the
// kind from the account's name, as the tax-free rule). Paid in = deposits − withdrawals of the year (a returned
// overpayment is a withdrawal, so it frees the limit again), in PLN at NBP D-1 as net deposits, without the rows
// marked `limitTransfer` (money moved from or to another IKE or IKZE: not a contribution).

import { z } from "zod";
import { round2 } from "../bonds/izIndex.ts";
import type { TransactionItem } from "../db/items.ts";
import { type FxHistory, toPlnD1 } from "../valuation/fx.ts";

/** Where the limits are kept (settings, the transactions table). */
export const LIMITS_SETTING = "limits";

export const LIMIT_KINDS = ["IKE", "IKZE"] as const;
export type LimitKind = (typeof LIMIT_KINDS)[number];

/** IKZE or IKE in the account's name (IKZE first: "IKE" isn't a word inside "IKZE", but the order keeps it plain). */
export const limitKindOf = (account: string): LimitKind | undefined =>
  /\bIKZE\b/i.test(account) ? "IKZE" : /\bIKE\b/i.test(account) ? "IKE" : undefined;

/** One year's limits in PLN: either may be missing (not set yet). */
export const YearLimitInput = z.object({
  year: z.number().int().min(2000).max(2100),
  IKE: z.number().positive().optional(),
  IKZE: z.number().positive().optional(),
});
export type YearLimit = z.output<typeof YearLimitInput>;

/** The setting `limits` and the backup's `limits.json`: one entry per year. */
export const LimitsFile = z
  .array(YearLimitInput)
  .refine((ys) => new Set(ys.map((y) => y.year)).size === ys.length, "one entry per year");

export const parseLimitsFile = (json: string): YearLimit[] => sortLimits(LimitsFile.parse(JSON.parse(json)));

export const sortLimits = (ys: YearLimit[]): YearLimit[] => [...ys].sort((a, b) => a.year - b.year);

/** A year's limits replaced: `null` (or nothing) removes a kind's limit; a year with neither left is dropped. */
export function setYearLimits(
  stored: YearLimit[],
  year: number,
  set: Partial<Record<LimitKind, number | null>>,
): YearLimit[] {
  const next: YearLimit = { year };
  for (const k of LIMIT_KINDS) {
    const v = set[k];
    if (typeof v === "number") next[k] = v;
  }
  const rest = stored.filter((y) => y.year !== year);
  return sortLimits(next.IKE === undefined && next.IKZE === undefined ? rest : [...rest, next]);
}

export interface KindYear {
  /** The limit set for the year, PLN. */
  limit?: number;
  /** Deposits − withdrawals of the year over every account of the kind, without transfers. */
  paidIn: number;
  /** limit − paidIn (negative: over the limit, to be returned); only with a limit. */
  left?: number;
  /** Rows marked as transfers, signed sum (not counted). */
  transfers: number;
}

export interface LimitYear {
  year: number;
  IKE: KindYear;
  IKZE: KindYear;
}

export interface LimitsReport {
  /** Newest first: every year with money in or out of an IKE or IKZE, with a limit set, and the current year. */
  years: LimitYear[];
  /** The accounts of each kind, by name. */
  accounts: Record<LimitKind, string[]>;
  /** Deposits or withdrawals in another currency without an NBP rate: left out. */
  missingRates?: string[];
}

export function contributionLimits(
  transactions: TransactionItem[],
  limits: YearLimit[],
  currentYear: number,
  fx?: FxHistory,
): LimitsReport {
  const sums = new Map<string, { paidIn: number; transfers: number }>();
  const accounts: Record<LimitKind, Set<string>> = { IKE: new Set(), IKZE: new Set() };
  const years = new Set<number>([currentYear, ...limits.map((l) => l.year)]);
  const missing: string[] = [];
  for (const t of transactions) {
    const kind = limitKindOf(t.account);
    if (!kind) continue;
    accounts[kind].add(t.account);
    if (t.type !== "DEPOSIT" && t.type !== "WITHDRAWAL") continue;
    const pln = toPlnD1(t.amount, t.currency || "PLN", t.date, fx);
    if (Number.isNaN(pln)) {
      missing.push(`${t.date} ${t.account} ${t.amount} ${t.currency}`);
      continue;
    }
    const year = Number(t.date.slice(0, 4));
    years.add(year);
    const key = `${year}|${kind}`;
    const s = sums.get(key) ?? { paidIn: 0, transfers: 0 };
    // Amounts are signed (a withdrawal is negative), so the sum is deposits − withdrawals.
    if (t.limitTransfer) s.transfers += pln;
    else s.paidIn += pln;
    sums.set(key, s);
  }
  const byYear = new Map(limits.map((l) => [l.year, l]));
  const kindYear = (year: number, kind: LimitKind): KindYear => {
    const s = sums.get(`${year}|${kind}`) ?? { paidIn: 0, transfers: 0 };
    const limit = byYear.get(year)?.[kind];
    const paidIn = round2(s.paidIn);
    return {
      ...(limit !== undefined ? { limit, left: round2(limit - paidIn) } : {}),
      paidIn,
      transfers: round2(s.transfers),
    };
  };
  return {
    years: [...years]
      .sort((a, b) => b - a)
      .map((year) => ({ year, IKE: kindYear(year, "IKE"), IKZE: kindYear(year, "IKZE") })),
    accounts: { IKE: [...accounts.IKE].sort(), IKZE: [...accounts.IKZE].sort() },
    ...(missing.length ? { missingRates: missing } : {}),
  };
}
