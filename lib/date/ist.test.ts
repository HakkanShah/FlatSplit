import { describe, expect, it } from "vitest";
import {
  checkDateSanity,
  currentMealDate,
  defaultMealType,
  formatDayRelative,
  formatMonthLong,
  hourIST,
  monthKey,
  resolveRelativeDate,
  todayIST,
} from "./ist";

/** A UTC instant, so each test states exactly what moment it means. */
const at = (iso: string): Date => new Date(iso);

describe("todayIST", () => {
  it("is +05:30 ahead of UTC", () => {
    // 18:45 UTC is 00:15 the next day in Kolkata.
    expect(todayIST(at("2026-08-11T18:45:00Z"))).toBe("2026-08-12");
    expect(todayIST(at("2026-08-11T18:25:00Z"))).toBe("2026-08-11");
  });

  it("does not depend on the machine's own timezone", () => {
    // The whole point of resolving on the server: same instant, same answer,
    // whatever the host clock is set to.
    expect(todayIST(at("2026-08-11T20:00:00Z"))).toBe("2026-08-12");
  });

  it("rolls the year over correctly", () => {
    expect(todayIST(at("2026-12-31T19:00:00Z"))).toBe("2027-01-01");
  });

  it("reads the local hour", () => {
    expect(hourIST(at("2026-08-12T14:30:00Z"))).toBe(20); // 20:00 IST
  });
});

describe("defaultMealType", () => {
  it("guesses lunch before 16:00 and dinner after", () => {
    expect(defaultMealType(at("2026-08-12T06:00:00Z"))).toBe("lunch"); // 11:30 IST
    expect(defaultMealType(at("2026-08-12T16:00:00Z"))).toBe("dinner"); // 21:30 IST
  });
});

describe("currentMealDate", () => {
  it("files a late-night dinner under the evening it belongs to", () => {
    // 00:40 IST on the 13th -- the dinner being logged was eaten on the 12th.
    expect(currentMealDate(at("2026-08-12T19:10:00Z"), "dinner")).toBe("2026-08-12");
  });

  it("uses today once the small hours are over", () => {
    // 09:30 IST on the 13th.
    expect(currentMealDate(at("2026-08-13T04:00:00Z"), "lunch")).toBe("2026-08-13");
    expect(currentMealDate(at("2026-08-13T16:00:00Z"), "dinner")).toBe("2026-08-13");
  });

  it("does not shift lunch backwards, however early it is logged", () => {
    expect(currentMealDate(at("2026-08-12T19:10:00Z"), "lunch")).toBe("2026-08-13");
  });
});

describe("resolveRelativeDate", () => {
  const now = at("2026-08-12T06:00:00Z"); // 11:30 IST on the 12th

  it("resolves the day words", () => {
    expect(resolveRelativeDate("today", now)).toBe("2026-08-12");
    expect(resolveRelativeDate("yesterday", now)).toBe("2026-08-11");
    expect(resolveRelativeDate("tomorrow", now)).toBe("2026-08-13");
    expect(resolveRelativeDate("day_before_yesterday", now)).toBe("2026-08-10");
  });

  it("crosses a month boundary", () => {
    expect(resolveRelativeDate("yesterday", at("2026-09-01T06:00:00Z"))).toBe("2026-08-31");
  });
});

describe("checkDateSanity", () => {
  const now = at("2026-08-12T06:00:00Z");

  it("passes ordinary recent dates", () => {
    expect(checkDateSanity("2026-08-12", now)).toEqual({ kind: "ok" });
    expect(checkDateSanity("2026-07-20", now)).toEqual({ kind: "ok" });
  });

  it("flags the future", () => {
    expect(checkDateSanity("2026-08-15", now)).toEqual({ kind: "future", daysAhead: 3 });
  });

  it("flags anything older than 45 days", () => {
    expect(checkDateSanity("2026-06-01", now)).toEqual({ kind: "old", daysAgo: 72 });
    // Exactly 45 days back is still fine; 46 is not.
    expect(checkDateSanity("2026-06-28", now).kind).toBe("ok");
    expect(checkDateSanity("2026-06-27", now).kind).toBe("old");
  });
});

describe("formatting", () => {
  it("labels days relative to today, then falls back to a date", () => {
    expect(formatDayRelative("2026-08-12", "2026-08-12")).toBe("Today");
    expect(formatDayRelative("2026-08-11", "2026-08-12")).toBe("Yesterday");
    expect(formatDayRelative("2026-08-13", "2026-08-12")).toBe("Tomorrow");
    expect(formatDayRelative("2026-08-09", "2026-08-12")).toBe("9 Aug");
    expect(formatDayRelative("2025-08-09", "2026-08-12")).toBe("9 Aug 2025");
  });

  it("names months and finds month keys", () => {
    expect(formatMonthLong("2026-08-12")).toBe("August 2026");
    expect(monthKey("2026-08-31")).toBe("2026-08-01");
  });
});
