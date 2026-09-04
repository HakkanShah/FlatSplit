import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isDemoMode } from "@/lib/demo/mode";

/**
 * Refreshes the Supabase session on every request and gates the app behind
 * sign-in.
 *
 * Named `proxy` in a `proxy.ts` file: Next 16 renamed the middleware
 * convention, and the old name now logs a deprecation warning on every build.
 *
 * Two things have to be right here or auth breaks subtly:
 *
 *   1. `getUser()` is called on every pass. Server Components cannot write
 *      cookies, so this middleware is the only place a rotated refresh token
 *      can be persisted. Skip it and sessions expire mid-use.
 *   2. The response object created at the top is the one returned. Building a
 *      fresh `NextResponse` after `setAll` has run silently discards the
 *      refreshed cookies -- the classic Supabase SSR footgun.
 */

/** Paths reachable without a session. */
const PUBLIC_PREFIXES = [
  "/sign-in",
  "/auth",
  "/api/cron",
  "/setup",
  "/offline",
  "/manifest.webmanifest",
  "/icons",
];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  // Demo mode has no sessions to refresh and no project to talk to. Let
  // everything through so the interface can be reviewed without a backend.
  if (isDemoMode()) return response;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Without configuration there is no session to refresh, and every page that
  // builds a Supabase client would throw. Send them to the setup instructions
  // instead -- on a fresh clone this is the first thing that happens, and a
  // stack trace about a missing variable is a poor first impression.
  if (!url || !key) {
    if (request.nextUrl.pathname === "/setup") return response;
    const setup = request.nextUrl.clone();
    setup.pathname = "/setup";
    setup.search = "";
    return NextResponse.redirect(setup);
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (!user && !isPublic) {
    const signIn = request.nextUrl.clone();
    signIn.pathname = "/sign-in";
    // Come back to where they were headed once they are signed in.
    signIn.searchParams.set("next", pathname);
    return NextResponse.redirect(signIn);
  }

  if (user && pathname === "/sign-in") {
    const home = request.nextUrl.clone();
    home.pathname = "/";
    home.search = "";
    return NextResponse.redirect(home);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Everything except static assets and image files. Keeping these out
     * matters on a PWA, where the service worker replays a lot of asset
     * requests that have no business touching the auth server.
     */
    "/((?!_next/static|_next/image|favicon.ico|sw.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
