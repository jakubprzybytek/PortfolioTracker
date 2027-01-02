// When an EventBridge schedule fires (the `cron(...)` expressions of jobs.ts, in Warsaw time), for the watchdog: a
// job is expected to have run once one of its slots has passed. Covers what the app's schedules use: minutes and
// hours as numbers or lists, day of month `*`, `?` or numbers, month `*` or numbers, day of week `*`, `?` or names
// with ranges and lists (MON-FRI, SUN,TUE-SAT), year `*`.

export const SCHEDULE_TIMEZONE = "Europe/Warsaw";

const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

interface Cron {
  minutes: number[];
  hours: number[];
  /** undefined: any. */
  daysOfMonth?: Set<number>;
  months?: Set<number>;
  /** 0 = Sunday; undefined: any. */
  daysOfWeek?: Set<number>;
}

function numbers(field: string, what: string, min: number, max: number): number[] {
  return field.split(",").map((s) => {
    const n = Number(s);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`cron: unsupported ${what} "${field}"`);
    return n;
  });
}

function dayOfWeek(s: string): number {
  const i = DAYS.indexOf(s);
  if (i >= 0) return i;
  const n = Number(s); // AWS: 1 = Sunday
  if (Number.isInteger(n) && n >= 1 && n <= 7) return n - 1;
  throw new Error(`cron: unsupported day of week "${s}"`);
}

export function parseCron(expr: string): Cron {
  const inner = /^cron\((.+)\)$/.exec(expr.trim())?.[1];
  const f = inner?.trim().split(/\s+/);
  if (f?.length !== 6) throw new Error(`cron: not an EventBridge cron expression: ${expr}`);
  const [min, hour, dom, mon, dow, year] = f as [string, string, string, string, string, string];
  if (year !== "*") throw new Error(`cron: unsupported year "${year}"`);
  const any = (s: string) => s === "*" || s === "?";
  let daysOfWeek: Set<number> | undefined;
  if (!any(dow)) {
    daysOfWeek = new Set();
    for (const part of dow.split(",")) {
      const [a, b] = part.split("-");
      const from = dayOfWeek(a!);
      const to = b === undefined ? from : dayOfWeek(b);
      for (let d = from; ; d = (d + 1) % 7) {
        daysOfWeek.add(d);
        if (d === to) break;
      }
    }
  }
  return {
    minutes: numbers(min, "minute", 0, 59),
    hours: numbers(hour, "hour", 0, 23),
    ...(any(dom) ? {} : { daysOfMonth: new Set(numbers(dom, "day of month", 1, 31)) }),
    ...(any(mon) ? {} : { months: new Set(numbers(mon, "month", 1, 12)) }),
    ...(daysOfWeek ? { daysOfWeek } : {}),
  };
}

/** Minutes the time zone is ahead of UTC at `at`. */
function offsetMinutes(at: number, timeZone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(new Date(at))
      .map((x) => [x.type, Number(x.value)]),
  );
  return Math.round((Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - at) / 60_000);
}

/** The instant of a wall-clock time in the time zone. */
function zonedInstant(y: number, mo: number, d: number, h: number, mi: number, timeZone: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const first = guess - offsetMinutes(guess, timeZone) * 60_000;
  return guess - offsetMinutes(first, timeZone) * 60_000;
}

/** The schedule's last slot at or before `at` (searching back `days` days), or undefined. */
export function lastSlot(expr: string, at: Date, timeZone = SCHEDULE_TIMEZONE, days = 40): Date | undefined {
  const cron = parseCron(expr);
  const local = new Date(at.getTime() + offsetMinutes(at.getTime(), timeZone) * 60_000); // its UTC fields = wall clock
  for (let back = 0; back <= days; back++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - back));
    const [y, mo, d, wd] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), day.getUTCDay()];
    if (cron.months && !cron.months.has(mo)) continue;
    if (cron.daysOfMonth && !cron.daysOfMonth.has(d)) continue;
    if (cron.daysOfWeek && !cron.daysOfWeek.has(wd)) continue;
    const times = cron.hours
      .flatMap((h) => cron.minutes.map((mi) => zonedInstant(y, mo, d, h, mi, timeZone)))
      .filter((t) => t <= at.getTime());
    if (times.length) return new Date(Math.max(...times));
  }
  return undefined;
}

/** A slot as Warsaw wall-clock time, "2026-12-15 10:00". */
export function formatSlot(at: Date, timeZone = SCHEDULE_TIMEZONE): string {
  const local = new Date(at.getTime() + offsetMinutes(at.getTime(), timeZone) * 60_000);
  return local.toISOString().slice(0, 16).replace("T", " ");
}
