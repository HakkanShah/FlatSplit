import { describe, expect, it } from "vitest";
import { resolveMemberName, resolveNames, type ResolvableMember } from "./resolve";
import type { Absence } from "@/lib/money/presence";

const hakkan: ResolvableMember = {
  id: "m-hakkan",
  displayName: "Hakkan",
  isResident: true,
  joinedOn: "2024-01-01",
  leftOn: null,
};
const suman: ResolvableMember = {
  id: "m-suman",
  displayName: "Suman",
  isResident: true,
  joinedOn: "2024-01-01",
  leftOn: null,
  aliases: ["Sumu"],
};
const jj: ResolvableMember = {
  id: "m-jj",
  displayName: "JJ",
  isResident: true,
  joinedOn: "2024-01-01",
  leftOn: null,
};

const flat = [hakkan, suman, jj];
const on = { onDate: "2026-08-12", absences: [] as Absence[] };

describe("resolveMemberName", () => {
  it("matches exactly, ignoring case", () => {
    expect(resolveMemberName("Suman", flat, on)).toMatchObject({
      kind: "resolved",
      memberId: "m-suman",
      matchedOn: "exact",
    });
    expect(resolveMemberName("suman", flat, on)).toMatchObject({ memberId: "m-suman" });
    expect(resolveMemberName("  JJ ", flat, on)).toMatchObject({ memberId: "m-jj" });
  });

  it("matches a nickname", () => {
    expect(resolveMemberName("Sumu", flat, on)).toMatchObject({
      kind: "resolved",
      memberId: "m-suman",
      matchedOn: "alias",
    });
  });

  it("tolerates a misspelling", () => {
    expect(resolveMemberName("Sumon", flat, on)).toMatchObject({
      kind: "resolved",
      memberId: "m-suman",
      matchedOn: "fuzzy",
    });
    expect(resolveMemberName("Hakan", flat, on)).toMatchObject({ memberId: "m-hakkan" });
  });

  it("does not reach from a two-letter name to a stranger", () => {
    // "JJ" is two edits from a great many strings. Allowing distance 2 on a
    // name this short would silently charge JJ for other people's dinners.
    expect(resolveMemberName("Raj", flat, on).kind).toBe("unknown");
  });

  it("returns unknown for someone not in the flat", () => {
    const result = resolveMemberName("Priyanka", flat, on);
    expect(result.kind).toBe("unknown");
    // The caller offers "add as guest" -- it must not invent a member.
    if (result.kind === "unknown") expect(result.query).toBe("Priyanka");
  });

  it("reports ambiguity instead of choosing", () => {
    const twins: ResolvableMember[] = [
      { ...hakkan, id: "a", displayName: "Sam" },
      { ...suman, id: "b", displayName: "Sam", aliases: [] },
    ];
    const result = resolveMemberName("Sam", twins, on);
    expect(result.kind).toBe("ambiguous");
    if (result.kind === "ambiguous") expect(result.candidates).toHaveLength(2);
  });

  it("resolves the speaker from 'mujhe'", () => {
    expect(
      resolveMemberName("mujhe", flat, { ...on, speakerMemberId: "m-hakkan" }),
    ).toMatchObject({ kind: "resolved", memberId: "m-hakkan" });
  });

  it("only considers people on the roster that day", () => {
    const departed: ResolvableMember = {
      id: "m-old",
      displayName: "Ravi",
      isResident: true,
      joinedOn: "2024-01-01",
      leftOn: "2026-07-31",
    };
    expect(resolveMemberName("Ravi", [...flat, departed], on).kind).toBe("unknown");
    expect(
      resolveMemberName("Ravi", [...flat, departed], { ...on, onDate: "2026-07-15" }),
    ).toMatchObject({ kind: "resolved", memberId: "m-old" });
  });
});

describe("'sabne' means everyone present, not the whole roster", () => {
  const away: Absence[] = [{ memberId: "m-jj", start: "2026-08-10", end: "2026-08-14" }];

  it("expands to the people who were actually here", () => {
    const result = resolveMemberName("sabne", flat, { onDate: "2026-08-12", absences: away });
    expect(result.kind).toBe("everyone");
    if (result.kind === "everyone") {
      expect([...result.memberIds].sort()).toEqual(["m-hakkan", "m-suman"]);
    }
  });

  it("includes everyone once they are back", () => {
    const result = resolveMemberName("sabne", flat, { onDate: "2026-08-16", absences: away });
    if (result.kind === "everyone") {
      expect([...result.memberIds].sort()).toEqual(["m-hakkan", "m-jj", "m-suman"]);
    }
  });

  it("recognises the other ways people say it", () => {
    for (const word of ["sab", "sabhi", "everyone", "सबने"]) {
      expect(resolveMemberName(word, flat, on).kind).toBe("everyone");
    }
  });

  it("includes a guest staying that day", () => {
    const guest: ResolvableMember = {
      id: "m-guest",
      displayName: "Rahul",
      isResident: false,
      joinedOn: "2026-08-10",
      leftOn: "2026-08-14",
    };
    const result = resolveMemberName("sabne", [...flat, guest], on);
    if (result.kind === "everyone") expect(result.memberIds).toContain("m-guest");
  });
});

describe("resolveNames", () => {
  it("collects every problem in one pass", () => {
    const result = resolveNames(["Suman", "Priyanka", "JJ"], flat, on);

    expect(result.resolved.get("Suman")).toBe("m-suman");
    expect(result.resolved.get("JJ")).toBe("m-jj");
    // Reported so the flow can offer "add as guest" for the one it did not know,
    // without discarding the two it did.
    expect(result.unknown).toEqual(["Priyanka"]);
  });

  it("reports the expansion of everyone alongside named people", () => {
    const result = resolveNames(["sabne"], flat, on);
    expect(result.everyoneExpandedTo).toHaveLength(3);
  });
});
