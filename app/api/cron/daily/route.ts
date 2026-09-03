import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

/**
 * The daily cron.
 *
 * Vercel Hobby allows one scheduled run a day, in UTC, so this is set for
 * 19:00 UTC -- 00:30 IST, which is the quiet point of the household's day
 * rather than the middle of dinner. The handler applies the +5:30 offset
 * itself wherever the date matters.
 *
 * Two jobs:
 *   1. Expire stale pending_actions. A draft older than 24h is meaningless --
 *      prices and rosters move on -- and leaving it confirmable invites
 *      someone to tap Confirm on a stale split next week.
 *   2. Touch the database, which keeps a free-tier Supabase project from being
 *      paused for inactivity.
 */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");

  // Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`. Without the check
  // this endpoint is an open trigger for anyone who finds the URL.
  if (!secret || authorization !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    return NextResponse.json({ error: "not configured" }, { status: 500 });
  }

  // The service role is used here and nowhere else: there is no signed-in user
  // on a cron request, so RLS has no identity to work with. The key never
  // leaves the server and is never exposed to a route a user can reach.
  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: expired, error } = await supabase.rpc("expire_stale_pending_actions");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    expired: expired ?? 0,
    ranAt: new Date().toISOString(),
  });
}
