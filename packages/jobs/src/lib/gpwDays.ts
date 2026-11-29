// Which GPW sessions the daily job downloads (no AWS imports, so unit tests can load it).

import { addDays, isSettlementDay, type IsoDate } from "@portfolio/core";

/**
 * The session days in start..end to download: any day a tracked instrument is still missing, plus `end` itself (and
 * with `final` the day before). Weekends and the exchange's holidays are skipped: gpw.pl answers 500 for them.
 */
export function gpwDaysToFetch(start: IsoDate, end: IsoDate, have: Set<IsoDate>[], final: boolean): IsoDate[] {
  const days: IsoDate[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (!isSettlementDay(d)) continue;
    const allHave = have.every((set) => set.has(d));
    if (!allHave || d === end || (final && d === addDays(end, -1))) days.push(d);
  }
  return days;
}
