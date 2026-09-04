import { createClient } from "@/lib/supabase/server";
import type { Paise } from "@/lib/money/paise";
import type { PricedMenuItem } from "@/lib/money/menu";
import { isDemoMode } from "@/lib/demo/mode";
import { demoMenuPriced, demoSerialisedMenu } from "@/lib/demo/reads";

/**
 * The menu, with its full price history.
 *
 * The whole history rather than just today's price, because the entry form
 * lets you change the date and must reprice the lines without a round trip --
 * and because an August meal has to be priced with August's roti, not
 * September's.
 */
export async function getMenuWithPrices(householdId: string): Promise<PricedMenuItem[]> {
  if (isDemoMode()) return demoMenuPriced();

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("menu_items")
    .select(
      `id, name, unit_label, allows_fractional, aliases, vendor_id,
       menu_prices ( unit_price_paise, effective_from, effective_to )`,
    )
    .eq("household_id", householdId)
    .eq("is_active", true)
    .order("name");

  if (error) throw error;

  return (data ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    unitLabel: item.unit_label,
    allowsFractional: item.allows_fractional,
    aliases: item.aliases,
    prices: [...(item.menu_prices ?? [])]
      // Newest first, so `resolvePriceOn` finds the most recent window that
      // covers a date before any older one that might also match.
      .sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1))
      .map((p) => ({
        unitPricePaise: BigInt(p.unit_price_paise) as Paise,
        effectiveFrom: p.effective_from,
        effectiveTo: p.effective_to,
      })),
  }));
}

/** Menu items belonging to a vendor, plus household-wide (home) items. */
export function itemsForVendor(
  items: readonly PricedMenuItem[],
  vendorId: string | null,
  vendorItemIds: ReadonlyMap<string, string | null>,
): PricedMenuItem[] {
  return items.filter((item) => {
    const owner = vendorItemIds.get(item.id) ?? null;
    return vendorId === null ? owner === null : owner === vendorId || owner === null;
  });
}

/**
 * Serialisable form of the menu for a Client Component.
 *
 * `bigint` cannot cross the RSC boundary, so paise travel as decimal strings
 * and are converted back with `toPaise` on the other side.
 */
export type SerialisedMenuItem = {
  readonly id: string;
  readonly name: string;
  readonly unitLabel: string;
  readonly allowsFractional: boolean;
  readonly aliases: readonly string[];
  readonly vendorId: string | null;
  readonly prices: readonly {
    readonly unitPricePaise: string;
    readonly effectiveFrom: string;
    readonly effectiveTo: string | null;
  }[];
};

export async function getSerialisedMenu(householdId: string): Promise<SerialisedMenuItem[]> {
  if (isDemoMode()) return demoSerialisedMenu();

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("menu_items")
    .select(
      `id, name, unit_label, allows_fractional, aliases, vendor_id,
       menu_prices ( unit_price_paise, effective_from, effective_to )`,
    )
    .eq("household_id", householdId)
    .eq("is_active", true)
    .order("name");

  if (error) throw error;

  return (data ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    unitLabel: item.unit_label,
    allowsFractional: item.allows_fractional,
    aliases: item.aliases,
    vendorId: item.vendor_id,
    prices: [...(item.menu_prices ?? [])]
      .sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1))
      .map((p) => ({
        unitPricePaise: String(p.unit_price_paise),
        effectiveFrom: p.effective_from,
        effectiveTo: p.effective_to,
      })),
  }));
}
