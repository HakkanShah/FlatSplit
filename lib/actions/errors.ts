/**
 * Turning Postgres errors into something a flatmate can act on.
 *
 * Kept out of the `"use server"` modules because those may only export async
 * functions -- a synchronous export there is a build error.
 */

export type ActionResult<T = void> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: string; readonly field?: string };

/**
 * The two messages a user will actually hit are the month lock and the balance
 * triggers. Everything else passes through unchanged, so a real bug is not
 * disguised as a friendly nudge.
 */
export function humaniseDbError(message: string): string {
  if (/is locked/.test(message)) {
    const match = /([A-Z][a-z]+ \d{4} is locked[^;]*)/.exec(message);
    return match?.[1] ?? message;
  }
  if (/shares sum to|quantities sum to|line totals sum to/.test(message)) {
    return "The per-person amounts do not add up to the total. Nothing was saved.";
  }
  if (/row-level security/.test(message)) {
    return "You do not have permission to do that.";
  }
  if (/duplicate key|unique constraint/.test(message)) {
    return "That already exists.";
  }
  return message;
}
