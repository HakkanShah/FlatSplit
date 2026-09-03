import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireContext } from "@/lib/data/context";
import { getSerialisedMenu } from "@/lib/data/menu";
import { createMeal } from "@/lib/actions/meals";
import { MealForm } from "@/components/meals/meal-form";
import { currentMealDate, defaultMealType, todayIST } from "@/lib/date/ist";
import { isISODate } from "@/lib/date/civil";

/**
 * Manual meal entry.
 *
 * Defaults are resolved server-side in IST: the date and meal type a person
 * standing in the kitchen at 21:30 most likely means. A `utterance` parameter
 * arrives when the sentence came from the input bar -- it is stored verbatim
 * as `raw_input` so the entry can be audited against what was actually said.
 */
export default async function NewMealPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; meal_type?: string; utterance?: string }>;
}) {
  const params = await searchParams;
  const context = await requireContext();
  const menu = await getSerialisedMenu(context.householdId);

  const mealType =
    params.meal_type === "lunch" || params.meal_type === "dinner" || params.meal_type === "other"
      ? params.meal_type
      : defaultMealType();

  const date =
    params.date && isISODate(params.date) ? params.date : currentMealDate(new Date(), mealType);

  return (
    <div className="px-4 pb-6 pt-5">
      <Link
        href="/"
        className="tap -ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        Today
      </Link>

      <h1 className="mb-1 mt-3 text-xl font-semibold tracking-tight">Log a meal</h1>
      <p className="mb-5 text-sm text-muted-foreground">
        Enter how much each person actually ate. Everything else is worked out for you.
      </p>

      {params.utterance ? (
        <p className="mb-5 rounded-md border bg-muted px-3 py-2 text-sm italic text-muted-foreground">
          &ldquo;{params.utterance}&rdquo;
        </p>
      ) : null}

      <MealForm
        members={context.members.map((m) => ({
          id: m.id,
          displayName: m.displayName,
          isResident: m.isResident,
        }))}
        menu={menu}
        vendors={context.vendors}
        defaultDate={date}
        defaultMealType={mealType}
        defaultVendorId={context.vendors[0]?.id ?? null}
        rawInput={params.utterance ?? null}
        submit={createMeal}
      />
    </div>
  );
}

export const dynamic = "force-dynamic";
