import Link from "next/link";
import { Pencil } from "lucide-react";
import { Amount, Quantity } from "@/components/money/amount";
import { cn } from "@/lib/utils";
import type { MealView } from "@/lib/data/meals";
import type { MemberRow } from "@/lib/supabase/rows";

/**
 * One order, as the slip it arrived with.
 *
 * A vendor order renders on `.receipt` -- torn foot and all -- so it reads as a
 * physically different object from a bill or a settings row. A home-cooked meal
 * is plain paper, because no slip came with it. Giving both the same rounded
 * card would be exactly the flattening that makes skeuomorphism look generic.
 *
 * Simplification over the previous version: the per-person chips carry the
 * whole answer to "what do I owe", so the separate footer link and the echoed
 * utterance were folded into the header row and a single tap target.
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
  const isVendor = meal.source === "vendor";
  const title = isVendor ? (vendorName ?? "Vendor") : "Cooked at home";

  return (
    <article className={cn(isVendor ? "receipt mb-3" : "paper overflow-hidden")}>
      <Link
        href={`/meals/${meal.id}`}
        className="tap flex items-center justify-between gap-3 rounded-t-[inherit] px-4 py-3 transition-colors hover:bg-muted/40"
      >
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-[0.9375rem] font-bold">
            {title}
            <Pencil className="size-3 text-muted-foreground/70" aria-hidden="true" />
          </span>
          {/* `capitalize` must wrap only the meal type. Applied to the whole
              line it also title-cased the echoed utterance, turning
              "aaj raat Paripati se 13 roti" into "Aaj Raat Paripati Se 13 Roti". */}
          <span className="mt-0.5 block text-xs text-muted-foreground">
            <span className="capitalize">{meal.mealType}</span>
            {meal.rawInput ? ` · "${truncate(meal.rawInput, 34)}"` : ""}
          </span>
        </span>
        <Amount paise={meal.totalPaise} size="lg" />
      </Link>

      <div className="ruled border-t border-rule/70">
        {meal.lines.map((line) => (
          <div key={line.id} className="flex items-baseline justify-between gap-3 px-4 py-2">
            <span className="min-w-0 flex-1 text-sm">
              {line.description}
              <span className="ml-2 text-xs text-muted-foreground">
                <Quantity value={line.quantity} className="text-xs" />
                {" × "}
                <Amount paise={line.unitPricePaise} size="sm" tone="muted" className="text-xs" />
              </span>
            </span>
            <Amount paise={line.lineTotalPaise} tone="muted" />
          </div>
        ))}
      </div>

      {/* Who owes what -- the reason anyone opens this screen. */}
      <div className="flex flex-wrap gap-1.5 border-t border-rule/70 px-4 py-3">
        {meal.memberTotals.map((share) => {
          const name = members.find((m) => m.id === share.memberId)?.displayName ?? "Unknown";
          const isMe = share.memberId === highlightMemberId;

          return (
            <span
              key={share.memberId}
              className={cn(
                "pip inline-flex items-baseline gap-1.5 px-2.5 py-1 text-xs",
                isMe ? "pip-mine font-semibold" : "text-muted-foreground",
              )}
            >
              {isMe ? "You" : name}
              <Amount
                paise={share.amountPaise}
                size="sm"
                tone={isMe ? "default" : "muted"}
                className="text-xs font-semibold"
              />
            </span>
          );
        })}
      </div>
    </article>
  );
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}
