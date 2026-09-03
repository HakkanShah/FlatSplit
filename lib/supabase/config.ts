/**
 * Is the app configured to talk to Supabase at all?
 *
 * Checked before any page tries to build a client, so a fresh clone shows
 * setup instructions rather than a stack trace about a missing variable. The
 * literal `process.env.X` reads matter: Next inlines `NEXT_PUBLIC_*` at build
 * time only when it can see the property access, so an indexed lookup would
 * always come back undefined in the browser.
 */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}
