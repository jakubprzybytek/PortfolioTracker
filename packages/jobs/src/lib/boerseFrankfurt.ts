// Börse Frankfurt's price API (unofficial, no key: the data behind boerse-frankfurt.de), used for the foreign
// government bonds held at IBKR (docs/data-sources.md, "Foreign bonds at IBKR"). One call per bond:
//   GET api.boerse-frankfurt.de/v1/data/price_information/single?isin=<isin>&mic=XFRA
// gives the last price and when it was set (trading 08:00 – 17:30 Frankfurt time). Prices are % of nominal (clean).
// No history: the site's history calls need its signed client headers, which this app doesn't imitate; IBKR's marks
// fill the days missed.

import type { IsoDate } from "@portfolio/core";
import { fetchSource } from "./http.ts";

export const BOERSE_FRANKFURT_SOURCE_ID = "boerse-frankfurt";
const BASE = "https://api.boerse-frankfurt.de/v1/data";

interface PriceInformation {
  isin?: string;
  lastPrice?: number | null;
  timestampLastPrice?: string | null;
  dayHigh?: number | null;
  dayLow?: number | null;
  turnoverNominal?: number | null;
  tradingTimeEnd?: string | null;
  currency?: { originalValue?: string };
}

export interface FrankfurtPrice {
  /** The trading day of the last price (Frankfurt time). */
  date: IsoDate;
  close: number;
  high: number | null;
  low: number | null;
  /** Nominal traded that day (0: quoted, not traded). */
  volume: number;
  /** When the last price was set (ISO, with Frankfurt's offset). */
  time: string;
  currency: string;
  /** The day's trading has ended: the last price is the day's close. */
  closed: boolean;
}

/** The local date and time (HH:MM:SS) of an instant in Frankfurt. */
function frankfurtClock(at: Date): { date: IsoDate; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Berlin",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}:${parts.second}` };
}

/** The bond's last price from the API's answer; undefined when it has none. `now`: whether the day has closed. */
export function parsePriceInformation(json: PriceInformation, now: Date): FrankfurtPrice | undefined {
  if (json.lastPrice == null || !json.timestampLastPrice) return undefined;
  const date = json.timestampLastPrice.slice(0, 10);
  const clock = frankfurtClock(now);
  const closed = date < clock.date || clock.time >= (json.tradingTimeEnd ?? "17:30:00");
  return {
    date,
    close: json.lastPrice,
    high: json.dayHigh ?? null,
    low: json.dayLow ?? null,
    volume: json.turnoverNominal ?? 0,
    time: new Date(json.timestampLastPrice).toISOString(),
    currency: json.currency?.originalValue ?? "EUR",
    closed,
  };
}

/** The bond's last price on the exchange (`mic`, XFRA), or undefined when it has none or the exchange doesn't list it. */
export async function fetchFrankfurtPrice(
  isin: string,
  mic: string,
  now = new Date(),
): Promise<FrankfurtPrice | undefined> {
  const res = await fetchSource(
    `${BASE}/price_information/single?isin=${encodeURIComponent(isin)}&mic=${encodeURIComponent(mic)}`,
    { headers: { Accept: "application/json" } },
  );
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`Börse Frankfurt ${isin}: HTTP ${res.status}`);
  return parsePriceInformation((await res.json()) as PriceInformation, now);
}
