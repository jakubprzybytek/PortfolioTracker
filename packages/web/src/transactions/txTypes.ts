// The transaction types a person can enter, grouped as the form's Type dropdown and the "Add transaction" menu show them.

export const TYPES = [
  "BUY",
  "SELL",
  "COUPON",
  "DIVIDEND",
  "REDEMPTION",
  "WRITE_OFF",
  "DEPOSIT",
  "WITHDRAWAL",
  "INTEREST",
  "FEE",
  "TAX",
  "EXCHANGE",
  "SPLIT",
] as const;
export type TxType = (typeof TYPES)[number];
/** By what happens, the most frequent first (each type in one group). */
export const TYPE_GROUPS: { label: string; types: TxType[] }[] = [
  { label: "Trades", types: ["BUY", "SELL", "REDEMPTION"] },
  { label: "Income", types: ["COUPON", "DIVIDEND", "INTEREST"] },
  { label: "Cash", types: ["DEPOSIT", "WITHDRAWAL", "EXCHANGE"] },
  { label: "Costs", types: ["FEE", "TAX"] },
  { label: "Corporate events", types: ["SPLIT", "WRITE_OFF"] },
];
