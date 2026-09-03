import { describe, expect, it } from "vitest";
import {
  InvalidDateError,
  addDays,
  countDaysWithin,
  diffDays,
  eachDate,
  endOfMonth,
  formatISODate,
  fromDayNumber,
  intersectRanges,
  makeRange,
  mergeRanges,
  parseISODate,
  rangeLength,
  startOfMonth,
  toDayNumber,
  type DateRange,
} from "./civil";

const r = (start: string, end: string): DateRange => ({ start, end });

describe("parseISODate", () => {
  it("parses valid dates", () => {
    expect(parseISODate("2026-08-12")).toEqual({ year: 2026, month: 8, day: 12 });
  });

  it("rejects malformed and impossible dates instead of rolling them over", () => {
    // `new Date("2026-02-30")` silently becomes 2 March. That class of silent
    // rollover is exactly what this module exists to prevent.
    expect(() => parseISODate("2026-02-30")).toThrow(InvalidDateError);
    expect(() => parseISODate("2026-13-01")).toThrow(InvalidDateError);
    expect(() => parseISODate("2026-8-12")).toThrow(InvalidDateError);
    expect(() => parseISODate("12/08/2026")).toThrow(InvalidDateError);
  });

  it("knows about leap years", () => {
    expect(() => parseISODate("2024-02-29")).not.toThrow();
    expect(() => parseISODate("2026-02-29")).toThrow(InvalidDateError);
    expect(() => parseISODate("2000-02-29")).not.toThrow(); // divisible by 400
    expect(() => parseISODate("1900-02-29")).toThrow(InvalidDateError); // not by 400
  });
});

describe("day numbers", () => {
  it("anchors on the Unix epoch", () => {
    expect(toDayNumber("1970-01-01")).toBe(0);
    expect(toDayNumber("1970-01-02")).toBe(1);
    expect(toDayNumber("1969-12-31")).toBe(-1);
  });

  it("round-trips every day across a four-year leap cycle", () => {
    for (let d = toDayNumber("2024-01-01"); d <= toDayNumber("2027-12-31"); d++) {
      expect(toDayNumber(fromDayNumber(d))).toBe(d);
    }
  });

  it("crosses month and year boundaries", () => {
    expect(addDays("2026-08-31", 1)).toBe("2026-09-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
    expect(diffDays("2026-08-01", "2026-08-31")).toBe(30);
  });

  it("formats back to a padded ISO string", () => {
    expect(formatISODate({ year: 2026, month: 8, day: 1 })).toBe("2026-08-01");
  });
});

describe("month helpers", () => {
  it("finds month bounds, including February", () => {
    expect(startOfMonth("2026-08-12")).toBe("2026-08-01");
    expect(endOfMonth("2026-08-12")).toBe("2026-08-31");
    expect(endOfMonth("2026-02-10")).toBe("2026-02-28");
    expect(endOfMonth("2024-02-10")).toBe("2024-02-29");
    expect(endOfMonth("2026-04-10")).toBe("2026-04-30");
  });
});

describe("ranges", () => {
  it("counts inclusively -- 1 to 31 August is 31 days", () => {
    expect(rangeLength(r("2026-08-01", "2026-08-31"))).toBe(31);
    expect(rangeLength(r("2026-08-05", "2026-08-05"))).toBe(1);
  });

  it("rejects a backwards range", () => {
    expect(() => makeRange("2026-08-31", "2026-08-01")).toThrow(InvalidDateError);
  });

  it("intersects and reports disjoint ranges as null", () => {
    expect(intersectRanges(r("2026-08-01", "2026-08-15"), r("2026-08-10", "2026-08-31"))).toEqual(
      r("2026-08-10", "2026-08-15"),
    );
    expect(intersectRanges(r("2026-08-01", "2026-08-09"), r("2026-08-10", "2026-08-31"))).toBeNull();
    // Touching at a single day is an overlap of one day, not nothing.
    expect(intersectRanges(r("2026-08-01", "2026-08-10"), r("2026-08-10", "2026-08-31"))).toEqual(
      r("2026-08-10", "2026-08-10"),
    );
  });

  it("merges overlapping and adjacent ranges", () => {
    expect(mergeRanges([r("2026-08-01", "2026-08-10"), r("2026-08-05", "2026-08-15")])).toEqual([
      r("2026-08-01", "2026-08-15"),
    ]);
    // Adjacent, not overlapping: 1-10 and 11-20 is one unbroken 20-day stretch.
    expect(mergeRanges([r("2026-08-01", "2026-08-10"), r("2026-08-11", "2026-08-20")])).toEqual([
      r("2026-08-01", "2026-08-20"),
    ]);
    expect(mergeRanges([r("2026-08-11", "2026-08-20"), r("2026-08-01", "2026-08-05")])).toEqual([
      r("2026-08-01", "2026-08-05"),
      r("2026-08-11", "2026-08-20"),
    ]);
    // A range wholly inside another must not extend it.
    expect(mergeRanges([r("2026-08-01", "2026-08-20"), r("2026-08-05", "2026-08-10")])).toEqual([
      r("2026-08-01", "2026-08-20"),
    ]);
  });

  it("counts days within a window without double-counting overlaps", () => {
    const august = r("2026-08-01", "2026-08-31");

    expect(countDaysWithin([r("2026-08-01", "2026-08-15")], august)).toBe(15);
    // The same absence logged twice must still be 15 days, not 30.
    expect(
      countDaysWithin([r("2026-08-01", "2026-08-15"), r("2026-08-01", "2026-08-15")], august),
    ).toBe(15);
    // Clipped to the window at both ends.
    expect(countDaysWithin([r("2026-07-20", "2026-09-10")], august)).toBe(31);
    expect(countDaysWithin([r("2026-07-01", "2026-07-31")], august)).toBe(0);
  });

  it("enumerates a range", () => {
    expect(eachDate(r("2026-08-30", "2026-09-01"))).toEqual([
      "2026-08-30",
      "2026-08-31",
      "2026-09-01",
    ]);
  });
});
