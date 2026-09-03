"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * Keeps every phone in the flat in step.
 *
 * When one flatmate logs tonight's dinner, the other two should see it without
 * pulling to refresh -- otherwise they log it again, which is exactly the
 * duplicate the app exists to prevent.
 *
 * Deliberately coarse: any relevant change triggers `router.refresh()`, which
 * re-runs the Server Components and re-reads through RLS. It does *not* patch
 * local state from the payload. Realtime delivers a row, not a recomputed
 * balance, and reconstructing totals on the client from a stream of row
 * changes is how you end up with an amount on screen that no query would ever
 * produce.
 */
export function RealtimeRefresh({ householdId }: { readonly householdId: string }) {
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();

    // Batch bursts: confirming one meal writes to three tables, and each write
    // arrives as its own event. Without this the page refreshes three times.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refreshSoon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 350);
    };

    const channel = supabase.channel(`household:${householdId}`);

    for (const table of ["meals", "bills", "payments", "pending_actions"]) {
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          // Realtime applies RLS as well, but filtering here avoids waking
          // every client in every household for an unrelated row.
          filter: `household_id=eq.${householdId}`,
        },
        refreshSoon,
      );
    }

    channel.subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [householdId, router]);

  return null;
}
