// Who settles an account's tax (the Tax view, Docs/tax-foreign-bonds.md): a Polish broker (it withholds the flat tax and
// sends a PIT-8C), you (a foreign broker such as IBKR: no Polish payer, you declare everything), or nobody (IKE/IKZE).

/** IKE and IKZE accounts (by name): no tax on what they earn. Without imports, so the web app can use it. */
export const isTaxFreeAccount = (account: string) => /\bIKZ?E\b/i.test(account);

export const TAX_MODES = ["BROKER", "SELF", "TAX_FREE"] as const;
export type TaxMode = (typeof TAX_MODES)[number];

export const TAX_MODE_LABELS: Record<TaxMode, string> = {
  BROKER: "Polish broker (PIT-8C)",
  SELF: "I declare it myself",
  TAX_FREE: "Tax-free (IKE/IKZE)",
};

/** The rule, when nothing is set: IKE or IKZE in the account's name = tax-free, any other a Polish broker. */
export const defaultTaxMode = (account: string): TaxMode => (isTaxFreeAccount(account) ? "TAX_FREE" : "BROKER");

/** The account's tax mode: set by hand, else the rule. */
export function taxModeOf(account: string, accounts: readonly { account: string; taxMode?: TaxMode }[]): TaxMode {
  return accounts.find((a) => a.account === account)?.taxMode ?? defaultTaxMode(account);
}
