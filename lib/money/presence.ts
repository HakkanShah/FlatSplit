import {
  compareDates,
  countDaysWithin,
  intersectRanges,
  rangeLength,
  type DateRange,
  type ISODate,
} from "@/lib/date/civil";
import type { Weight } from "./split";

/**
 * Who was actually here, and for how many days.
 *
 * Utilities are split by days present, not by heads: a flatmate who was at home
 * for the whole of August pays more of the electricity bill than one who spent
 * half of it away, and one who was away the entire billing period pays nothing
 * at all. Guests never carry a bill share regardless of how long they stayed --
 * they pay for the food they ate and nothing else.
 */

export type PresenceMember = {
  readonly id: string;
  /** Guests (`false`) eat but never carry a share of rent or utilities. */
  readonly isResident: boolean;
  readonly joinedOn: ISODate;
  /** `null` while they still live here. */
  readonly leftOn: ISODate | null;
};

export type Absence = {
  readonly memberId: string;
  readonly start: ISODate;
  /** Inclusive. A one-day absence has `start === end`. */
  readonly end: ISODate;
};

/**
 * The window in which a member could possibly have been present during
 * `period` -- their residency clipped to the billing period. `null` if they had
 * not moved in yet, or had already left.
 */
export function residencyWindow(
  member: PresenceMember,
  period: DateRange,
): DateRange | null {
  const residency: DateRange = {
    start: member.joinedOn,
    // Open-ended residency: clip to the period rather than inventing a date.
    end: member.leftOn ?? period.end,
  };
  if (compareDates(residency.start, residency.end) > 0) return null;
  return intersectRanges(residency, period);
}

/**
 * Days `member` was present during `period`.
 *
 * Inclusive day count of their residency within the period, minus absent days
 * clipped to that same window. Overlapping absences are merged first, so an
 * absence logged twice does not subtract the same day twice.
 */
export function presentDays(
  member: PresenceMember,
  period: DateRange,
  absences: readonly Absence[],
): number {
  if (!member.isResident) return 0;

  const window = residencyWindow(member, period);
  if (!window) return 0;

  const mine = absences
    .filter((a) => a.memberId === member.id)
    .map((a): DateRange => ({ start: a.start, end: a.end }));

  const days = rangeLength(window) - countDaysWithin(mine, window);

  // Absences are clipped to the window before subtraction, so this cannot go
  // negative unless the clipping is broken.
  if (days < 0) {
    throw new Error(
      `presentDays for ${member.id} came out negative (${days}) -- absence clipping is wrong`,
    );
  }
  return days;
}

/**
 * Present-day weights for a `by_present_days` bill.
 *
 * Members with zero present days are dropped rather than carried as
 * zero-weight rows: a flatmate who was away all month should have no
 * `bill_shares` row at all, not a row saying Rs 0.00.
 */
export function presentDayWeights(
  members: readonly PresenceMember[],
  period: DateRange,
  absences: readonly Absence[],
): Weight[] {
  return members
    .map((member) => ({
      memberId: member.id,
      weight: presentDays(member, period, absences),
    }))
    .filter((w) => w.weight > 0);
}

/**
 * Equal-split weights for a `rent`-style bill: every resident who overlapped
 * the period at all, counted once.
 */
export function residentWeights(
  members: readonly PresenceMember[],
  period: DateRange,
): Weight[] {
  return members
    .filter((m) => m.isResident && residencyWindow(m, period) !== null)
    .map((m) => ({ memberId: m.id, weight: 1 }));
}

/** Was this member on the roster, and not away, on a given day? */
export function wasPresentOn(
  member: PresenceMember,
  date: ISODate,
  absences: readonly Absence[],
): boolean {
  const day: DateRange = { start: date, end: date };
  return presentDays(member, day, absences) === 1;
}

/**
 * Members on the roster on `date`, ignoring absences.
 *
 * This is the roster-membership check ("is this person someone we can log food
 * for on this date?"), and it includes guests -- a guest staying 5-8 August is
 * a legitimate participant in an 6 August dinner.
 */
export function rosterOn(
  members: readonly PresenceMember[],
  date: ISODate,
): PresenceMember[] {
  return members.filter((m) => {
    if (compareDates(date, m.joinedOn) < 0) return false;
    if (m.leftOn !== null && compareDates(date, m.leftOn) > 0) return false;
    return true;
  });
}

/**
 * Who "sabne" / "everyone" means on a given date.
 *
 * Resolution rule from the brief: everyone *present* that day, not the whole
 * roster. A flatmate away in his village is not implicitly eating dinner.
 */
export function everyonePresentOn(
  members: readonly PresenceMember[],
  date: ISODate,
  absences: readonly Absence[],
): PresenceMember[] {
  // One rule for everybody: on the roster that day, and not away.
  //
  // `presentDays` cannot answer this on its own because it returns 0 for
  // guests by design -- that zero means "carries no bill share", not "was not
  // here", and reading it as the latter would drop every guest from "sabne".
  return rosterOn(members, date).filter((m) => !isAwayOn(m.id, date, absences));
}

/** Is this member inside a logged absence on `date`? */
export function isAwayOn(
  memberId: string,
  date: ISODate,
  absences: readonly Absence[],
): boolean {
  return absences.some(
    (a) =>
      a.memberId === memberId &&
      compareDates(date, a.start) >= 0 &&
      compareDates(date, a.end) <= 0,
  );
}
