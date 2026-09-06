import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";

/**
 * First-run instructions.
 *
 * Shown instead of a stack trace when the Supabase variables are missing --
 * which, on a fresh clone, is the very first thing that happens. The one
 * screen a new developer is guaranteed to see should tell them what to do.
 */
export default function SetupPage() {
  if (isSupabaseConfigured()) redirect("/");

  return (
    <main className="mx-auto w-full max-w-md px-6 pb-16 pt-16">
      <h1 className="text-2xl font-semibold tracking-tight">Almost there</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        FlatSplit needs a Supabase project before it can store anything. This takes about
        five minutes and costs nothing.
      </p>

      <ol className="mt-8 space-y-5">
        <Step n={1} title="Create a free Supabase project">
          At <Code>supabase.com</Code>. Then copy the URL and the anon key from Project
          Settings → API.
        </Step>

        <Step n={2} title="Fill in .env.local">
          <pre className="num mt-2 overflow-x-auto rounded-md border bg-card px-3 py-2 text-xs leading-relaxed">
            {`cp .env.example .env.local

NEXT_PUBLIC_SUPABASE_URL=https://….supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=…`}
          </pre>
        </Step>

        <Step n={3} title="Push the schema">
          <pre className="num mt-2 overflow-x-auto rounded-md border bg-card px-3 py-2 text-xs leading-relaxed">
            {`npx supabase link --project-ref YOUR-REF
npx supabase db push`}
          </pre>
        </Step>

        <Step n={4} title="Switch off email confirmation">
          Authentication → Sign In / Providers → Email, and untick{" "}
          <strong>Confirm email</strong>. Sign-in is email and password; the free
          tier&rsquo;s built-in mailer only sends a couple of messages an hour, so
          leaving confirmation on means nobody can finish signing up. (You can also
          confirm a person by hand under Authentication → Users.)
        </Step>

        <Step n={5} title="Restart the dev server">
          Environment variables are read at startup.
        </Step>
      </ol>

      <p className="mt-8 rounded-md border bg-card px-4 py-3 text-sm text-muted-foreground">
        The AI keys are optional. Without them everything still works — every AI action
        has a form equivalent, and an unreachable model just opens the form.
      </p>
    </main>
  );
}

function Step({
  n,
  title,
  children,
}: {
  readonly n: number;
  readonly title: string;
  readonly children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="num flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-medium">{title}</h2>
        <div className="mt-1 text-sm text-muted-foreground">{children}</div>
      </div>
    </li>
  );
}

function Code({ children }: { readonly children: React.ReactNode }) {
  return <code className="num rounded bg-muted px-1 py-0.5 text-xs">{children}</code>;
}
