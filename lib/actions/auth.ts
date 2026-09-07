"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/**
 * Email and password sign-in.
 *
 * Chosen over OAuth and magic links for a three-person flat: no Google Cloud
 * project to keep alive, and no dependency on email delivery at *sign-in*
 * time -- a password works whether or not mail is flowing.
 *
 * Email confirmation is a separate question, and it is switched on: it stops a
 * mistyped address quietly locking someone out of the ledger. That costs one
 * email per person, once. `signUp` handles either setting -- with confirmation
 * on there is no session in the response, so it says so rather than bouncing
 * the user to a form that would reject them.
 *
 * Worth knowing: Supabase's built-in sender is rate limited to a couple of
 * messages an hour and is explicitly not for production. Three sign-ups fit
 * inside that; a password reset on a bad day may not. See README for pointing
 * it at a real SMTP provider.
 *
 * Passwords are never logged and never reach this app's own storage: they go
 * straight to Supabase Auth, which does the hashing.
 */

export type AuthState = {
  readonly error?: string;
  /** Set when a sign-up succeeded but needs an emailed confirmation first. */
  readonly notice?: string;
  /** Echoed back so a failed submit does not clear the form. */
  readonly email?: string;
};

const credentials = z.object({
  email: z.string().trim().min(1, "Enter your email").email("That does not look like an email"),
  // Supabase's own floor is 6. Eight is not much to ask of a password that
  // guards everyone's share of the rent.
  password: z.string().min(8, "Use at least 8 characters"),
});

const signUpFields = credentials.extend({
  displayName: z
    .string()
    .trim()
    .min(1, "Enter your name")
    .max(60, "That name is too long"),
});

/** The origin the confirmation link should return to. */
function siteOrigin(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

/** Only ever redirect within this app -- never to a host the form supplied. */
function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "/";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "");
  const parsed = credentials.safeParse({
    email,
    password: String(formData.get("password") ?? ""),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check those details", email };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    // Supabase deliberately returns the same message for a wrong password and
    // an unknown account, so the form cannot be used to discover who has one.
    // Passing it through keeps that property.
    return { error: friendlyAuthError(error.message), email };
  }

  revalidatePath("/", "layout");
  redirect(safeNext(formData.get("next")));
}

export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "");
  const parsed = signUpFields.safeParse({
    email,
    password: String(formData.get("password") ?? ""),
    displayName: String(formData.get("displayName") ?? ""),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check those details", email };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      // `handle_new_user` reads this to seed profiles.display_name, so the
      // name is on the roster from the first sign-in rather than being
      // collected again later.
      data: { full_name: parsed.data.displayName },
      // Where the confirmation link comes back to. Set explicitly rather than
      // leaning on the dashboard's Site URL, so the link works the same in
      // development and in production.
      emailRedirectTo: `${siteOrigin()}/auth/callback?next=${encodeURIComponent(safeNext(formData.get("next")))}`,
    },
  });

  if (error) {
    return { error: friendlyAuthError(error.message), email };
  }

  // With email confirmation switched off, Supabase returns a session and the
  // user is already signed in. With it on, there is no session and nothing
  // happens until they click the link -- so say so instead of silently
  // bouncing them back to a sign-in form that will not accept them yet.
  if (!data.session) {
    return {
      notice: `Almost there. Open the confirmation link we sent to ${parsed.data.email}, then sign in.`,
      email,
    };
  }

  revalidatePath("/", "layout");
  redirect(safeNext(formData.get("next")));
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/sign-in");
}

/**
 * Supabase's messages are accurate but terse. Only the ones a flatmate will
 * actually hit are reworded; anything else passes through, so a genuine
 * configuration problem is not disguised as a typo.
 */
function friendlyAuthError(message: string): string {
  const lower = message.toLowerCase();

  if (lower.includes("invalid login credentials")) {
    return "That email and password do not match. Try again, or create an account.";
  }
  if (lower.includes("email not confirmed")) {
    return "This account still needs confirming. Check your email for the link.";
  }
  if (lower.includes("already registered") || lower.includes("already been registered")) {
    return "There is already an account with that email. Sign in instead.";
  }
  if (lower.includes("password should be")) {
    return "That password is too short.";
  }
  if (lower.includes("rate limit") || lower.includes("too many")) {
    return "Too many attempts just now. Wait a minute and try again.";
  }
  if (lower.includes("signups not allowed") || lower.includes("signup is disabled")) {
    return "New sign-ups are switched off for this project.";
  }
  return message;
}
