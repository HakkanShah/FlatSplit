import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireContext } from "@/lib/data/context";
import { getMenuWithPrices } from "@/lib/data/menu";
import { resolvePriceOn } from "@/lib/money/menu";
import { Amount } from "@/components/money/amount";
import { AddMenuItem } from "@/components/settings/add-menu-item";
import { ChangePrice } from "@/components/settings/change-price";
import { addMenuItem, changeMenuPrice } from "@/lib/actions/household";
import { todayIST, formatDayShort } from "@/lib/date/ist";

/**
 * The menu and its price history.
 *
 * Prices are a history, not a single field: raising roti from Rs 8 to Rs 9 in
 * September must leave every August entry costing Rs 8. Changing a price adds
 * a new window rather than overwriting the old one.
 */
export default async function MenuPage() {
  const context = await requireContext();
  const today = todayIST();
  const menu = await getMenuWithPrices(context.householdId);

  return (
    <div className="px-4 pb-24 pt-5">
      <Link
        href="/settings"
        className="tap -ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        Settings
      </Link>

      <h1 className="mb-1 mt-3 text-xl font-semibold tracking-tight">Menu</h1>
      <p className="mb-5 text-sm text-muted-foreground">
        Prices are kept per date, so old entries never change when a price goes up.
      </p>

      <div className="space-y-3">
        {menu.map((item) => {
          const price = resolvePriceOn(item, today);

          return (
            <div key={item.id} className="rounded-lg border bg-card">
              <div className="flex items-baseline justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold">{item.name}</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    per {item.unitLabel}
                    {item.allowsFractional ? " · halves allowed" : " · whole numbers only"}
                  </p>
                  {item.aliases.length > 0 ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      also called {item.aliases.join(", ")}
                    </p>
                  ) : null}
                </div>
                {price === null ? (
                  <span className="text-xs text-warn">no price today</span>
                ) : (
                  <Amount paise={price} size="lg" />
                )}
              </div>

              {item.prices.length > 1 ? (
                <details className="border-t">
                  <summary className="tap cursor-pointer px-4 py-2 text-xs text-muted-foreground">
                    Price history ({item.prices.length})
                  </summary>
                  <ul className="ruled border-t px-4">
                    {item.prices.map((p) => (
                      <li
                        key={`${p.effectiveFrom}-${p.unitPricePaise}`}
                        className="flex items-baseline justify-between py-2 text-xs"
                      >
                        <span className="text-muted-foreground">
                          from {formatDayShort(p.effectiveFrom, today)}
                          {p.effectiveTo ? ` to ${formatDayShort(p.effectiveTo, today)}` : " onwards"}
                        </span>
                        <Amount paise={p.unitPricePaise} size="sm" tone="muted" />
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}

              <div className="border-t px-4 py-2">
                <ChangePrice
                  menuItemId={item.id}
                  itemName={item.name}
                  today={today}
                  submit={changeMenuPrice}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-5">
        <AddMenuItem
          vendors={context.vendors}
          today={today}
          submit={addMenuItem}
        />
      </div>
    </div>
  );
}
