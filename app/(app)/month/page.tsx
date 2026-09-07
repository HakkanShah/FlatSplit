import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireContext } from "@/lib/data/context";
import { getMonthMeals } from "@/lib/data/meals";
import { Amount } from "@/components/money/amount";
import { Button } from "@/components/ui/button";
import { todayIST, formatMonthLong, monthKey } from "@/lib/date/ist";
import {
  addDays,
  eachDate,
  endOfMonth,
  isISODate,
  parseISODate,
  toDayNumber,
  type ISODate,
} from "@/lib/date/civil";
import { cn } from "@/lib/utils";

/**
 * The month calendar.
 *
 * Each cell shows whether lunch and dinner were logged and what the day cost
 * *you* -- the personal figure is the one people actually scan for. Days with
 * nothing logged read as gaps, which is how you spot a missed entry before the
 * vendor's bill arrives at month end.
 */
export default async function MonthPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const { m } = await searchParams;
  const context = await requireContext();
  const today = todayIST();

  const month = m && isISODate(m) ? monthKey(m) : monthKey(today);
  const monthEnd = endOfMonth(month);
  const meals = await getMonthMeals(context.householdId, month);

  const byDate = new Map<string, { lunch: boolean; dinner: boolean; mine: bigint }>();
  for (const meal of meals) {
    const entry = byDate.get(meal.mealDate) ?? { lunch: false, dinner: false, mine: 0n };
    if (meal.mealType === "lunch") entry.lunch = true;
    else entry.dinner = true;

    const myShare = meal.memberTotals.find((s) => s.memberId === context.me.id);
    if (myShare) entry.mine += myShare.amountPaise;

    byDate.set(meal.mealDate, entry);
  }

  const myMonthTotal = [...byDate.values()].reduce((a, d) => a + d.mine, 0n);

  // Pad to the start of the week (Monday), so the columns line up under the
  // weekday headings.
  const first = parseISODate(month);
  const weekdayOfFirst = (toDayNumber(month) + 3) % 7; // 1970-01-01 was a Thursday
  const leading = Array.from({ length: weekdayOfFirst }, (_, i) =>
    addDays(month, -(weekdayOfFirst - i)),
  );
  const days = eachDate({ start: month, end: monthEnd });

  const prevMonth = monthKey(addDays(month, -1));
  const nextMonth = monthKey(addDays(monthEnd, 1));

  return (
    <div className="px-4 pb-dock pt-6">
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="tap"
          aria-label={`Previous month, ${formatMonthLong(prevMonth)}`}
          nativeButton={false}
          render={<Link href={`/month?m=${prevMonth}`} />}
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
        </Button>

        <h1 className="text-lg font-semibold tracking-tight">{formatMonthLong(month)}</h1>

        <Button
          variant="ghost"
          size="icon"
          className="tap"
          aria-label={`Next month, ${formatMonthLong(nextMonth)}`}
          nativeButton={false}
          render={<Link href={`/month?m=${nextMonth}`} />}
        >
          <ChevronRight className="size-5" aria-hidden="true" />
        </Button>
      </div>

      <div className="mt-4 flex items-baseline justify-between border-t pt-4">
        <p className="text-xs text-muted-foreground">Your food this month</p>
        <Amount paise={myMonthTotal} size="lg" />
      </div>

      <div className="mt-6" role="grid" aria-label={`${formatMonthLong(month)} calendar`}>
        <div className="grid grid-cols-7 gap-1 pb-2 text-center text-[0.6875rem] font-medium text-muted-foreground">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <div key={`${d}-${i}`} aria-hidden="true">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {leading.map((d) => (
            <div key={`pad-${d}`} aria-hidden="true" />
          ))}

          {days.map((date) => {
            const entry = byDate.get(date);
            const isToday = date === today;
            const isFuture = date > today;

            return (
              <Link
                key={date}
                href={`/month/${date}`}
                aria-label={`${date}${entry ? `, you spent ${Number(entry.mine) / 100} rupees` : ", nothing logged"}`}
                className={cn(
                  "tap flex min-h-16 flex-col rounded-md border p-1.5 transition-colors",
                  isToday && "border-primary",
                  isFuture && "opacity-40",
                  entry ? "bg-card hover:bg-muted" : "border-dashed hover:bg-muted",
                )}
              >
                <span
                  className={cn(
                    "num text-[0.6875rem]",
                    isToday ? "font-semibold text-primary" : "text-muted-foreground",
                  )}
                >
                  {parseISODate(date).day}
                </span>

                {/* Two ticks: lunch and dinner. Presence, not amounts -- the
                    grid stays scannable and the money sits underneath. */}
                <span className="mt-0.5 flex gap-0.5" aria-hidden="true">
                  <span
                    className={cn(
                      "h-1 flex-1 rounded-full",
                      entry?.lunch ? "bg-primary" : "bg-muted",
                    )}
                  />
                  <span
                    className={cn(
                      "h-1 flex-1 rounded-full",
                      entry?.dinner ? "bg-primary" : "bg-muted",
                    )}
                  />
                </span>

                {entry && entry.mine > 0n ? (
                  <Amount
                    paise={entry.mine}
                    size="sm"
                    showPaise={false}
                    className="mt-auto text-[0.625rem] leading-tight"
                  />
                ) : null}
              </Link>
            );
          })}
        </div>
      </div>

      <p className="mt-6 text-center text-xs text-muted-foreground">
        <Link href={`/statement?m=${month}`} className="underline underline-offset-4">
          {formatMonthLong(month)} statement
        </Link>
      </p>

      <p className="mt-2 text-center text-[0.6875rem] text-muted-foreground">
        The two bars under each date are lunch and dinner.
      </p>

      <span className="sr-only">{first.year}</span>
    </div>
  );
}

export type MonthDay = ISODate;
