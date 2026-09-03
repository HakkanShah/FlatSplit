import { levenshtein, normalise } from "@/lib/money/menu";
import { everyonePresentOn, rosterOn, type Absence, type PresenceMember } from "@/lib/money/presence";
import type { ISODate } from "@/lib/date/civil";

/**
 * Turning names in a sentence into member ids.
 *
 * Deterministic, and deliberately unwilling to guess. The resolution ladder is
 * exact -> case-insensitive -> alias -> conservative fuzzy, and a tie at any
 * rung returns a clarification rather than picking one. Charging the wrong
 * flatmate for someone else's dinner is the single most corrosive thing this
 * app could do, and it would be invisible until the month-end argument.
 *
 * Matching runs against the household roster only -- never against a general
 * vocabulary -- so the search space is three to six names and edit distance
 * stays a safe tool.
 */

export type ResolvableMember = PresenceMember & {
  readonly displayName: string;
  /** Nicknames the flat actually uses. */
  readonly aliases?: readonly string[];
};

export type NameResolution =
  | { readonly kind: "resolved"; readonly memberId: string; readonly matchedOn: "exact" | "alias" | "fuzzy" }
  | { readonly kind: "everyone"; readonly memberIds: readonly string[] }
  | { readonly kind: "ambiguous"; readonly candidates: readonly { id: string; displayName: string }[] }
  | { readonly kind: "unknown"; readonly query: string };

/**
 * Words meaning "all of us".
 *
 * These resolve to everyone *present that day*, not the whole roster -- a
 * flatmate away in his village is not implicitly eating dinner, and defaulting
 * him in would overcharge him silently.
 */
const EVERYONE_WORDS = new Set([
  "sabne",
  "sab",
  "sabhi",
  "sabko",
  "everyone",
  "all",
  "hum sab",
  "humsab",
  "सबने",
  "सब",
  "सबको",
]);

/** Words meaning the speaker. */
const SELF_WORDS = new Set(["me", "mujhe", "main", "mai", "myself", "मुझे", "मैं"]);

export function isEveryoneWord(query: string): boolean {
  return EVERYONE_WORDS.has(normalise(query));
}

export function isSelfWord(query: string): boolean {
  return SELF_WORDS.has(normalise(query));
}

/**
 * Resolve one name against the roster on a given date.
 *
 * `speakerMemberId` lets "mujhe" resolve to whoever is typing.
 */
export function resolveMemberName(
  query: string,
  members: readonly ResolvableMember[],
  options: {
    readonly onDate: ISODate;
    readonly absences: readonly Absence[];
    readonly speakerMemberId?: string | undefined;
  },
): NameResolution {
  const needle = normalise(query);
  if (needle === "") return { kind: "unknown", query };

  if (isEveryoneWord(needle)) {
    return {
      kind: "everyone",
      memberIds: everyonePresentOn(members, options.onDate, options.absences).map((m) => m.id),
    };
  }

  if (isSelfWord(needle) && options.speakerMemberId) {
    return { kind: "resolved", memberId: options.speakerMemberId, matchedOn: "exact" };
  }

  // Only people actually on the roster that day are candidates. A flatmate who
  // moved out in July should not absorb an August dinner.
  const candidates = rosterOn(members, options.onDate) as ResolvableMember[];
  const pool = candidates.length > 0 ? candidates : members;

  const exact = pool.filter((m) => normalise(m.displayName) === needle);
  if (exact.length === 1) {
    return { kind: "resolved", memberId: (exact[0] as ResolvableMember).id, matchedOn: "exact" };
  }
  if (exact.length > 1) return ambiguous(exact);

  const aliased = pool.filter((m) =>
    (m.aliases ?? []).some((a) => normalise(a) === needle),
  );
  if (aliased.length === 1) {
    return { kind: "resolved", memberId: (aliased[0] as ResolvableMember).id, matchedOn: "alias" };
  }
  if (aliased.length > 1) return ambiguous(aliased);

  // Fuzzy, capped at edit distance 2 as the brief specifies. Over a roster of
  // three this catches "Suman"/"Sumon" without ever reaching "Suman"/"JJ".
  const scored = pool
    .map((m) => ({
      member: m,
      distance: Math.min(
        levenshtein(needle, normalise(m.displayName)),
        ...(m.aliases ?? []).map((a) => levenshtein(needle, normalise(a))),
      ),
    }))
    .filter((s) => s.distance <= 2)
    .sort((a, b) => a.distance - b.distance);

  const best = scored[0];
  if (!best) return { kind: "unknown", query };

  const tied = scored.filter((s) => s.distance === best.distance);
  if (tied.length > 1) return ambiguous(tied.map((s) => s.member));

  // A short name is easy to reach by accident: two edits turns "JJ" into
  // almost anything. Require the match to be at least as long as the distance
  // allows for meaningfully.
  if (normalise(best.member.displayName).length <= 3 && best.distance > 1) {
    return { kind: "unknown", query };
  }

  return { kind: "resolved", memberId: best.member.id, matchedOn: "fuzzy" };
}

function ambiguous(members: readonly ResolvableMember[]): NameResolution {
  return {
    kind: "ambiguous",
    candidates: members.map((m) => ({ id: m.id, displayName: m.displayName })),
  };
}

/**
 * Resolve a list of names at once, collecting problems rather than throwing on
 * the first one -- a sentence naming three people should report all three
 * issues, not make the user fix them one at a time.
 */
export type RosterResolution = {
  readonly resolved: ReadonlyMap<string, string>;
  readonly unknown: readonly string[];
  readonly ambiguous: readonly {
    readonly query: string;
    readonly candidates: readonly { id: string; displayName: string }[];
  }[];
  readonly everyoneExpandedTo: readonly string[] | null;
};

export function resolveNames(
  queries: readonly string[],
  members: readonly ResolvableMember[],
  options: {
    readonly onDate: ISODate;
    readonly absences: readonly Absence[];
    readonly speakerMemberId?: string | undefined;
  },
): RosterResolution {
  const resolved = new Map<string, string>();
  const unknown: string[] = [];
  const ambiguousList: RosterResolution["ambiguous"][number][] = [];
  let everyoneExpandedTo: string[] | null = null;

  for (const query of queries) {
    const result = resolveMemberName(query, members, options);

    switch (result.kind) {
      case "resolved":
        resolved.set(query, result.memberId);
        break;
      case "everyone":
        everyoneExpandedTo = [...result.memberIds];
        break;
      case "ambiguous":
        ambiguousList.push({ query, candidates: result.candidates });
        break;
      case "unknown":
        unknown.push(query);
        break;
    }
  }

  return { resolved, unknown, ambiguous: ambiguousList, everyoneExpandedTo };
}
