import { redirect } from "next/navigation";
import { createClient, getUser } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";

/**
 * Google OAuth only.
 *
 * Not magic links: Supabase's built-in SMTP on the free tier is rate-limited
 * to a handful of messages an hour, which is unusable for a flat where three
 * people sign in on three phones. Google is one tap and costs nothing.
 */
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  if (await getUser()) redirect("/");

  async function signInWithGoogle() {
    "use server";

    const supabase = await createClient();
    const origin = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

    const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next ?? "/")}`,
      },
    });

    if (oauthError) redirect(`/sign-in?error=${encodeURIComponent(oauthError.message)}`);
    if (data.url) redirect(data.url);
  }

  return (
    <main className="flex min-h-dvh flex-col justify-between px-6 pb-10 pt-20">
      <div className="mx-auto w-full max-w-sm">
        <h1 className="text-3xl font-semibold tracking-tight">FlatSplit</h1>
        <p className="mt-3 text-pretty text-muted-foreground">
          Rent, utilities and Paripati, split honestly. Type what you ate and the
          maths takes care of itself.
        </p>

        <dl className="ruled mt-10 rounded-lg border bg-card">
          {[
            ["Rent", "Split equally"],
            ["Utilities", "Split by days you were here"],
            ["Paripati", "Split by what each person ate"],
          ].map(([term, detail]) => (
            <div key={term} className="flex items-baseline justify-between gap-4 px-4 py-3">
              <dt className="text-sm font-medium">{term}</dt>
              <dd className="text-sm text-muted-foreground">{detail}</dd>
            </div>
          ))}
        </dl>

        {error ? (
          <p role="alert" className="mt-6 rounded-md bg-debit-soft px-4 py-3 text-sm text-debit">
            {error}
          </p>
        ) : null}
      </div>

      {/* Primary action in the lower third, reachable one-handed. */}
      <form action={signInWithGoogle} className="mx-auto w-full max-w-sm">
        <Button type="submit" size="lg" className="tap h-12 w-full text-base">
          Continue with Google
        </Button>
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Your flatmates see the ledger. Nobody else does.
        </p>
      </form>
    </main>
  );
}
