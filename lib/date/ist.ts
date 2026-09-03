import { TZDate } from "@date-fns/tz";
import {
  addDays,
  compareDates,
  diffDays,
  formatISODate,
  parseISODate,
  type ISODate,
} from "./civil";

/**
 * "What day is it?" and "what does *kal* mean?" -- resolved in Asia/Kolkata.
 *
 * Two rules from the brief meet here:
 *
 *   1. The household timezone is Asia/Kolkata, and
 *   2. relative dates are resolved **on the server**, never from the browser
 *      clock alone.
 *
 * (2) matters more than it looks. A phone left on airplane mode across a
 * timezone, or simply set wrong, would otherwise file tonight's dinner under
 * the wrong day -- and because meals are keyed by (date, meal_type, vendor),
 * that also defeats duplicate detection. So the client may *suggest* a date;
 * the server decides it.
 *
 * The IST offset is a flat +05:30 with no daylight saving, but this goes
 * through the tz database anyway rather than hardcoding the offset.
 */

export const HOUSEHOLD_TIMEZONE = "Asia/Kolkata";

/** Today's calendar date in the household timezone. */
export function todayIST(now: Date = new Date(), timeZone = HOUSEHOLD_TIMEZONE): ISODate {
  const local = new TZDate(now, timeZone);
  return formatISODate({
    year: local.getFullYear(),
    month: local.getMonth() + 1,
    day: local.getDate(),
  });
}

/** Hour of day (0-23) in the household timezone. */
export function hourIST(now: Date = new Date(), timeZone = HOUSEHOLD_TIMEZONE): number {
  return new TZDate(now, timeZone).getHours();
}

export type MealType = "lunch" | "dinner" | "other";

/**
 * Which meal an unqualified utterance most likely refers to.
 *
 * Used only as a *default* when the sentence says nothing ("Paripati se 4
 * roti"), never to override an explicit "raat" or "dopahar". The boundary sits
 * at 16:00: before that, an unqualified entry is almost always about lunch
 * just eaten; after it, dinner.
 */
export function defaultMealType(now: Date = new Date(), timeZone = HOUSEHOLD_TIMEZONE): MealType {
  return hourIST(now, timeZone) < 16 ? "lunch" : "dinner";
}

/**
 * The meal date for an entry made *now*.
 *
 * A dinner logged at 00:40 -- which happens, because people log the meal after
 * eating it -- belongs to the previous evening, not to the small hours of the
 * day that just started. Before 04:00, an unqualified "aaj" for dinner still
 * means yesterday.
 */
export function currentMealDate(
  now: Date = new Date(),
  mealType: MealType = defaultMealType(now),
  timeZone = HOUSEHOLD_TIMEZONE,
): ISODate {
  const today = todayIST(now, timeZone);
  const hour = hourIST(now, timeZone);

  if (mealType === "dinner" && hour < 4) return addDays(today, -1);
  return today;
}

export type RelativeDateWord =
  | "today"
  | "yesterday"
  | "tomorrow"
  | "day_before_yesterday"
  | "day_after_tomorrow";

/**
 * Resolve a relative day word against today in IST.
 *
 * "kal" is the interesting one: Hindi uses the same word for yesterday and
 * tomorrow, disambiguated by verb tense. The parser decides which sense was
 * meant and passes `yesterday` or `tomorrow`; this function does not guess.
 * Likewise "parso" for both the day before yesterday and the day after
 * tomorrow.
 */
export function resolveRelativeDate(
  word: RelativeDateWord,
  now: Date = new Date(),
  timeZone = HOUSEHOLD_TIMEZONE,
): ISODate {
  const today = todayIST(now, timeZone);
  switch (word) {
    case "today":
      return today;
    case "yesterday":
      return addDays(today, -1);
    case "tomorrow":
      return addDays(today, 1);
    case "day_before_yesterday":
      return addDays(today, -2);
    case "day_after_tomorrow":
      return addDays(today, 2);
  }
}

/** How far outside the ordinary a date is, so the UI can ask before committing. */
export type DateSanity =
  | { readonly kind: "ok" }
  | { readonly kind: "future"; readonly daysAhead: number }
  | { readonly kind: "old"; readonly daysAgo: number };

/** Anything older than this needs confirming -- it is probably a typo or a bad parse. */
export const STALE_ENTRY_DAYS = 45;

/**
 * Flag dates that want a human to look twice: anything in the future, and
 * anything more than 45 days back. Neither is forbidden -- catching up on an
 * old month is legitimate -- but neither should be committed silently.
 */
export function checkDateSanity(
  date: ISODate,
  now: Date = new Date(),
  timeZone = HOUSEHOLD_TIMEZONE,
): DateSanity {
  const today = todayIST(now, timeZone);
  const delta = diffDays(today, date);

  if (delta > 0) return { kind: "future", daysAhead: delta };
  if (-delta > STALE_ENTRY_DAYS) return { kind: "old", daysAgo: -delta };
  return { kind: "ok" };
}

/** First day of the month a date falls in -- the key for `monthly_statements`. */
export function monthKey(date: ISODate): ISODate {
  const { year, month } = parseISODate(date);
  return formatISODate({ year, month, day: 1 });
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** "August 2026" -- for statement headings and lock messages. */
export function formatMonthLong(date: ISODate): string {
  const { year, month } = parseISODate(date);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

/** "12 Aug" / "12 Aug 2026" when the year differs from the reference date. */
export function formatDayShort(date: ISODate, reference: ISODate = date): string {
  const { year, month, day } = parseISODate(date);
  const short = (MONTH_NAMES[month - 1] as string).slice(0, 3);
  const sameYear = parseISODate(reference).year === year;
  return sameYear ? `${day} ${short}` : `${day} ${short} ${year}`;
}

/**
 * "Today" / "Yesterday" / "12 Aug" -- how a day is labelled in the UI.
 * Relative wording only reaches two days back, past which a date is clearer.
 */
export function formatDayRelative(date: ISODate, today: ISODate): string {
  const delta = diffDays(today, date);
  if (delta === 0) return "Today";
  if (delta === -1) return "Yesterday";
  if (delta === 1) return "Tomorrow";
  return formatDayShort(date, today);
}

export function isFuture(date: ISODate, today: ISODate): boolean {
  return compareDates(date, today) > 0;
}
