import { describe, expect, it } from "vitest";
import type { DateRange } from "@/lib/date/civil";
import {
  everyonePresentOn,
  isAwayOn,
  presentDayWeights,
  presentDays,
  residentWeights,
  rosterOn,
  wasPresentOn,
  type Absence,
  type PresenceMember,
} from "./presence";
import { splitByWeights } from "./split";
import type { Paise } from "./paise";

const p = (n: bigint): Paise => n as Paise;

const resident = (id: string, joinedOn = "2024-01-01"): PresenceMember => ({
  id,
  isResident: true,
  joinedOn,
  leftOn: null,
});

const guest = (id: string, from: string, to: string): PresenceMember => ({
  id,
  isResident: false,
  joinedOn: from,
  leftOn: to,
});

const hakkan = resident("hakkan");
const suman = resident("suman");
const jj = resident("jj");
const flat = [hakkan, suman, jj];

const AUGUST: DateRange = { start: "2026-08-01", end: "2026-08-31" };
const FIRST_HALF: DateRange = { start: "2026-08-01", end: "2026-08-15" };

describe("presentDays", () => {
  it("counts the whole period when nobody is away", () => {
    expect(presentDays(hakkan, AUGUST, [])).toBe(31);
  });

  it("subtracts absent days", () => {
    const away: Absence[] = [{ memberId: "suman", start: "2026-08-01", end: "2026-08-15" }];
    expect(presentDays(suman, AUGUST, away)).toBe(16);
    // Somebody else's absence does not touch this member.
    expect(presentDays(hakkan, AUGUST, away)).toBe(31);
  });

  it("clips absences that extend beyond the period", () => {
    const away: Absence[] = [{ memberId: "jj", start: "2026-07-20", end: "2026-08-10" }];
    expect(presentDays(jj, AUGUST, away)).toBe(21);
  });

  it("does not double-count overlapping absences", () => {
    const away: Absence[] = [
      { memberId: "jj", start: "2026-08-01", end: "2026-08-10" },
      { memberId: "jj", start: "2026-08-05", end: "2026-08-15" },
    ];
    expect(presentDays(jj, AUGUST, away)).toBe(16);
  });

  it("returns zero for a member away the entire period", () => {
    const away: Absence[] = [{ memberId: "suman", start: "2026-07-01", end: "2026-09-30" }];
    expect(presentDays(suman, AUGUST, away)).toBe(0);
  });

  it("returns zero for guests, however long they stayed", () => {
    // Non-negotiable: guests pay for food, never for rent or utilities.
    expect(presentDays(guest("friend", "2026-08-05", "2026-08-08"), AUGUST, [])).toBe(0);
  });

  it("respects join and leave dates", () => {
    const movedInMidMonth: PresenceMember = {
      id: "new",
      isResident: true,
      joinedOn: "2026-08-20",
      leftOn: null,
    };
    expect(presentDays(movedInMidMonth, AUGUST, [])).toBe(12);

    const movedOut: PresenceMember = {
      id: "old",
      isResident: true,
      joinedOn: "2024-01-01",
      leftOn: "2026-08-10",
    };
    expect(presentDays(movedOut, AUGUST, [])).toBe(10);

    const notYetHere: PresenceMember = {
      id: "future",
      isResident: true,
      joinedOn: "2026-09-01",
      leftOn: null,
    };
    expect(presentDays(notYetHere, AUGUST, [])).toBe(0);
  });
});

describe("acceptance: absence changes what you owe", () => {
  it("a resident away 1-15 August pays nothing on a wifi bill covering 1-15 August", () => {
    const away: Absence[] = [{ memberId: "suman", start: "2026-08-01", end: "2026-08-15" }];
    const weights = presentDayWeights(flat, FIRST_HALF, away);

    // Suman is dropped entirely rather than carried as a Rs 0.00 row.
    expect(weights.map((w) => w.memberId)).toEqual(["hakkan", "jj"]);

    // Rs 900 wifi bill for the fortnight.
    const shares = splitByWeights(p(90_000n), weights);
    expect(shares).toEqual([
      { memberId: "hakkan", amountPaise: 45_000n },
      { memberId: "jj", amountPaise: 45_000n },
    ]);
    expect(shares.find((s) => s.memberId === "suman")).toBeUndefined();
  });

  it("the same resident pays 16/78ths of a full-August electricity bill", () => {
    const away: Absence[] = [{ memberId: "suman", start: "2026-08-01", end: "2026-08-15" }];
    const weights = presentDayWeights(flat, AUGUST, away);

    expect(weights).toEqual([
      { memberId: "hakkan", weight: 31 },
      { memberId: "suman", weight: 16 },
      { memberId: "jj", weight: 31 },
    ]);

    // Rs 3,120 electricity across 78 present-days.
    const shares = splitByWeights(p(312_000n), weights);
    const byId = new Map(shares.map((s) => [s.memberId, s.amountPaise]));

    expect(byId.get("suman")).toBe(64_000n); // 312000 * 16 / 78 exactly
    expect(byId.get("hakkan")).toBe(124_000n);
    expect(byId.get("jj")).toBe(124_000n);
    expect(shares.reduce((a, s) => a + s.amountPaise, 0n)).toBe(312_000n);
  });

  it("a guest present 5-8 August receives no bill share at all", () => {
    const visiting = guest("friend", "2026-08-05", "2026-08-08");
    const weights = presentDayWeights([...flat, visiting], AUGUST, []);

    expect(weights.map((w) => w.memberId)).not.toContain("friend");
    // ...but they are on the roster for those days, so food can be logged.
    expect(rosterOn([...flat, visiting], "2026-08-06").map((m) => m.id)).toContain("friend");
    expect(rosterOn([...flat, visiting], "2026-08-09").map((m) => m.id)).not.toContain("friend");
  });
});

describe("residentWeights", () => {
  it("counts every overlapping resident once, for rent", () => {
    const visiting = guest("friend", "2026-08-05", "2026-08-08");
    expect(residentWeights([...flat, visiting], AUGUST)).toEqual([
      { memberId: "hakkan", weight: 1 },
      { memberId: "suman", weight: 1 },
      { memberId: "jj", weight: 1 },
    ]);
  });

  it("still charges full rent to a resident who was away all month", () => {
    // Rent is equal among permanent residents -- absence does not reduce it.
    const away: Absence[] = [{ memberId: "suman", start: "2026-08-01", end: "2026-08-31" }];
    expect(residentWeights(flat, AUGUST)).toHaveLength(3);
    expect(presentDayWeights(flat, AUGUST, away)).toHaveLength(2);
  });
});

describe("who 'sabne' means", () => {
  const away: Absence[] = [{ memberId: "jj", start: "2026-08-10", end: "2026-08-12" }];

  it("is everyone present that day, not the whole roster", () => {
    expect(everyonePresentOn(flat, "2026-08-11", away).map((m) => m.id)).toEqual([
      "hakkan",
      "suman",
    ]);
    expect(everyonePresentOn(flat, "2026-08-13", away).map((m) => m.id)).toEqual([
      "hakkan",
      "suman",
      "jj",
    ]);
  });

  it("includes guests staying that day", () => {
    const visiting = guest("friend", "2026-08-05", "2026-08-08");
    expect(everyonePresentOn([...flat, visiting], "2026-08-06", []).map((m) => m.id)).toContain(
      "friend",
    );
    expect(everyonePresentOn([...flat, visiting], "2026-08-20", []).map((m) => m.id)).not.toContain(
      "friend",
    );
  });

  it("agrees with wasPresentOn", () => {
    expect(wasPresentOn(jj, "2026-08-11", away)).toBe(false);
    expect(wasPresentOn(jj, "2026-08-13", away)).toBe(true);
  });
});

describe("isAwayOn", () => {
  const away: Absence[] = [
    { memberId: "suman", start: "2026-08-10", end: "2026-08-12" },
    { memberId: "jj", start: "2026-08-20", end: "2026-08-20" },
  ];

  it("is inclusive at both ends", () => {
    expect(isAwayOn("suman", "2026-08-09", away)).toBe(false);
    expect(isAwayOn("suman", "2026-08-10", away)).toBe(true);
    expect(isAwayOn("suman", "2026-08-12", away)).toBe(true);
    expect(isAwayOn("suman", "2026-08-13", away)).toBe(false);
  });

  it("handles a single-day absence", () => {
    expect(isAwayOn("jj", "2026-08-20", away)).toBe(true);
    expect(isAwayOn("jj", "2026-08-21", away)).toBe(false);
  });

  it("does not confuse one member's absence for another's", () => {
    expect(isAwayOn("hakkan", "2026-08-11", away)).toBe(false);
  });

  it("agrees with everyonePresentOn for residents and guests alike", () => {
    // The reason this helper exists: everyonePresentOn cannot ask presentDays,
    // because presentDays returns 0 for guests to keep them off bills -- which
    // would have read as "not here" and dropped every guest from "sabne".
    const visiting = guest("friend", "2026-08-05", "2026-08-25");
    const guestAway: Absence[] = [
      { memberId: "friend", start: "2026-08-11", end: "2026-08-11" },
    ];

    expect(
      everyonePresentOn([...flat, visiting], "2026-08-10", guestAway).map((m) => m.id),
    ).toContain("friend");
    expect(
      everyonePresentOn([...flat, visiting], "2026-08-11", guestAway).map((m) => m.id),
    ).not.toContain("friend");
  });
});
