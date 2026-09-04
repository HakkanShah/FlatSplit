"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/data/context";
import { absenceInput, memberInput, menuItemInput } from "@/lib/validation/entries";
import { rupeesToPaise } from "@/lib/money/paise";
import { humaniseDbError, type ActionResult } from "./errors";
import { DEMO_READONLY_MESSAGE, isDemoMode } from "@/lib/demo/mode";

/**
 * Settings writes: people, absences, and the menu.
 *
 * These are plain table writes rather than RPCs -- none of them spans more
 * than one row, so there is nothing for a transaction to protect. RLS and the
 * month-lock triggers still apply.
 */

export async function addMember(raw: unknown): Promise<ActionResult<{ memberId: string }>> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const parsed = memberInput.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "not a valid person" };
  }

  const context = await requireContext();
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("members")
    .insert({
      household_id: context.householdId,
      display_name: parsed.data.displayName,
      is_resident: parsed.data.isResident,
      joined_on: parsed.data.joinedOn,
      left_on: parsed.data.leftOn,
    })
    .select("id")
    .single();

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: { memberId: data.id } };
}

export async function addAbsence(raw: unknown): Promise<ActionResult> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const parsed = absenceInput.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "not a valid absence" };
  }

  const context = await requireContext();
  const supabase = await createClient();

  const { error } = await supabase.from("absences").insert({
    household_id: context.householdId,
    member_id: parsed.data.memberId,
    start_date: parsed.data.startDate,
    end_date: parsed.data.endDate,
    note: parsed.data.note,
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function removeAbsence(absenceId: string): Promise<ActionResult> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const supabase = await createClient();
  const { error } = await supabase.from("absences").delete().eq("id", absenceId);

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function addMenuItem(raw: unknown): Promise<ActionResult> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const parsed = menuItemInput.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "not a valid item" };
  }

  const context = await requireContext();
  const supabase = await createClient();
  const input = parsed.data;

  const { data: item, error: itemError } = await supabase
    .from("menu_items")
    .insert({
      household_id: context.householdId,
      vendor_id: input.vendorId,
      name: input.name,
      unit_label: input.unitLabel,
      allows_fractional: input.allowsFractional,
      aliases: input.aliases,
    })
    .select("id")
    .single();

  if (itemError) return { ok: false, error: humaniseDbError(itemError.message) };

  const { error: priceError } = await supabase.from("menu_prices").insert({
    menu_item_id: item.id,
    unit_price_paise: Number(rupeesToPaise(input.price)),
    effective_from: input.effectiveFrom,
  });

  if (priceError) return { ok: false, error: humaniseDbError(priceError.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

/**
 * Change an item's price from a date onwards.
 *
 * The current open-ended price is closed off the day before the new one starts,
 * because two prices may never cover the same day -- the exclusion constraint
 * would reject the insert otherwise, and rightly so.
 */
export async function changeMenuPrice(
  menuItemId: string,
  price: string,
  effectiveFrom: string,
): Promise<ActionResult> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const supabase = await createClient();

  const { data: open, error: openError } = await supabase
    .from("menu_prices")
    .select("id, effective_from")
    .eq("menu_item_id", menuItemId)
    .is("effective_to", null)
    .maybeSingle();

  if (openError) return { ok: false, error: humaniseDbError(openError.message) };

  if (open) {
    if (open.effective_from >= effectiveFrom) {
      return {
        ok: false,
        error: "The new price must start after the current one did.",
      };
    }

    const dayBefore = new Date(`${effectiveFrom}T00:00:00Z`);
    dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);

    const { error: closeError } = await supabase
      .from("menu_prices")
      .update({ effective_to: dayBefore.toISOString().slice(0, 10) })
      .eq("id", open.id);

    if (closeError) return { ok: false, error: humaniseDbError(closeError.message) };
  }

  const { error } = await supabase.from("menu_prices").insert({
    menu_item_id: menuItemId,
    unit_price_paise: Number(rupeesToPaise(price)),
    effective_from: effectiveFrom,
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function addVendor(name: string, phone: string | null): Promise<ActionResult> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const trimmed = name.trim();
  if (trimmed === "") return { ok: false, error: "A vendor needs a name." };

  const context = await requireContext();
  const supabase = await createClient();

  const { error } = await supabase.from("vendors").insert({
    household_id: context.householdId,
    name: trimmed,
    phone: phone?.trim() || null,
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}
