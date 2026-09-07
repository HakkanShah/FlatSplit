import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Plus } from "lucide-react";
import { requireContext } from "@/lib/data/context";
import { getMealsOn } from "@/lib/data/meals";
import { MealCard } from "@/components/today/meal-card";
import { Button } from "@/components/ui/button";
import { Amount } from "@/components/money/amount";
import { isISODate } from "@/lib/date/civil";
import { todayIST, formatDayRelative, monthKey } from "@/lib/date/ist";

/** One day's entries, reached by tapping a cell on the Month calendar. */
export default async function DayPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  if (!isISODate(date)) notFound();

  const context = await requireContext();
  const today = todayIST();
  const meals = await getMealsOn(context.householdId, date);

  const myTotal = meals.reduce<bigint>(
    (a, meal) =>
      a + (meal.memberTotals.find((s) => s.memberId === context.me.id)?.amountPaise ?? 0n),
    0n,
  );

  return (
    <div className="px-4 pb-dock pt-5">
      <Link
        href={`/month?m=${monthKey(date)}`}
        className="tap -ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        {monthKey(date).slice(0, 7)}
      </Link>

      <div className="mt-3 flex items-baseline justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">
          {formatDayRelative(date, today)}
        </h1>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">Your share</p>
          <Amount paise={myTotal} size="lg" />
        </div>
      </div>

      {meals.length === 0 ? (
        <p className="mt-8 well border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          Nothing logged for this day.
        </p>
      ) : (
        <div className="mt-5 space-y-3">
          {meals.map((meal) => (
            <MealCard
              key={meal.id}
              meal={meal}
              members={context.members}
              vendorName={context.vendors.find((v) => v.id === meal.vendorId)?.name}
              highlightMemberId={context.me.id}
            />
          ))}
        </div>
      )}

      <Button
        variant="outline"
        className="tap mt-4 w-full"
        nativeButton={false}
        render={<Link href={`/meals/new?date=${date}`} />}
      >
        <Plus className="size-4" aria-hidden="true" />
        Add a meal for this day
      </Button>
    </div>
  );
}
