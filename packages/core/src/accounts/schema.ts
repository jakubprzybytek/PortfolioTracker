// Account metadata import file (imports/accounts/*.json): the account's own currency, if not PLN, and who settles its tax.

import { z } from "zod";
import { TAX_MODES } from "../tax/taxMode.ts";

export const AccountInput = z.object({
  account: z.string().min(1),
  /** The account's own currency (e.g. EUR at IBKR); its summary is also shown in it. */
  baseCurrency: z.string().length(3).optional(),
  /** Who settles its tax, when not the rule (IKE/IKZE in the name: tax-free; else a Polish broker). */
  taxMode: z.enum(TAX_MODES).optional(),
});
export type AccountInput = z.output<typeof AccountInput>;

export const parseAccountsFile = (json: string): AccountInput[] => z.array(AccountInput).parse(JSON.parse(json));
