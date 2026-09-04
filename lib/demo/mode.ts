/**
 * Demo mode: the real screens, real components, fixture data, no backend.
 *
 * This exists so the interface can be reviewed on a phone without a Supabase
 * project and without seeding a month of meals -- and, just as usefully, so a
 * design change can be looked at against realistic data rather than against
 * whatever happens to be in a dev database.
 *
 * Two rules keep it from rotting into a parallel implementation:
 *
 *   1. It is an **early return in the read path only**. Pages, components,
 *      layout and the money engine are untouched, so what you see is the real
 *      interface rendering real computed amounts -- not a mock of it.
 *   2. It is **read-only**. Every write action refuses in demo mode rather
 *      than pretending to succeed, so nothing can look like it saved when
 *      there is nowhere to save it to.
 *
 * Off unless `NEXT_PUBLIC_DEMO_MODE=1`. The flag is `NEXT_PUBLIC_` because the
 * banner needs it in the browser too; it gates nothing sensitive, since demo
 * mode strictly removes access to real data.
 */
export function isDemoMode(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_MODE === "1";
}

/** The message every write action returns while in demo mode. */
export const DEMO_READONLY_MESSAGE =
  "This is the demo. Nothing is saved -- connect Supabase to log real entries.";
