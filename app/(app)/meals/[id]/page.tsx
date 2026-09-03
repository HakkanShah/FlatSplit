import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireContext } from "@/lib/data/context";
import { getMeal } from "@/lib/data/meals";
import { voidMeal } from "@/lib/actions/meals";
import { Amount, Quantity } from "@/components/money/amount";
import { VoidEntry } from "@/components/meals/void-entry";
import { todayIST, formatDayRelative } from "@/lib/date/ist";

/**
 * One meal in full: every line, every person's quantity and share, and the
 * original sentence if it came from the input bar.
 *
 * Correcting a meal replaces it rather than editing it in place -- the old
 * entry stays readable and the audit log records both halves.
 */
export default async function MealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await requireContext();
  const meal = await getMeal(id);

  if (!meal) notFound();

  const today = todayIST();
  const vendorName = context.vendors.find((v) => v.id === meal.vendorId)?.name;
  const nameOf = (memberId: string) =>
    context.members.find((m) => m.id === memberId)?.displayName ?? "Unknown";

  return (
    <div className="px-4 pb-24 pt-5">
      <Link
        href={`/month/${meal.mealDate}`}
        className="tap -ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        {formatDayRelative(meal.mealDate, today)}
      </Link>

      <div className="mt-3 flex items-baseline justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            {meal.source === "vendor" ? (vendorName ?? "Vendor") : "Cooked at home"}
          </h1>
          <p className="mt-0.5 text-sm capitalize text-muted-foreground">
            {meal.mealType} · {formatDayRelative(meal.mealDate, today)}
          </p>
        </div>
        <Amount paise={meal.totalPaise} size="display" />
      </div>

      {meal.status === "void" ? (
        <p className="mt-4 rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground">
          This entry was voided. It is kept for the record but does not count toward anyone
          &rsquo;s balance.
        </p>
      ) : null}

      <section className="mt-6 space-y-4">
        {meal.lines.map((line) => (
          <div key={line.id} className="rounded-lg border bg-card">
            <div className="flex items-baseline justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold">{line.description}</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  <Quantity value={line.quantity} className="text-xs" /> ×{" "}
                  <Amount paise={line.unitPricePaise} size="sm" tone="muted" className="text-xs" />
                </p>
              </div>
              <Amount paise={line.lineTotalPaise} />
            </div>

            <ul className="ruled border-t px-4">
              {line.shares.map((share) => (
                <li key={share.memberId} className="flex items-baseline justify-between py-2">
                  <span className="text-sm">
                    {nameOf(share.memberId)}
                    <span className="ml-2 text-xs text-muted-foreground">
                      <Quantity value={share.quantity} className="text-xs" />
                    </span>
                  </span>
                  <Amount
                    paise={share.amountPaise}
                    tone={share.memberId === context.me.id ? "default" : "muted"}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="mt-6">
        <h2 className="mb-2 text-sm font-semibold">Per person</h2>
        <ul className="ruled rounded-lg border bg-card px-4">
          {meal.memberTotals.map((share) => (
            <li key={share.memberId} className="flex items-baseline justify-between py-2.5">
              <span className="text-sm">{nameOf(share.memberId)}</span>
              <Amount paise={share.amountPaise} />
            </li>
          ))}
        </ul>
      </section>

      {meal.rawInput ? (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-semibold">What was said</h2>
          <p className="rounded-lg border bg-muted px-4 py-3 text-sm italic text-muted-foreground">
            &ldquo;{meal.rawInput}&rdquo;
          </p>
        </section>
      ) : null}

      {meal.status === "confirmed" ? (
        <div className="mt-8 space-y-3">
          <VoidEntry
            entryId={meal.id}
            description={`${meal.mealType} on ${meal.mealDate}`}
            isAdmin={context.me.role === "admin"}
            submit={voidMeal}
          />
        </div>
      ) : null}
    </div>
  );
}
