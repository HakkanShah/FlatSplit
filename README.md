# FlatSplit

A shared ledger for one flat: rent split equally, utilities split by days
present, and food from the tiffin vendor split by what each person actually
ate. Type or speak a sentence, check the draft, tap Confirm.

> "aaj raat Paripati se 13 roti aur 1½ plate chana mangaya jisme 4 roti Suman,
> 4 roti JJ aur 5 roti Hakkan ne khaya aur sabne ½ plate karke chana"

…becomes two priced line items, three correctly-weighted per-person shares, and
a total that reconciles with the single bill Paripati sends at month end.

---

## The rules this codebase is built around

These are correctness constraints, not preferences. Each one is enforced
somewhere you cannot route around.

| Rule | Where it is enforced |
| --- | --- |
| Money is never a float | `Paise` is a branded `bigint`; a `numeric`/`float8` money column fails a schema test |
| The LLM never does arithmetic | No tool schema has a field for a computed amount; totals come from `lib/money` |
| The LLM never writes to the database | It produces a `pending_actions` row; a human taps Confirm; `apply_pending_action` writes |
| Splits sum exactly | `assertSharesSumTo` on every split, **and** deferred constraint triggers in SQL |
| Every table has RLS | A test asserts no `public` table lacks it, and no view lacks `security_invoker` |
| AI keys stay server-side | `lib/ai/parse.ts` is `server-only`; nothing is `NEXT_PUBLIC_` |
| Nothing is hard-deleted | Entries are voided with a reason and an audit row |
| Timezone is `Asia/Kolkata` | Dates resolve server-side; `lib/date/civil.ts` never touches `Date` |

The one that shapes the most code is the third. The model's only job is turning
a sentence into *intent*. Everything after `parseUtterance` returns is
deterministic TypeScript.

## Getting it running

You need Node 22+ and a free Supabase project.

```bash
npm install
cp .env.example .env.local
```

Fill in `.env.local`:

| Variable | Where it comes from |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same page |
| `SUPABASE_SERVICE_ROLE_KEY` | same page. Used **only** by the cron route |
| `GEMINI_API_KEY` | [AI Studio](https://aistudio.google.com/apikey), free tier |
| `GROQ_API_KEY` | [Groq console](https://console.groq.com), free tier. Optional fallback |
| `CRON_SECRET` | any long random string |

The AI keys are optional. Without them the app runs in full — every AI action
has a form equivalent, and an unreachable model opens the form instead.

### Database

```bash
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase db push
```

Then in the Supabase dashboard:

1. **Authentication → Sign In / Providers → Email.** Untick **Confirm email**.
2. **Authentication → URL Configuration.** Add `http://localhost:3000/**` and
   your deployed origin to the redirect allow-list.

Sign-in is email and password. Step 1 is not optional: with confirmation on,
signing up sends a mail through Supabase's built-in sender, which is rate
limited to a couple of messages an hour on the free tier -- so an account can
be created but never used. (If you would rather leave it on, you can confirm
each person by hand under Authentication → Users.)

Neither OAuth nor magic links are used. OAuth would mean keeping a Google Cloud
project alive to log a dinner, and magic links put that same unreliable mailer
in the path of every single sign-in.

```bash
npm run dev
```

Sign in, create the flat, share the invite code, and add the menu under
Settings → Menu so meals price themselves.

## Commands

```bash
npm run dev             # Turbopack
npm run build           # webpack -- see "A note on bundlers" below
npm test                # the whole suite
npm run typecheck
npm run check           # typecheck + lint + test
npm run db:types:local  # regenerate types from the migrations, no Docker
npm run db:types        # the canonical Supabase generator, once linked
npm run icons           # regenerate the PWA icon set
```

## How it is put together

```
lib/money/      the money engine. No other part of the app may do rupee arithmetic
lib/date/       civil.ts is integer date maths (no `Date`); ist.ts is "now" in Kolkata
lib/ai/         tool schemas, parseUtterance, resolvers, draft building, reports
lib/actions/    server actions. Recompute every amount before writing
lib/data/       reads. lib/supabase/rows.ts is where wire numbers become Paise
supabase/       migrations, and the seed ledger the acceptance test replays
```

### Testing without Docker

The schema tests apply the **real** migration files to
[PGlite](https://pglite.dev) — Postgres compiled to WebAssembly, running
in-process. So `npm test` exercises the actual triggers, exclusion constraints
and RLS policies with no Docker and no cloud project.

`lib/supabase/database.types.ts` is generated the same way, which is why the
types cannot drift from the schema before the project is linked.

### The acceptance test that matters

`lib/db/seed.test.ts` replays a whole month from
`supabase/seed/august-2026.json` through the real write API and asserts the
per-person totals match the handwritten column totals to the rupee.

> **Pending:** that file currently holds representative placeholder data. The
> real August 2026 ledger photo has not been supplied. The harness is complete
> — transcribing the photo into that JSON is the only change needed.

### A note on bundlers

`next dev` uses Turbopack. `next build` is pinned to webpack because
`@serwist/next` is a webpack plugin: under Turbopack the build *succeeds* and
silently emits no service worker, so the PWA quietly does not exist. Revisit
when Serwist supports Turbopack.

### Deploying

Import the repo on Vercel (Hobby is enough). The framework is detected
automatically; no build settings need changing.

**Set every environment variable before the first build.** The `NEXT_PUBLIC_*`
ones are inlined into the browser bundle at build time, not read at runtime --
so adding them afterwards does nothing until you redeploy.

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | same as local |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same as local |
| `SUPABASE_SERVICE_ROLE_KEY` | same as local |
| `GEMINI_API_KEY` | same as local |
| `GROQ_API_KEY` | same as local |
| `CRON_SECRET` | same as local |
| `NEXT_PUBLIC_SITE_URL` | **the deployed origin**, e.g. `https://flatsplit.vercel.app` |
| `NEXT_PUBLIC_DEMO_MODE` | `0` |

`NEXT_PUBLIC_SITE_URL` is the one that differs from local. It is where the
email confirmation link comes back to; left pointing at localhost, every
confirmation link mails out unusable.

Then, in Supabase → **Authentication → URL Configuration**, add the deployed
origin to the redirect allow-list (`https://your-app.vercel.app/**`). Supabase
refuses to redirect anywhere that is not on that list, so confirmation links
fail silently without it.

`vercel.json` registers the daily cron at 19:00 UTC (00:30 IST). Vercel sends
`Authorization: Bearer $CRON_SECRET` automatically when `CRON_SECRET` is set,
which is exactly what `/api/cron/daily` checks -- so no extra wiring, but the
variable has to be present or every run returns 401.

## Design

See [docs/design.md](docs/design.md). Short version: a paper ledger three
friends share, not a fintech dashboard. Cool paper, IBM Plex, hairline rules
instead of shadows, and exactly one loud element — the daily input bar. Every
rupee amount renders in tabular mono so a column of them can be scanned without
reading each digit.

## Not in v1

Offline writes, multi-household switching, OCR, push notifications, WhatsApp
integration, receipt photos, recurring bills, payment gateways. Nothing in the
schema blocks them: `household_id` is on every table, and entries are
append-friendly.
