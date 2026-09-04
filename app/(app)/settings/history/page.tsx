import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireContext } from "@/lib/data/context";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { isDemoMode } from "@/lib/demo/mode";
import { demoAuditLog } from "@/lib/demo/fixtures";

/**
 * The audit log.
 *
 * Every confirmed write, every void, every month lock, with who did it and
 * where it came from. It exists because the thing that makes a shared ledger
 * work is not that it is always right -- it is that when it is wrong, anyone
 * can see what happened without taking somebody's word for it.
 *
 * Append-only at the database level: rules on the table turn UPDATE and DELETE
 * into no-ops, so this page is showing a record nobody can have quietly
 * edited afterwards.
 */

const ACTION_LABELS: Record<string, string> = {
  create_meal: "logged a meal",
  replace_meal: "corrected a meal",
  void_meal: "voided a meal",
  create_bill: "added a bill",
  void_bill: "voided a bill",
  create_payment: "recorded a payment",
  lock_month: "locked a month",
  unlock_month: "reopened a month",
  create_household: "created the flat",
  join_household: "joined the flat",
};

export default async function HistoryPage() {
  const context = await requireContext();
  const data = isDemoMode() ? demoAuditLog() : await loadAuditLog(context.householdId);

  const nameOf = (profileId: string | null) =>
    context.members.find((m) => m.profileId === profileId)?.displayName ?? "Someone";

  return (
    <div className="px-4 pb-24 pt-5">
      <Link
        href="/settings"
        className="tap -ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        Settings
      </Link>

      <h1 className="mb-1 mt-3 text-xl font-semibold tracking-tight">History</h1>
      <p className="mb-5 text-sm text-muted-foreground">
        Everything that has changed the ledger. Nothing here can be edited or removed.
      </p>

      {(data ?? []).length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          Nothing has happened yet.
        </p>
      ) : (
        <ul className="ruled rounded-lg border bg-card">
          {(data ?? []).map((entry) => {
            const when = new Date(entry.created_at);

            return (
              <li key={entry.id} className="flex items-baseline justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm">
                    <span className="font-medium">{nameOf(entry.actor_profile_id)}</span>{" "}
                    {ACTION_LABELS[entry.action] ?? entry.action.replace(/_/g, " ")}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {/* Rendered in the household timezone, not the reader's. */}
                    {when.toLocaleString("en-IN", {
                      timeZone: context.timezone,
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                    {reasonOf(entry.after) ? ` · ${reasonOf(entry.after)}` : ""}
                  </p>
                </div>

                <span
                  className={cn(
                    "shrink-0 rounded px-1.5 py-0.5 text-[0.6875rem]",
                    entry.source === "ai"
                      ? "bg-accent text-accent-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                  title={
                    entry.source === "ai"
                      ? "Started from a spoken or typed sentence. A person still confirmed it."
                      : undefined
                  }
                >
                  {entry.source}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Voids and unlocks carry a reason; surfacing it is most of the value here. */
function reasonOf(after: unknown): string | null {
  if (after === null || typeof after !== "object") return null;
  const reason = (after as { reason?: unknown }).reason;
  return typeof reason === "string" && reason.trim() !== "" ? reason : null;
}

/** The append-only trail, newest first. */
async function loadAuditLog(householdId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("audit_log")
    .select("id, actor_profile_id, action, entity_type, entity_id, after, source, created_at")
    .eq("household_id", householdId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) throw error;
  return data ?? [];
}
