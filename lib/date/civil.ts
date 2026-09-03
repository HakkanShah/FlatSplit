/**
 * Civil (calendar) date arithmetic on plain `YYYY-MM-DD` strings.
 *
 * Deliberately does NOT use `Date`. A meal_date is a calendar fact -- "the
 * dinner of 12 August" -- not an instant, and routing it through `Date` invites
 * exactly the class of off-by-one-day bug this app cannot afford (a UTC parse
 * of "2026-08-12" is 05:30 on the 12th in IST, but a *local* parse in a
 * negative-offset zone lands on the 11th). Everything here is integer maths on
 * the proleptic Gregorian calendar, so it is timezone-proof by construction.
 *
 * For "what is today, right now, in Asia/Kolkata" -- an instant question -- see
 * `lib/date/ist.ts`.
 */

/** A calendar date as `YYYY-MM-DD`. */
export type ISODate = string;

const ISO_DATE_RE = /^(-?\d{4,})-(\d{2})-(\d{2})$/;

export type CivilDate = {
  readonly year: number;
  readonly month: number; // 1-12
  readonly day: number; // 1-31
};

export class InvalidDateError extends Error {
  constructor(value: string, reason: string) {
    super(`Invalid date ${JSON.stringify(value)}: ${reason}`);
    this.name = "InvalidDateError";
  }
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export function daysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) return 29;
  const d = DAYS_IN_MONTH[month - 1];
  if (d === undefined) throw new RangeError(`month out of range: ${month}`);
  return d;
}

export function parseISODate(value: ISODate): CivilDate {
  const m = ISO_DATE_RE.exec(value);
  if (!m) throw new InvalidDateError(value, "expected YYYY-MM-DD");

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);

  if (month < 1 || month > 12) {
    throw new InvalidDateError(value, `month ${month} out of range`);
  }
  const max = daysInMonth(year, month);
  if (day < 1 || day > max) {
    throw new InvalidDateError(value, `day ${day} out of range for month`);
  }
  return { year, month, day };
}

export function isISODate(value: unknown): value is ISODate {
  if (typeof value !== "string") return false;
  try {
    parseISODate(value);
    return true;
  } catch {
    return false;
  }
}

export function formatISODate(date: CivilDate): ISODate {
  const y = date.year < 0
    ? `-${String(-date.year).padStart(4, "0")}`
    : String(date.year).padStart(4, "0");
  return `${y}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

/**
 * Days since the Unix epoch (1970-01-01 = 0).
 *
 * Howard Hinnant's `days_from_civil`: shift the year so March is the first
 * month, which makes the leap day the last day of the year and removes every
 * special case from the arithmetic.
 */
export function toDayNumber(date: ISODate | CivilDate): number {
  const { year, month, day } = typeof date === "string" ? parseISODate(date) : date;

  const y = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400; // [0, 399]
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1; // [0, 365]
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy; // [0, 146096]
  return era * 146097 + doe - 719468;
}

/** Inverse of {@link toDayNumber}. */
export function fromDayNumber(days: number): CivilDate {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097; // [0, 146096]
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  ); // [0, 399]
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)); // [0, 365]
  const mp = Math.floor((5 * doy + 2) / 153); // [0, 11]
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1; // [1, 31]
  const m = mp + (mp < 10 ? 3 : -9); // [1, 12]
  return { year: y + (m <= 2 ? 1 : 0), month: m, day: d };
}

export function addDays(date: ISODate, delta: number): ISODate {
  return formatISODate(fromDayNumber(toDayNumber(date) + delta));
}

/** Signed difference in days: `to - from`. */
export function diffDays(from: ISODate, to: ISODate): number {
  return toDayNumber(to) - toDayNumber(from);
}

export function compareDates(a: ISODate, b: ISODate): number {
  const d = toDayNumber(a) - toDayNumber(b);
  return d === 0 ? 0 : d < 0 ? -1 : 1;
}

export function minDate(a: ISODate, b: ISODate): ISODate {
  return compareDates(a, b) <= 0 ? a : b;
}

export function maxDate(a: ISODate, b: ISODate): ISODate {
  return compareDates(a, b) >= 0 ? a : b;
}

/** First day of the month containing `date`. */
export function startOfMonth(date: ISODate): ISODate {
  const { year, month } = parseISODate(date);
  return formatISODate({ year, month, day: 1 });
}

/** Last day of the month containing `date`. */
export function endOfMonth(date: ISODate): ISODate {
  const { year, month } = parseISODate(date);
  return formatISODate({ year, month, day: daysInMonth(year, month) });
}

/**
 * A closed date range. Both ends are **inclusive** -- a bill for
 * 1-31 August covers 31 days, and a one-day absence has start === end.
 */
export type DateRange = {
  readonly start: ISODate;
  readonly end: ISODate;
};

export function makeRange(start: ISODate, end: ISODate): DateRange {
  if (compareDates(start, end) > 0) {
    throw new InvalidDateError(start, `range start is after end (${end})`);
  }
  return { start, end };
}

/** Inclusive day count. `1 Aug -> 31 Aug` is 31, not 30. */
export function rangeLength(range: DateRange): number {
  return diffDays(range.start, range.end) + 1;
}

export function rangeContains(range: DateRange, date: ISODate): boolean {
  return compareDates(date, range.start) >= 0 && compareDates(date, range.end) <= 0;
}

/** The overlap of two ranges, or `null` when they are disjoint. */
export function intersectRanges(a: DateRange, b: DateRange): DateRange | null {
  const start = maxDate(a.start, b.start);
  const end = minDate(a.end, b.end);
  return compareDates(start, end) <= 0 ? { start, end } : null;
}

/**
 * Merge overlapping and adjacent ranges into a disjoint, sorted set.
 *
 * Adjacency matters: two absences of 1-10 Aug and 11-20 Aug are 20 absent days,
 * not 20 days plus a phantom gap. Overlap matters more -- double-counting a day
 * that appears in two absences would silently under-charge a flatmate.
 */
export function mergeRanges(ranges: readonly DateRange[]): DateRange[] {
  if (ranges.length === 0) return [];

  const sorted = [...ranges].sort(
    (a, b) => toDayNumber(a.start) - toDayNumber(b.start) || toDayNumber(a.end) - toDayNumber(b.end),
  );

  const merged: DateRange[] = [];
  let current = sorted[0] as DateRange;

  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i] as DateRange;
    // `<= +1` folds in ranges that merely touch, as well as those that overlap.
    if (toDayNumber(next.start) <= toDayNumber(current.end) + 1) {
      current = { start: current.start, end: maxDate(current.end, next.end) };
    } else {
      merged.push(current);
      current = next;
    }
  }
  merged.push(current);
  return merged;
}

/** Total number of distinct days covered by `ranges`, clipped to `within`. */
export function countDaysWithin(ranges: readonly DateRange[], within: DateRange): number {
  let total = 0;
  for (const range of mergeRanges(ranges)) {
    const overlap = intersectRanges(range, within);
    if (overlap) total += rangeLength(overlap);
  }
  return total;
}

/** Every date in the range, ascending. */
export function eachDate(range: DateRange): ISODate[] {
  const out: ISODate[] = [];
  const end = toDayNumber(range.end);
  for (let d = toDayNumber(range.start); d <= end; d++) {
    out.push(formatISODate(fromDayNumber(d)));
  }
  return out;
}
