import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

/**
 * Where the confirmation link in an email lands.
 *
 * This route was deleted when Google sign-in was dropped, on the reasoning
 * that it only existed for the OAuth code exchange. That was wrong: email
 * confirmation needs the same endpoint, so with "Confirm email" switched on
 * the link in the message had nowhere to go.
 *
 * It handles both shapes Supabase can send, because which one arrives depends
 * on the email template:
 *
 *   token_hash + type   Supabase verifies it here via `verifyOtp`. This is the
 *                       one that works when the link is opened on a *different
 *                       device* from the one that signed up -- which is the
 *                       normal case, since people sign up on a laptop and open
 *                       mail on their phone. Requires the template to use
 *                       `{{ .TokenHash }}`; see README.
 *
 *   code                The PKCE exchange, used by the default template. It
 *                       needs the code verifier cookie set at sign-up, so it
 *                       only succeeds in the same browser.
 *
 * Both paths end with a session cookie set, or a readable error on /sign-in.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);

  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");

  // Supabase puts its own failures here rather than in the payload.
  const providerError =
    searchParams.get("error_description") ?? searchParams.get("error");
  if (providerError) {
    return NextResponse.redirect(failure(origin, providerError));
  }

  // Only ever a path on this origin: an open redirect here would hand a freshly
  // confirmed session to whatever host the query string named.
  const requested = searchParams.get("next") ?? "/";
  const next = requested.startsWith("/") && !requested.startsWith("//") ? requested : "/";

  const supabase = await createClient();

  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) return NextResponse.redirect(failure(origin, error.message));
    return NextResponse.redirect(`${origin}${next}`);
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      // Overwhelmingly this is the cross-device case: the verifier cookie
      // lives in the browser that signed up, not the one opening the mail.
      return NextResponse.redirect(
        failure(
          origin,
          "That link could not be opened in this browser. Open it in the browser you signed up on, or sign in with your email and password.",
        ),
      );
    }
    return NextResponse.redirect(`${origin}${next}`);
  }

  return NextResponse.redirect(failure(origin, "That confirmation link is incomplete."));
}

function failure(origin: string, message: string): string {
  return `${origin}/sign-in?error=${encodeURIComponent(message)}`;
}
