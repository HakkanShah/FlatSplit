import Link from "next/link";
import { Plus, Settings, UtensilsCrossed } from "lucide-react";
import { requireContext } from "@/lib/data/context";
import { getMealsOn, getMemberMonthFood } from "@/lib/data/meals";
import { todayIST, formatMonthLong, formatDayRelative } from "@/lib/date/ist";
import { Amount } from "@/components/money/amount";
import { MealCard } from "@/components/today/meal-card";
import { AssistantBar } from "@/components/ai/assistant-bar";
import { confirmPendingAction, parseAndStage, rejectPendingAction } from "@/lib/actions/parse";
import { Button } from "@/components/ui/button";

/**
 * Today -- the home screen.
 *
 * The date is resolved on the server in Asia/Kolkata, never from the browser
 * clock. A phone left on the wrong timezone would otherwise show yesterday's
 * dinner as today's and file tonight's under the wrong day.
 */
export default async function TodayPage() {
  const context = await requireContext();
  const today = todayIST();

  const [meals, myMonthFood] = await Promise.all([
    getMealsOn(context.householdId, today),
    getMemberMonthFood(context.householdId, context.me.id, today),
  ]);

  const lunch = meals.filter((m) => m.mealType === "lunch");
  const dinner = meals.filter((m) => m.mealType !== "lunch");

  return (
    <div className="flex min-h-dvh flex-col pb-dock-bar">
      <header className="px-4 pb-2 pt-6">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              {formatDayRelative(today, today)} · {context.householdName}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              {greeting()}, {context.me.displayName}
            </h1>
          </div>

          <Link
            href="/settings"
            aria-label="Settings"
            className="tap -mr-2 flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Settings className="size-5" aria-hidden="true" />
          </Link>
        </div>

        {/* The user's own running total: the number they actually came to see. */}
        <div className="mt-5 flex items-baseline justify-between gap-4 border-t pt-4">
          <div>
            <p className="text-xs text-muted-foreground">Your food this month</p>
            <p className="text-xs text-muted-foreground">{formatMonthLong(today)}</p>
          </div>
          <Amount paise={myMonthFood} size="display" />
        </div>
      </header>

      <div className="flex-1 space-y-6 px-4 py-5">
        <MealSection
          label="Lunch"
          meals={lunch}
          context={context}
          today={today}
          mealType="lunch"
        />
        <MealSection
          label="Dinner"
          meals={dinner}
          context={context}
          today={today}
          mealType="dinner"
        />
      </div>

      <AssistantBar
        parse={parseAndStage}
        confirm={confirmPendingAction}
        reject={rejectPendingAction}
      />
    </div>
  );
}

function MealSection({
  label,
  meals,
  context,
  today,
  mealType,
}: {
  readonly label: string;
  readonly meals: Awaited<ReturnType<typeof getMealsOn>>;
  readonly context: Awaited<ReturnType<typeof requireContext>>;
  readonly today: string;
  readonly mealType: "lunch" | "dinner";
}) {
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">{label}</h2>
        {meals.length > 0 ? (
          <Link
            href={`/meals/new?date=${today}&meal_type=${mealType}`}
            className="tap inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            Add another
          </Link>
        ) : null}
      </div>

      {meals.length === 0 ? (
        <EmptyMeal mealType={mealType} today={today} label={label} />
      ) : (
        <div className="space-y-3">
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
    </section>
  );
}

/** Quiet, and an invitation rather than a shrug. */
function EmptyMeal({
  mealType,
  today,
  label,
}: {
  readonly mealType: "lunch" | "dinner";
  readonly today: string;
  readonly label: string;
}) {
  return (
    <div className="well border-dashed px-4 py-6 text-center">
      <UtensilsCrossed
        className="mx-auto size-5 text-muted-foreground"
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <p className="mt-2 text-sm text-muted-foreground">
        No {label.toLowerCase()} logged yet.
      </p>
      <Button
        variant="outline"
        size="sm"
        className="tap mt-3"
        nativeButton={false}
        render={<Link href={`/meals/new?date=${today}&meal_type=${mealType}`} />}
      >
        Log {label.toLowerCase()}
      </Button>
    </div>
  );
}

function greeting(): string {
  return "Namaste";
}
