import { isDemoMode } from "@/lib/demo/mode";

/**
 * A standing reminder that nothing here is real.
 *
 * Deliberately plain and always visible rather than a dismissible toast: the
 * whole screen is showing convincing rupee amounts, and someone picking up the
 * phone mid-review should never have to wonder whether they are looking at the
 * flat's actual ledger.
 */
export function DemoBanner() {
  if (!isDemoMode()) return null;

  return (
    <div className="border-b border-warn/30 bg-warn-soft px-4 py-1.5 text-center">
      <p className="text-[0.6875rem] leading-tight text-warn">
        <span className="font-semibold">Demo</span> · sample data, nothing is saved
      </p>
    </div>
  );
}
