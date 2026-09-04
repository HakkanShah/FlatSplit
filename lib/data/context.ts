import { cache } from "react";
import { createClient, getUser } from "@/lib/supabase/server";
import { toAbsence, toMember, toMenuItem, type AbsenceRow, type MemberRow, type MenuItemRow } from "@/lib/supabase/rows";
import type { PresenceMember } from "@/lib/money/presence";
import type { ISODate } from "@/lib/date/civil";
import { isDemoMode } from "@/lib/demo/mode";
import { demoContext } from "@/lib/demo/reads";

/**
 * The household context every screen needs: who you are, who lives here, what
 * is on the menu, and who was away.
 *
 * Wrapped in React's `cache` so a page that renders several components all
 * needing the roster issues one round trip per request rather than one per
 * component.
 */

export type HouseholdContext = {
  readonly householdId: string;
  readonly householdName: string;
  readonly inviteCode: string;
  readonly timezone: string;
  /** The signed-in user's own member row. */
  readonly me: MemberRow;
  readonly members: readonly MemberRow[];
  readonly absences: readonly AbsenceRow[];
  readonly menuItems: readonly MenuItemRow[];
  readonly vendors: readonly { id: string; name: string }[];
};

/** Signals the caller should redirect to onboarding rather than render. */
export class NoHouseholdError extends Error {
  constructor() {
    super("the signed-in user does not belong to a household yet");
    this.name = "NoHouseholdError";
  }
}

export const loadContext = cache(async (): Promise<HouseholdContext | null> => {
  // Demo mode short-circuits before any Supabase client is constructed, so the
  // app runs with no project configured at all.
  if (isDemoMode()) return demoContext();

  const user = await getUser();
  if (!user) return null;

  const supabase = await createClient();

  // RLS already restricts this to households the user belongs to, so there is
  // no user-supplied id to validate here -- the policy is the filter.
  const { data: membership, error: membershipError } = await supabase
    .from("members")
    .select("household_id")
    .eq("profile_id", user.id)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (membershipError) throw membershipError;
  if (!membership) return null;

  const householdId = membership.household_id;

  const [household, members, absences, menuItems, vendors] = await Promise.all([
    supabase
      .from("households")
      .select("id, name, invite_code, timezone")
      .eq("id", householdId)
      .single(),
    supabase
      .from("members")
      .select(
        "id, household_id, profile_id, display_name, is_resident, role, joined_on, left_on, is_active",
      )
      .eq("household_id", householdId)
      .eq("is_active", true)
      .order("is_resident", { ascending: false })
      .order("display_name"),
    supabase
      .from("absences")
      .select("id, member_id, start_date, end_date, note")
      .eq("household_id", householdId),
    supabase
      .from("menu_items")
      .select("id, vendor_id, name, unit_label, allows_fractional, aliases, is_active")
      .eq("household_id", householdId)
      .eq("is_active", true)
      .order("name"),
    supabase
      .from("vendors")
      .select("id, name")
      .eq("household_id", householdId)
      .eq("is_active", true)
      .order("name"),
  ]);

  if (household.error) throw household.error;
  if (members.error) throw members.error;
  if (absences.error) throw absences.error;
  if (menuItems.error) throw menuItems.error;
  if (vendors.error) throw vendors.error;

  const mapped = members.data.map(toMember);
  const me = mapped.find((m) => m.profileId === user.id);
  if (!me) return null;

  return {
    householdId,
    householdName: household.data.name,
    inviteCode: household.data.invite_code,
    timezone: household.data.timezone,
    me,
    members: mapped,
    absences: absences.data.map(toAbsence),
    menuItems: menuItems.data.map(toMenuItem),
    vendors: vendors.data,
  };
});

/** Throws rather than returning null -- for pages that cannot render without one. */
export async function requireContext(): Promise<HouseholdContext> {
  const context = await loadContext();
  if (!context) throw new NoHouseholdError();
  return context;
}

/** Adapt the roster to the shape the money engine expects. */
export function toPresenceMembers(members: readonly MemberRow[]): PresenceMember[] {
  return members.map((m) => ({
    id: m.id,
    isResident: m.isResident,
    joinedOn: m.joinedOn,
    leftOn: m.leftOn,
  }));
}

export function toPresenceAbsences(
  absences: readonly AbsenceRow[],
): { memberId: string; start: ISODate; end: ISODate }[] {
  return absences.map((a) => ({ memberId: a.memberId, start: a.start, end: a.end }));
}

export function memberName(members: readonly MemberRow[], memberId: string): string {
  return members.find((m) => m.id === memberId)?.displayName ?? "Unknown";
}
