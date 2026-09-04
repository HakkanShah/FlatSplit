import { isDemoMode } from "@/lib/demo/mode";
import { PaletteSwitcher } from "./palette-switcher";

/**
 * A standing reminder that nothing here is real, and -- while the look is
 * still being decided -- the control for switching identity colour.
 *
 * Deliberately plain and always visible rather than a dismissible toast: the
 * screen is showing convincing rupee amounts, and someone picking up the phone
 * mid-review should never have to wonder whether they are looking at the
 * flat's actual ledger.
 */
export function DemoBanner() {
  if (!isDemoMode()) return null;

  return (
    <div className="border-b border-warn/30 bg-warn-soft">
      <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-1.5">
        <p className="text-[0.6875rem] leading-tight text-warn">
          <span className="font-semibold">Demo</span> · nothing is saved
        </p>
        <PaletteSwitcher />
      </div>
    </div>
  );
}
