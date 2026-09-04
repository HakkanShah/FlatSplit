"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/data/context";
import { buildStatement } from "@/lib/data/statement";
import { humaniseDbError, type ActionResult } from "./errors";
import { isISODate } from "@/lib/date/civil";
import { monthKey } from "@/lib/date/ist";
import { DEMO_READONLY_MESSAGE, isDemoMode } from "@/lib/demo/mode";

/**
 * Locking and unlocking a month.
 *
 * Locking snapshots the entire computation into `monthly_statements.snapshot`
 * first, then freezes writes. The snapshot is what makes the statement
 * reproducible later: even if a meal is voided or a price corrected next
 * month, the numbers everyone settled against remain readable exactly as they
 * were.
 *
 * `bigint` has no JSON representation, so amounts are serialised as decimal
 * strings on the way into jsonb and parsed back with `toPaise` on the way out.
 */

function serialise(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(serialise);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, serialise(v)]),
    );
  }
  return value;
}

export async function lockMonth(month: string): Promise<ActionResult> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  if (!isISODate(month)) return { ok: false, error: "That is not a month." };

  const context = await requireContext();
  if (context.me.role !== "admin") {
    return { ok: false, error: "Only an admin can lock a month." };
  }

  const statement = await buildStatement(
    context.householdId,
    context.members.map((m) => ({ id: m.id, displayName: m.displayName })),
    month,
  );

  // Refuse to freeze a month whose ledger does not balance. Locking it would
  // enshrine the error and make it harder to fix.
  if (statement.imbalancePaise !== null) {
    return {
      ok: false,
      error: "This month does not balance, so it cannot be locked. Fix the entries first.",
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("lock_month", {
    p_household_id: context.householdId,
    p_month: monthKey(month),
    p_snapshot: serialise(statement) as never,
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function unlockMonth(month: string, reason: string): Promise<ActionResult> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  if (!isISODate(month)) return { ok: false, error: "That is not a month." };
  if (reason.trim() === "") {
    return { ok: false, error: "Say why this month is being reopened." };
  }

  const context = await requireContext();
  if (context.me.role !== "admin") {
    return { ok: false, error: "Only an admin can unlock a month." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("unlock_month", {
    p_household_id: context.householdId,
    p_month: monthKey(month),
    p_reason: reason.trim(),
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}
