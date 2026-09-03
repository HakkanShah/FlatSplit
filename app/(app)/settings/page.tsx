import Link from "next/link";
import { requireContext } from "@/lib/data/context";
import { getMenuWithPrices } from "@/lib/data/menu";
import { resolvePriceOn } from "@/lib/money/menu";
import { Amount } from "@/components/money/amount";
import { Button } from "@/components/ui/button";
import { InviteCode } from "@/components/settings/invite-code";
import { InstallPrompt } from "@/components/settings/install-prompt";
import { AddGuest } from "@/components/settings/add-guest";
import { AddAbsence } from "@/components/settings/add-absence";
import { addAbsence, addMember } from "@/lib/actions/household";
import { todayIST, formatDayShort } from "@/lib/date/ist";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string }>;
}) {
  const { welcome } = await searchParams;
  const context = await requireContext();
  const today = todayIST();
  const menu = await getMenuWithPrices(context.householdId);

  const residents = context.members.filter((m) => m.isResident);
  const guests = context.members.filter((m) => !m.isResident);

  return (
    <div className="px-4 pb-24 pt-6">
      <h1 className="text-2xl font-semibold tracking-tight">{context.householdName}</h1>

      {welcome ? (
        <p className="mt-4 rounded-md bg-credit-soft px-4 py-3 text-sm text-credit">
          Your flat is set up. Share the invite code below, then add the menu so meals price
          themselves.
        </p>
      ) : null}

      <section className="mt-6">
        <h2 className="mb-2 text-sm font-semibold">Invite your flatmates</h2>
        <InviteCode code={context.inviteCode} />
      </section>

      <section className="mt-8">
        <h2 className="mb-2 text-sm font-semibold">Who lives here</h2>
        <ul className="ruled rounded-lg border bg-card">
          {residents.map((m) => (
            <li key={m.id} className="flex items-baseline justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {m.displayName}
                  {m.id === context.me.id ? (
                    <span className="ml-2 text-xs text-muted-foreground">you</span>
                  ) : null}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  since {formatDayShort(m.joinedOn, today)}
                  {m.profileId === null ? " · no login" : ""}
                </p>
              </div>
              {m.role === "admin" ? (
                <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  admin
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">Guests</h2>
          <p className="text-xs text-muted-foreground">Food only, never bills</p>
        </div>

        {guests.length > 0 ? (
          <ul className="ruled mb-3 rounded-lg border bg-card">
            {guests.map((m) => (
              <li key={m.id} className="flex items-baseline justify-between gap-3 px-4 py-3">
                <p className="truncate text-sm">{m.displayName}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDayShort(m.joinedOn, today)}
                  {m.leftOn ? ` – ${formatDayShort(m.leftOn, today)}` : " onwards"}
                </p>
              </li>
            ))}
          </ul>
        ) : null}

        <AddGuest today={today} submit={addMember} />
      </section>

      <section className="mt-8">
        <h2 className="mb-2 text-sm font-semibold">Away days</h2>
        <p className="mb-3 text-xs text-muted-foreground">
          Utilities are split by days present, so logging a trip reduces that person&rsquo;s share
          of the next bill.
        </p>

        {context.absences.length > 0 ? (
          <ul className="ruled mb-3 rounded-lg border bg-card">
            {context.absences
              .slice()
              .sort((a, b) => (a.start < b.start ? 1 : -1))
              .map((a) => (
                <li key={a.id} className="flex items-baseline justify-between gap-3 px-4 py-3">
                  <p className="truncate text-sm">
                    {context.members.find((m) => m.id === a.memberId)?.displayName ?? "Unknown"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDayShort(a.start, today)} – {formatDayShort(a.end, today)}
                  </p>
                </li>
              ))}
          </ul>
        ) : null}

        <AddAbsence
          members={context.members
            .filter((m) => m.isResident)
            .map((m) => ({ id: m.id, displayName: m.displayName }))}
          today={today}
          submit={addAbsence}
        />
      </section>

      <section className="mt-8">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">Menu</h2>
          <Button size="sm" variant="outline" className="tap" render={<Link href="/settings/menu" />}>
            Manage
          </Button>
        </div>

        {menu.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            No items yet. Add roti, chana and the rest so meals price themselves.
          </p>
        ) : (
          <ul className="ruled rounded-lg border bg-card">
            {menu.map((item) => {
              const price = resolvePriceOn(item, today);
              return (
                <li key={item.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm">{item.name}</p>
                    <p className="text-xs text-muted-foreground">
                      per {item.unitLabel}
                      {item.allowsFractional ? " · halves allowed" : ""}
                    </p>
                  </div>
                  {price === null ? (
                    <span className="text-xs text-warn">no price</span>
                  ) : (
                    <Amount paise={price} />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">History</h2>
          <Button
            size="sm"
            variant="outline"
            className="tap"
            render={<Link href="/settings/history" />}
          >
            View
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Every change to the ledger, with who made it. Append-only.
        </p>
      </section>

      <section className="mt-8">
        <InstallPrompt />
      </section>

      <section className="mt-8">
        <h2 className="mb-2 text-sm font-semibold">Account</h2>
        <form action="/auth/sign-out" method="post">
          <Button type="submit" variant="outline" className="tap w-full">
            Sign out
          </Button>
        </form>
      </section>
    </div>
  );
}
