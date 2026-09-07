import { redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { CredentialsForm } from "@/components/auth/credentials-form";

/**
 * Email and password.
 *
 * No OAuth: a three-person flat should not need a Google Cloud project kept
 * alive to log a dinner. No magic links either -- Supabase's built-in mailer
 * on the free tier is rate-limited to a couple of messages an hour, so a
 * sign-in that depends on email arriving is a sign-in that fails at dinner
 * time.
 */
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  if (await getUser()) redirect("/");

  // Only ever a path within this app; anything else would be an open redirect
  // handing a fresh session to whatever host the query string named.
  const safeNext = next?.startsWith("/") && !next.startsWith("//") ? next : "/";

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6 py-12">
      <header className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">FlatSplit</h1>
        <p className="mt-2 text-pretty text-sm text-muted-foreground">
          Rent, utilities and Paripati, split honestly. Type what you ate and the
          maths takes care of itself.
        </p>
      </header>

      {/* The confirmation callback redirects here with a reason when a link
          has expired, been used already, or was opened in another browser. */}
      {error ? (
        <p role="alert" className="panel-debit mb-5 px-4 py-3 text-sm text-debit">
          {error}
        </p>
      ) : null}

      <CredentialsForm next={safeNext} />
    </main>
  );
}
