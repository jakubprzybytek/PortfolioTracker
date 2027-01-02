// When the IBKR Flex token (secret IbkrFlexToken) expires. IBKR's API doesn't tell, so the date is kept here and changed
// with every renewal (docs/data-sources.md, "Renewing the IBKR Flex token"). The watchdog e-mails before it runs out.

import type { IsoDate } from "@portfolio/core";
import type { Alert } from "./alerts.ts";

/** The expiry date shown in IBKR's Flex Web Service Configuration for the token in use. */
export const IBKR_TOKEN_EXPIRES: IsoDate = "2027-12-18";

/** Days before the expiry on which an e-mail goes out. */
export const WARN_DAYS = [14, 7, 3, 1];

const daysBetween = (from: IsoDate, to: IsoDate) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/**
 * The state of the token on `day`: a line for the watchdog's note from two weeks before the expiry on, and an e-mail on
 * the days of WARN_DAYS. Nothing otherwise. Not a failure of the watchdog: that would keep its other findings quiet
 * until the token is renewed (alerts.ts e-mails only when a job starts failing).
 */
export function tokenExpiry(day: IsoDate, expires: IsoDate = IBKR_TOKEN_EXPIRES): { note?: string; alert?: Alert } {
  const left = daysBetween(day, expires);
  if (left > WARN_DAYS[0]!) return {};
  if (left < 0)
    return { note: `the IBKR token was due to expire on ${expires}: renew it, or correct the date in ibkrToken.ts` };
  const when = left === 0 ? "today" : left === 1 ? "tomorrow" : `in ${left} days`;
  const note = `the IBKR token expires ${when} (${expires})`;
  if (!WARN_DAYS.includes(left)) return { note };
  return {
    note,
    alert: {
      subject: `PortfolioTracker: the IBKR token expires ${when}`,
      message: [
        `The IBKR Flex token expires on ${expires}. After that the job "eod-ibkr" fails and no new IBKR prices are stored.`,
        "",
        "How to renew it: https://github.com/jakubprzybytek/PortfolioTracker/blob/main/docs/data-sources.md#renewing-the-ibkr-flex-token",
      ].join("\n"),
    },
  };
}
