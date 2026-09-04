import { redirect } from "next/navigation";
import { loadContext } from "@/lib/data/context";
import { BottomNav } from "@/components/shell/bottom-nav";
import { RealtimeRefresh } from "@/components/shell/realtime-refresh";
import { DemoBanner } from "@/components/shell/demo-banner";
import { isDemoMode } from "@/lib/demo/mode";

/**
 * The signed-in shell.
 *
 * Every page under this layout can assume a household exists; anyone without
 * one is sent to onboarding here rather than each page handling the empty case.
 */
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const context = await loadContext();
  if (!context) redirect("/onboarding");

  return (
    <div className="flex min-h-dvh flex-col">
      <DemoBanner />
      {/* Realtime needs a live Supabase connection; the demo has none. */}
      {isDemoMode() ? null : <RealtimeRefresh householdId={context.householdId} />}
      <div className="mx-auto w-full max-w-lg flex-1 pb-6">{children}</div>
      <BottomNav />
    </div>
  );
}

/**
 * Every screen here is per-user and reads the session cookie, so none of them
 * may be prerendered into a shared static shell -- that would serve one
 * flatmate's ledger to another. Declared explicitly rather than relying on
 * `cookies()` to opt the route out for us.
 */
export const dynamic = "force-dynamic";
