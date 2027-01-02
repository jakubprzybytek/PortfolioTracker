// An issuer's bond prices against what was said about it (docs/catalyst.md, "Prices and events"): the issuer's own
// events (paymentEvents.ts) and GPW's measures on its bonds, each on the day the market could first react (the
// report's publication; an event recorded without one, on its own date), and how its bonds' prices moved after it.
// Built for the road to a default: which news started the fall. A handful of cases on thinly traded bonds: read it
// as case studies, not statistics.

import { addDays, type IsoDate } from "../dates.ts";
import type { ExitSignal } from "./exits.ts";
import { eventWeight, PAYMENT_EVENT_LABEL, type PaymentEvent, type PaymentEventWeight } from "./paymentEvents.ts";

export interface PricePoint {
  date: IsoDate;
  /** The session's close, % of nominal: sessions with a trade only (a day without one repeats the reference). */
  close: number;
}

export interface PricedBond {
  isin: string;
  code: string;
  maturity: IsoDate | null;
  status: string;
  points: PricePoint[];
}

export interface MarkedEvent {
  /** "pay:<id>" for the issuer's events, "gpw:<isin>:<published>" for GPW's measures. */
  id: string;
  source: "issuer" | "gpw";
  /** The day it shows on: its publication, else its date. */
  day: IsoDate;
  /** When it happened (a payment's due date), when it differs from `day`. */
  date: IsoDate;
  /** True when the day is the event's own date because its publication wasn't recorded. */
  undated?: boolean;
  label: string;
  weight: PaymentEventWeight;
  text: string;
  /** The report ("ESPI 34/2026") or GPW's page. */
  ref: string;
  codes: string[];
  tags?: string[];
}

export interface Reaction {
  /** Bonds with a trade within 60 days before the event and one after it. */
  bonds: number;
  /** Median price before (the last trade before the day), % of nominal. */
  before: number | null;
  /** Median change in price points to the last trade within 7 and 30 days from the day (null: no trade then). */
  week: number | null;
  month: number | null;
}

/** How far back a "price before" may be: an older last trade says nothing about the day. */
const STALE_DAYS = 60;

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const round2 = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100);

/** The last point on or before `day` (points oldest first). */
function lastOnOrBefore(points: PricePoint[], day: IsoDate): PricePoint | undefined {
  let found: PricePoint | undefined;
  for (const p of points) {
    if (p.date > day) break;
    found = p;
  }
  return found;
}

/** How the issuer's bonds moved after an event: the median over its bonds that traded around it. */
export function reactionTo(day: IsoDate, bonds: PricedBond[]): Reaction {
  const before: number[] = [];
  const week: number[] = [];
  const month: number[] = [];
  let count = 0;
  for (const b of bonds) {
    const b0 = lastOnOrBefore(b.points, addDays(day, -1));
    if (!b0 || b0.date < addDays(day, -STALE_DAYS)) continue;
    const w = lastOnOrBefore(b.points, addDays(day, 7));
    const m = lastOnOrBefore(b.points, addDays(day, 30));
    const traded = (p: PricePoint | undefined) => p && p.date >= day;
    if (!traded(w) && !traded(m)) continue;
    count++;
    before.push(b0.close);
    if (traded(w)) week.push(w!.close - b0.close);
    if (traded(m)) month.push(m!.close - b0.close);
  }
  return { bonds: count, before: round2(median(before)), week: round2(median(week)), month: round2(median(month)) };
}

export interface GpwMeasure {
  isin: string;
  code: string;
  published: string;
  action: string;
  reason: string;
  signal: ExitSignal;
}

const ACTION: Record<string, string> = {
  suspension: "GPW suspended",
  lifting: "GPW lifted a suspension",
  exclusion: "GPW excluded",
  other: "GPW measure",
};

/**
 * The events to mark: the issuer's (not retracted, not the `reviewed` notes) and GPW's measures that say something
 * about the issuer (distress or worth a look; not routine ones, data or redemptions). Oldest first.
 */
export function markedEvents(
  events: PaymentEvent[],
  measures: GpwMeasure[],
  codeOf: (isin: string) => string | undefined,
): MarkedEvent[] {
  const own: MarkedEvent[] = events
    .filter((e) => !e.retracted && e.kind !== "reviewed")
    .map((e) => ({
      id: `pay:${e.id}`,
      source: "issuer" as const,
      day: e.published ?? e.date,
      date: e.date,
      ...(e.published ? {} : { undated: true }),
      label: e.kind === "other" ? (e.tags?.[0] ?? PAYMENT_EVENT_LABEL.other) : PAYMENT_EVENT_LABEL[e.kind],
      weight: eventWeight(e),
      text: e.text,
      ref: e.source,
      codes: e.isins.map(codeOf).filter((c): c is string => !!c),
      ...(e.tags?.length ? { tags: e.tags } : {}),
    }));
  // A measure on several bonds the same day is one event.
  const byDay = new Map<string, MarkedEvent>();
  for (const m of measures.filter((x) => x.signal === "distress" || x.signal === "attention")) {
    const day = m.published.slice(0, 10);
    const key = `${day}#${m.action}#${m.reason}`;
    const held = byDay.get(key);
    if (held) {
      held.codes.push(m.code);
      continue;
    }
    byDay.set(key, {
      id: `gpw:${m.isin}:${m.published}`,
      source: "gpw",
      day,
      date: day,
      label: ACTION[m.action] ?? ACTION.other!,
      weight: m.signal === "distress" ? "flag" : "attention",
      text: m.reason,
      ref: "GPW",
      codes: [m.code],
    });
  }
  return [...own, ...byDay.values()].sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
}
