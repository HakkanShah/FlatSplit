"use client";

import { useActionState, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signIn, signUp, type AuthState } from "@/lib/actions/auth";

/**
 * Sign in, or create an account.
 *
 * One form with two modes rather than two screens: on a phone, a flatmate
 * opening the app for the first time and one coming back should not have to
 * find the right page first.
 *
 * `useActionState` rather than a redirect with an `?error=` query: a wrong
 * password should not cost you the email you just typed on a phone keyboard.
 */
const EMPTY: AuthState = {};

export function CredentialsForm({ next }: { readonly next: string }) {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const isSignUp = mode === "sign-up";

  const [state, formAction, pending] = useActionState(
    isSignUp ? signUp : signIn,
    EMPTY,
  );

  return (
    <div className="w-full">
      {/* Mode switch. Two real buttons, so it is reachable by keyboard and
          announced properly, rather than a link that looks like a tab. */}
      <div
        role="group"
        aria-label="Sign in or create an account"
        className="well mb-5 grid grid-cols-2 gap-1 p-1"
      >
        {(["sign-in", "sign-up"] as const).map((value) => {
          const active = mode === value;
          return (
            <button
              key={value}
              type="button"
              onClick={() => setMode(value)}
              aria-pressed={active}
              className={
                active
                  ? "enamel tap rounded-lg px-3 text-sm font-semibold"
                  : "tap rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              }
            >
              {value === "sign-in" ? "Sign in" : "Create account"}
            </button>
          );
        })}
      </div>

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="next" value={next} />

        {isSignUp ? (
          <div className="space-y-1.5">
            <Label htmlFor="displayName">Your name</Label>
            <Input
              id="displayName"
              name="displayName"
              autoComplete="name"
              required
              maxLength={60}
              placeholder="Hakkan"
            />
            <p className="text-xs text-muted-foreground">
              What your flatmates will type when logging what you ate.
            </p>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            defaultValue={state.email ?? ""}
            placeholder="you@example.com"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            // Tells a password manager to offer a new password on sign-up and
            // the saved one on sign-in.
            autoComplete={isSignUp ? "new-password" : "current-password"}
            required
            minLength={8}
            placeholder="At least 8 characters"
          />
        </div>

        {state.error ? (
          <p role="alert" className="panel-debit px-4 py-3 text-sm text-debit">
            {state.error}
          </p>
        ) : null}

        {state.notice ? (
          <p role="status" className="panel-warn px-4 py-3 text-sm text-warn">
            {state.notice}
          </p>
        ) : null}

        <Button
          type="submit"
          size="lg"
          disabled={pending}
          className="tap h-12 w-full text-base"
        >
          {pending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {isSignUp ? "Creating account" : "Signing in"}
            </>
          ) : isSignUp ? (
            "Create account"
          ) : (
            "Sign in"
          )}
        </Button>
      </form>

      <p className="mt-4 text-center text-xs text-muted-foreground">
        Your flatmates see the ledger. Nobody else does.
      </p>
    </div>
  );
}
