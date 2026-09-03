import Link from "next/link";
import { Amount, Quantity } from "@/components/money/amount";
import { cn } from "@/lib/utils";
import type { MealView } from "@/lib/data/meals";
import type { MemberRow } from "@/lib/supabase/rows";

/**
 * One order or one cooked meal.
 *
 * Structure by hairline, not by card-with-shadow: the meal is a ruled block
 * with its lines beneath and the per-person chips at the foot. Amounts are
 * right-aligned in a column so two people's shares can be compared at a glance
 * without reading either number in full.
 */
export function MealCard({
  meal,
  members,
  vendorName,
  highlightMemberId,
}: {
  readonly meal: MealView;
  readonly members: readonly MemberRow[];
  readonly vendorName?: string | undefined;
  readonly highlightMemberId?: string | undefined;
}) {
  const title =
    meal.source === "vendor" ? (vendorName ?? "Vendor") : "Cooked at home";

  return (
    <article className="rounded-lg border bg-card">
      <header className="flex items-baseline justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{title}</h3>
          <p className="mt-0.5 text-xs capitalize text-muted-foreground">{meal.mealType}</p>
        </div>
        <Amount paise={meal.totalPaise} size="lg" />
      </header>

      <div className="ruled border-t">
        {meal.lines.map((line) => (
          <div key={line.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <span className="text-sm">{line.description}</span>
              <span className="ml-2 text-xs text-muted-foreground">
                <Quantity value={line.quantity} className="text-xs" />
                {" × "}
                <Amount
                  paise={line.unitPricePaise}
                  size="sm"
                  tone="muted"
                  className="text-xs"
                />
              </span>
            </div>
            <Amount paise={line.lineTotalPaise} tone="muted" />
          </div>
        ))}
      </div>

      {/* Per-person chips: the answer to "what do I owe for this?" */}
      <footer className="flex flex-wrap gap-1.5 border-t px-4 py-3">
        {meal.memberTotals.map((share) => {
          const name = members.find((m) => m.id === share.memberId)?.displayName ?? "Unknown";
          const isMe = share.memberId === highlightMemberId;

          return (
            <span
              key={share.memberId}
              className={cn(
                "inline-flex items-baseline gap-1.5 rounded-md px-2 py-1 text-xs",
                isMe ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground",
              )}
            >
              <span className={cn(isMe && "font-medium")}>{name}</span>
              <Amount
                paise={share.amountPaise}
                size="sm"
                tone={isMe ? "default" : "muted"}
                className="text-xs"
              />
            </span>
          );
        })}
      </footer>

      {meal.rawInput ? (
        <p className="border-t px-4 py-2 text-xs italic text-muted-foreground">
          &ldquo;{meal.rawInput}&rdquo;
        </p>
      ) : null}

      <Link
        href={`/meals/${meal.id}`}
        className="tap flex items-center justify-center border-t px-4 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        Edit or void
      </Link>
    </article>
  );
}
