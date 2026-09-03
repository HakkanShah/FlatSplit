import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient, getUser } from "@/lib/supabase/server";
import { loadContext } from "@/lib/data/context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * First run: start a household, or join one with an invite code.
 *
 * Both go through `security definer` RPCs, because creating the household and
 * the membership has to happen together -- membership is what grants access, so
 * a household created without one would be immediately invisible to its own
 * creator.
 */
export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  const user = await getUser();
  if (!user) redirect("/sign-in");
  if (await loadContext()) redirect("/");

  const suggestedName =
    (user.user_metadata["full_name"] as string | undefined)?.split(" ")[0] ??
    user.email?.split("@")[0] ??
    "";

  async function createHousehold(formData: FormData) {
    "use server";

    const supabase = await createClient();
    const { error: rpcError } = await supabase.rpc("create_household", {
      p_name: String(formData.get("household") ?? "").trim() || "My flat",
      p_display_name: String(formData.get("display_name") ?? "").trim(),
    });

    if (rpcError) redirect(`/onboarding?error=${encodeURIComponent(rpcError.message)}`);
    revalidatePath("/", "layout");
    redirect("/settings?welcome=1");
  }

  async function joinHousehold(formData: FormData) {
    "use server";

    const supabase = await createClient();
    const { error: rpcError } = await supabase.rpc("join_household", {
      p_invite_code: String(formData.get("invite_code") ?? "").trim(),
      p_display_name: String(formData.get("display_name_join") ?? "").trim(),
    });

    if (rpcError) redirect(`/onboarding?error=${encodeURIComponent(rpcError.message)}`);
    revalidatePath("/", "layout");
    redirect("/");
  }

  return (
    <main className="mx-auto w-full max-w-sm px-6 pb-16 pt-16">
      <h1 className="text-2xl font-semibold tracking-tight">Set up your flat</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        One person starts the flat and shares the invite code. Everyone else joins with it.
      </p>

      {error ? (
        <p role="alert" className="mt-6 rounded-md bg-debit-soft px-4 py-3 text-sm text-debit">
          {error}
        </p>
      ) : null}

      <form action={createHousehold} className="mt-8 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="household">Flat name</Label>
          <Input id="household" name="household" placeholder="Flat 3B" required maxLength={80} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="display_name">Your name</Label>
          <Input
            id="display_name"
            name="display_name"
            defaultValue={suggestedName}
            placeholder="Hakkan"
            required
            maxLength={60}
          />
          <p className="text-xs text-muted-foreground">
            This is the name people will type when logging what you ate.
          </p>
        </div>
        <Button type="submit" size="lg" className="tap h-12 w-full">
          Start a new flat
        </Button>
      </form>

      <div className="my-8 flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-rule" />
        or join an existing one
        <span className="h-px flex-1 bg-rule" />
      </div>

      <form action={joinHousehold} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="invite_code">Invite code</Label>
          <Input
            id="invite_code"
            name="invite_code"
            placeholder="A1B2C3D4"
            required
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            className="num uppercase tracking-[0.2em]"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="display_name_join">Your name</Label>
          <Input
            id="display_name_join"
            name="display_name_join"
            defaultValue={suggestedName}
            required
            maxLength={60}
          />
        </div>
        <Button type="submit" variant="outline" size="lg" className="tap h-12 w-full">
          Join with a code
        </Button>
      </form>
    </main>
  );
}
