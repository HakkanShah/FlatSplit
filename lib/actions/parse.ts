"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireContext, toPresenceAbsences } from "@/lib/data/context";
import { getMenuWithPrices } from "@/lib/data/menu";
import { parseUtterance } from "@/lib/ai/parse";
import { buildDraft, type Draft, type DraftContext } from "@/lib/ai/draft";
import { runReport, type ReportAnswer } from "@/lib/ai/reports";
import { todayIST, monthKey } from "@/lib/date/ist";
import { humaniseDbError, type ActionResult } from "./errors";
import type { ResolvableMember } from "@/lib/ai/resolve";
import { DEMO_READONLY_MESSAGE, isDemoMode } from "@/lib/demo/mode";

/**
 * The AI entry point.
 *
 * utterance
 *   -> parseUtterance (the only model call)
 *   -> buildDraft     (deterministic: resolve, validate, price, split)
 *   -> pending_actions row
 *   -> the user taps Confirm
 *   -> apply_pending_action applies it in one transaction
 *
 * Nothing is written to a domain table on this path. The draft is staged, a
 * human reads it, and only then does anything happen.
 */

export type ParseOutcome =
  | { readonly kind: "draft"; readonly actionId: string; readonly draft: Draft }
  | { readonly kind: "answer"; readonly answer: ReportAnswer }
  | { readonly kind: "clarification"; readonly question: string; readonly missing: readonly string[] }
  /** The model is unreachable or unconfigured. The UI opens the form. */
  | { readonly kind: "fallback"; readonly message: string; readonly utterance: string };

/** Everything `buildDraft` needs, gathered in one pass. */
async function loadDraftContext(): Promise<{
  context: DraftContext;
  memberNames: string[];
  menuNames: string[];
  vendorNames: string[];
  speakerName: string;
}> {
  const household = await requireContext();
  const supabase = await createClient();
  const today = todayIST();

  const [menu, recentMeals, lockedMonths] = await Promise.all([
    getMenuWithPrices(household.householdId),
    supabase
      .from("meals")
      .select("id, meal_date, meal_type, vendor_id")
      .eq("household_id", household.householdId)
      .eq("status", "confirmed")
      // Duplicate detection only ever looks at the recent past; an order from
      // March is not a duplicate of tonight's.
      .gte("meal_date", monthKey(today))
      .limit(200),
    supabase
      .from("monthly_statements")
      .select("month")
      .eq("household_id", household.householdId)
      .not("locked_at", "is", null),
  ]);

  if (recentMeals.error) throw recentMeals.error;
  if (lockedMonths.error) throw lockedMonths.error;

  const members: ResolvableMember[] = household.members.map((m) => ({
    id: m.id,
    displayName: m.displayName,
    isResident: m.isResident,
    joinedOn: m.joinedOn,
    leftOn: m.leftOn,
  }));

  return {
    context: {
      householdId: household.householdId,
      members,
      memberNames: new Map(members.map((m) => [m.id, m.displayName])),
      absences: toPresenceAbsences(household.absences),
      menu,
      vendors: household.vendors,
      today,
      speakerMemberId: household.me.id,
      existingMeals: (recentMeals.data ?? []).map((m) => ({
        id: m.id,
        mealDate: m.meal_date,
        mealType: m.meal_type,
        vendorId: m.vendor_id,
      })),
      lockedMonths: (lockedMonths.data ?? []).map((s) => s.month),
    },
    memberNames: members.map((m) => m.displayName),
    menuNames: menu.map((i) => i.name),
    vendorNames: household.vendors.map((v) => v.name),
    speakerName: household.me.displayName,
  };
}

/** Append one turn to the transcript. Never blocks the user's entry. */
async function record(
  householdId: string,
  memberId: string | null,
  role: "user" | "assistant",
  body: string,
  kind: string,
  payload: unknown = null,
  pendingActionId: string | null = null,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("assistant_messages").insert({
    household_id: householdId,
    member_id: memberId,
    role,
    body,
    kind,
    payload: payload as never,
    pending_action_id: pendingActionId,
  });

  // A transcript that fails to write is a nuisance, not a reason to lose the
  // entry the user just made.
  if (error) console.error("assistant_messages insert failed", error.message);
}

export async function parseAndStage(utterance: string): Promise<ActionResult<ParseOutcome>> {
  const trimmed = utterance.trim();
  if (trimmed === "") return { ok: false, error: "Say something first." };

  const household = await requireContext();
  await record(household.householdId, household.me.id, "user", trimmed, "utterance");
  const loaded = await loadDraftContext();

  const parsed = await parseUtterance(trimmed, {
    memberNames: loaded.memberNames,
    menuItemNames: loaded.menuNames,
    vendorNames: loaded.vendorNames,
    today: loaded.context.today,
    speakerName: loaded.speakerName,
  });

  if (!parsed.ok) {
    // Every AI action has a form equivalent, so an outage degrades to the form
    // rather than to an error.
    await record(household.householdId, null, "assistant", parsed.message, "fallback");
    return {
      ok: true,
      data: { kind: "fallback", message: parsed.message, utterance: trimmed },
    };
  }

  // Read-only questions run immediately. They write nothing, and the set of
  // answerable questions is a fixed enum -- the model never writes SQL.
  if (parsed.toolName === "ask_question") {
    const answer = await runReport(parsed.payload, loaded.context, household.householdId);
    await record(household.householdId, null, "assistant", answer.headline, "answer", answer);
    return { ok: true, data: { kind: "answer", answer } };
  }

  const draft = buildDraft(parsed.toolName, parsed.payload, loaded.context);

  if (draft.preview.kind === "clarification") {
    const question = draft.preview.question ?? draft.summary;
    await record(household.householdId, null, "assistant", question, "clarification");
    return {
      ok: true,
      data: {
        kind: "clarification",
        question: draft.preview.question ?? draft.summary,
        missing: (draft.preview["missing"] as string[] | undefined) ?? [],
      },
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("pending_actions")
    .insert({
      household_id: household.householdId,
      created_by: household.me.profileId,
      raw_input: trimmed,
      tool_name: parsed.toolName,
      parsed_payload: parsed.payload as never,
      // The preview carries the payload the RPC will be handed, so Confirm
      // applies exactly what was displayed -- not a recomputation that might
      // differ from what the user agreed to.
      //
      // `raw_input` goes *inside* the payload, not merely alongside it:
      // `apply_pending_action` passes `preview -> 'payload'` straight to
      // create_meal, which reads `raw_input` from that object. Setting it only
      // at the preview's top level looked right and silently wrote a null --
      // losing the one thing needed to work out why a draft came out wrong.
      preview: {
        ...draft.preview,
        payload: draft.payload ? { ...draft.payload, raw_input: trimmed } : null,
        raw_input: trimmed,
      } as never,
      warnings: draft.warnings as never,
      idempotency_key: randomUUID(),
    })
    .select("id")
    .single();

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  await record(
    household.householdId,
    null,
    "assistant",
    draft.summary,
    "draft",
    { title: draft.title, ...draft.preview },
    data.id,
  );

  return { ok: true, data: { kind: "draft", actionId: data.id, draft } };
}

/** Apply a staged draft. Idempotent -- a double tap returns the same entity. */
export async function confirmPendingAction(
  actionId: string,
): Promise<ActionResult<{ entityId: string }>> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const supabase = await createClient();

  const { data, error } = await supabase.rpc("apply_pending_action", {
    p_action_id: actionId,
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: { entityId: data as unknown as string } };
}

export async function rejectPendingAction(actionId: string): Promise<ActionResult> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const supabase = await createClient();
  const { error } = await supabase
    .from("pending_actions")
    .update({ status: "rejected" })
    .eq("id", actionId);

  if (error) return { ok: false, error: humaniseDbError(error.message) };
  return { ok: true, data: undefined };
}
