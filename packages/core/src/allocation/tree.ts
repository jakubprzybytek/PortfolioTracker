// The allocation as a tree (the Dashboard's treemap): asset class › origin (Poland, foreign) › a bond's issuer
// (government, corporate; Polish government bonds: retail, listed) › the asset, over all accounts. An ETF is a wrapper,
// not a kind of asset: it goes where what it holds belongs. Pure and light on imports: the web app imports it directly.

import type { SnapshotItem } from "../db/items.ts";
import { countryOf } from "../tax/country.ts";
import { ASSET_CLASSES, type AssetClass, assetClassOf } from "../valuation/history.ts";

/** Who owes a bond's (or a bond fund's bonds') money. */
export const ISSUERS = ["GOVERNMENT", "CORPORATE"] as const;
export type Issuer = (typeof ISSUERS)[number];

/** What an instrument is labelled with by hand and a snapshot doesn't carry (`GET /holdings` `labels`, by ISIN). */
export interface InstrumentLabels {
  country?: string;
  issuer?: Issuer;
}

const ISSUER_OF_TYPE: Record<string, Issuer> = {
  BOND_RETAIL: "GOVERNMENT",
  BOND_LISTED: "GOVERNMENT",
  BOND_IBKR: "GOVERNMENT",
  BOND_CORPORATE: "CORPORATE",
};

/** The rule: by type; a bond fund by its name ("… High Yield Corp Bond …", "… Govt Bond …"). Undefined: the name doesn't say. */
export function defaultIssuer(i: { type: string; name: string }): Issuer | undefined {
  const byType = ISSUER_OF_TYPE[i.type];
  if (byType) return byType;
  const corporate = /\bcorp|\bhigh yield\b/i.test(i.name);
  const government = /\b(govt|government|treasury|sovereign)\b/i.test(i.name);
  return corporate === government ? undefined : corporate ? "CORPORATE" : "GOVERNMENT";
}

/** A bond's or bond fund's issuer: the one set by hand, or else the rule. */
export const issuerOf = (i: { type: string; name: string; issuer?: Issuer | undefined }): Issuer | undefined =>
  i.issuer ?? defaultIssuer(i);

export interface AllocationAsset {
  isin?: string;
  /** Full name. */
  title: string;
  etf: boolean;
}

export interface AllocationNode {
  /** The path of names, e.g. "BONDS/Poland/Government/Retail/EDO0636"; "" for the root. */
  key: string;
  name: string;
  assetClass?: AssetClass;
  /** PLN. */
  value: number;
  /** Of the positions only (cash has no cost): value, cost, and coupons, dividends and interest received. */
  positionsValue: number;
  cost: number;
  income: number;
  /** The positions in it, as `account|isin` (the keys of `flows`), for its XIRR. */
  positions: string[];
  /** Largest first; none for an asset. */
  children: AllocationNode[];
  asset?: AllocationAsset;
}

export const CLASS_NAMES: Record<AssetClass, string> = {
  SHARES: "Shares",
  BONDS: "Bonds",
  CASH: "Cash",
  OTHER: "Other",
};
const ISSUER_NAMES: Record<Issuer, string> = { GOVERNMENT: "Government", CORPORATE: "Corporate" };
export const NO_ISSUER = "Issuer not set";

/** Poland or foreign: the issuer's country (ISIN, or set by hand); without one, by the currency. A fund registered abroad is foreign. */
function originOf(h: { isin: string; currency: string }, country: string | undefined): string {
  const c = countryOf(country ? { isin: h.isin, country } : { isin: h.isin });
  return (c ? c === "PL" : h.currency === "PLN") ? "Poland" : "Foreign";
}

const node = (key: string, name: string, assetClass?: AssetClass): AllocationNode => ({
  key,
  name,
  ...(assetClass ? { assetClass } : {}),
  value: 0,
  positionsValue: 0,
  cost: 0,
  income: 0,
  positions: [],
  children: [],
});

/** The latest snapshot's positions and the cash of fully tracked accounts (as in the totals), as a tree. */
export function allocationTree(
  snapshot: Pick<SnapshotItem, "holdings" | "totals" | "accounts">,
  labels: Record<string, InstrumentLabels> = {},
): AllocationNode {
  const root = node("", "All");
  const put = (
    assetClass: AssetClass,
    groups: string[],
    id: string,
    name: string,
    asset: AllocationAsset,
    value: number,
    position?: { key: string; cost: number; income: number },
  ) => {
    const add = (n: AllocationNode) => {
      n.value += value;
      if (!position) return;
      n.positionsValue += value;
      n.cost += position.cost;
      n.income += position.income;
      n.positions.push(position.key);
    };
    let at = root;
    add(at);
    const steps: { id: string; name: string; asset?: AllocationAsset }[] = [
      { id: assetClass, name: CLASS_NAMES[assetClass] },
      ...groups.map((g) => ({ id: g, name: g })),
      { id, name, asset },
    ];
    for (const s of steps) {
      const key = at.key ? `${at.key}/${s.id}` : s.id;
      let next = at.children.find((c) => c.key === key);
      if (!next) {
        next = { ...node(key, s.name, assetClass), ...(s.asset ? { asset: s.asset } : {}) };
        at.children.push(next);
      }
      at = next;
      add(at);
    }
  };
  const cash = (currency: string, value: number) =>
    put(
      "CASH",
      [currency === "PLN" ? "Poland" : "Foreign"],
      currency,
      currency,
      { title: `Cash in ${currency}`, etf: false },
      value,
    );

  for (const h of snapshot.holdings) {
    if (!h.value) continue;
    if (h.type === "CURRENCY") {
      cash(h.currency, h.value);
      continue;
    }
    const label = labels[h.isin] ?? {};
    const assetClass = assetClassOf(h);
    const groups = [originOf(h, label.country)];
    if (assetClass === "BONDS") {
      const issuer = issuerOf({ type: h.type, name: h.name, issuer: label.issuer });
      groups.push(issuer ? ISSUER_NAMES[issuer] : NO_ISSUER);
      // The one place with both: retail bonds are redeemed with the state, listed ones sold on the market.
      if (issuer === "GOVERNMENT" && groups[0] === "Poland" && (h.type === "BOND_RETAIL" || h.type === "BOND_LISTED"))
        groups.push(h.type === "BOND_RETAIL" ? "Retail" : "Listed");
    }
    // Foreign government bonds have no code of their own (it's the ISIN): their name says more.
    put(
      assetClass,
      groups,
      h.isin,
      h.code === h.isin ? h.name : h.code,
      { isin: h.isin, title: h.name, etf: h.type === "ETF" },
      h.value,
      { key: `${h.account}|${h.isin}`, cost: h.cost, income: h.couponsReceived },
    );
  }
  // Without per-account cash (an old snapshot) the total is all there is.
  const accounts = Object.values(snapshot.accounts ?? {});
  if (!accounts.length && snapshot.totals.cash) cash("PLN", snapshot.totals.cash);
  for (const a of accounts) {
    if (!a.currencies) {
      if (a.cash) cash("PLN", a.cash);
    } else for (const [currency, c] of Object.entries(a.currencies)) if (c.value) cash(currency, c.value);
  }
  sort(root);
  return root;
}

function sort(n: AllocationNode) {
  // An overdrawn account can leave a currency at or below zero: nothing to draw.
  n.children = n.children.filter((c) => c.value > 0);
  n.children.sort(
    (a, b) =>
      b.value - a.value ||
      ASSET_CLASSES.indexOf(a.assetClass!) - ASSET_CLASSES.indexOf(b.assetClass!) ||
      a.name.localeCompare(b.name),
  );
  n.children.forEach(sort);
}

/** Gain with the income received, in % of the cost; null without a cost (cash). */
export const gainWithIncome = (n: Pick<AllocationNode, "positionsValue" | "cost" | "income">): number | null =>
  n.cost > 0 ? ((n.positionsValue + n.income) / n.cost - 1) * 100 : null;

/** The node with this key, or undefined. */
export function findNode(n: AllocationNode, key: string): AllocationNode | undefined {
  if (n.key === key) return n;
  for (const c of n.children) if (key === c.key || key.startsWith(`${c.key}/`)) return findNode(c, key);
  return undefined;
}
