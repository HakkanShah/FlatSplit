"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Amount } from "@/components/money/amount";
import { cn } from "@/lib/utils";
import { toPaise, type Paise } from "@/lib/money/paise";
import { lineTotal, quantityDelta } from "@/lib/money/pricing";
import { splitByWeights } from "@/lib/money/split";
import { resolvePriceOn } from "@/lib/money/menu";
import type { SerialisedMenuItem } from "@/lib/data/menu";
import type { ActionResult } from "@/lib/actions/errors";

/**
 * Manual meal entry.
 *
 * This form is the app's floor: every AI action has a form equivalent, and with
 * the model switched off entirely this screen still fully replaces the paper
 * ledger. It is also where the Edit button on the confirm sheet lands.
 *
 * The split preview is computed with the *same* money engine the server uses,
 * so what you see before you save is what gets saved. It is still only a
 * preview -- the server recomputes from `menu_prices` and its own arithmetic.
 */

export type MealFormMember = {
  readonly id: string;
  readonly displayName: string;
  readonly isResident: boolean;
};

export type MealFormProps = {
  readonly members: readonly MealFormMember[];
  readonly menu: readonly SerialisedMenuItem[];
  readonly vendors: readonly { id: string; name: string }[];
  readonly defaultDate: string;
  readonly defaultMealType: "lunch" | "dinner" | "other";
  readonly defaultVendorId: string | null;
  /** Carried over from the input bar, saved verbatim for auditing. */
  readonly rawInput: string | null;
  readonly submit: (input: unknown) => Promise<ActionResult<{ mealId: string }>>;
  readonly submitLabel?: string;
};

type DraftLine = {
  readonly key: string;
  menuItemId: string | null;
  description: string;
  /** Kept as a string so a half-typed "1." does not collapse to 1. */
  quantity: string;
  priceOverride: string;
  perMember: Record<string, string>;
};

let lineCounter = 0;
const nextKey = () => `line-${++lineCounter}`;

function blankLine(): DraftLine {
  return {
    key: nextKey(),
    menuItemId: null,
    description: "",
    quantity: "",
    priceOverride: "",
    perMember: {},
  };
}

const num = (value: string): number => {
  const parsed = Number.parseFloat(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
};

export function MealForm({
  members,
  menu,
  vendors,
  defaultDate,
  defaultMealType,
  defaultVendorId,
  rawInput,
  submit,
  submitLabel = "Save meal",
}: MealFormProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [mealDate, setMealDate] = useState(defaultDate);
  const [mealType, setMealType] = useState(defaultMealType);
  const [source, setSource] = useState<"vendor" | "home_cooked">(
    defaultVendorId ? "vendor" : vendors.length > 0 ? "vendor" : "home_cooked",
  );
  const [vendorId, setVendorId] = useState<string | null>(defaultVendorId ?? vendors[0]?.id ?? null);
  const [paidBy, setPaidBy] = useState<string>("");
  const [lines, setLines] = useState<DraftLine[]>([blankLine()]);
  const [error, setError] = useState<string | null>(null);

  const availableItems = useMemo(
    () =>
      menu.filter((item) =>
        source === "vendor" ? item.vendorId === vendorId || item.vendorId === null : item.vendorId === null,
      ),
    [menu, source, vendorId],
  );

  /** Price each line and split it, exactly as the server will. */
  const priced = useMemo(() => {
    return lines.map((line) => {
      const item = menu.find((i) => i.id === line.menuItemId);

      const menuPrice = item
        ? resolvePriceOn(
            {
              prices: item.prices.map((p) => ({
                unitPricePaise: toPaise(p.unitPricePaise),
                effectiveFrom: p.effectiveFrom,
                effectiveTo: p.effectiveTo,
              })),
            },
            mealDate,
          )
        : null;

      const overridePaise =
        line.priceOverride.trim() === ""
          ? null
          : safe(() => toPaise(BigInt(Math.round(num(line.priceOverride) * 100))));

      const unitPrice = overridePaise ?? menuPrice;
      const quantity = num(line.quantity);

      const weights = members
        .map((m) => ({ memberId: m.id, weight: num(line.perMember[m.id] ?? "") }))
        .filter((w) => w.weight > 0);

      const balance = quantityDelta(quantity, weights);
      const total = unitPrice !== null ? safe(() => lineTotal(quantity, unitPrice)) : null;

      const shares =
        total !== null && balance.balanced && weights.length > 0
          ? safe(() => splitByWeights(total, weights))
          : null;

      return {
        line,
        item,
        menuPrice,
        unitPrice,
        quantity,
        balance,
        total,
        shares,
        /** The user typed a price that disagrees with the menu. */
        priceDiffers:
          overridePaise !== null && menuPrice !== null && overridePaise !== menuPrice,
      };
    });
  }, [lines, menu, members, mealDate]);

  const mealTotal = priced.reduce<bigint>((acc, p) => acc + (p.total ?? 0n), 0n);

  const perPersonTotals = useMemo(() => {
    const totals = new Map<string, bigint>();
    for (const p of priced) {
      for (const share of p.shares ?? []) {
        totals.set(share.memberId, (totals.get(share.memberId) ?? 0n) + share.amountPaise);
      }
    }
    return totals;
  }, [priced]);

  const blockers = priced.filter((p) => p.quantity > 0 && !p.balance.balanced);
  const missingPrices = priced.filter((p) => p.quantity > 0 && p.unitPrice === null);
  const canSubmit =
    !pending &&
    priced.some((p) => p.quantity > 0) &&
    blockers.length === 0 &&
    missingPrices.length === 0;

  function updateLine(key: string, patch: Partial<DraftLine>) {
    setLines((current) => current.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  /** The one-tap escape from a quantity mismatch. Never applied automatically. */
  function shareRemainder(key: string) {
    setLines((current) =>
      current.map((line) => {
        if (line.key !== key) return line;

        const eaters = members.filter((m) => num(line.perMember[m.id] ?? "") > 0);
        const participants = eaters.length > 0 ? eaters : members;
        const missing = num(line.quantity) - participants.reduce(
          (a, m) => a + num(line.perMember[m.id] ?? ""),
          0,
        );
        if (missing <= 0 || participants.length === 0) return line;

        // Distribute in hundredths with the same largest-remainder rule the
        // money engine uses, so the quantities stay exact at two decimals.
        const extra = splitByWeights(
          BigInt(Math.round(missing * 100)) as Paise,
          participants.map((m) => ({ memberId: m.id, weight: 1 })),
        );

        const perMember = { ...line.perMember };
        for (const share of extra) {
          const current = num(perMember[share.memberId] ?? "");
          perMember[share.memberId] = String(
            Number((current + Number(share.amountPaise) / 100).toFixed(2)),
          );
        }
        return { ...line, perMember };
      }),
    );
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const payload = {
      mealDate,
      mealType,
      source,
      vendorId: source === "vendor" ? vendorId : null,
      paidByMemberId: paidBy === "" ? null : paidBy,
      note: null,
      rawInput,
      lines: priced
        .filter((p) => p.quantity > 0)
        .map((p) => ({
          menuItemId: p.line.menuItemId,
          description: p.line.description.trim() || p.item?.name || "item",
          quantity: p.quantity,
          unitPriceOverride: p.line.priceOverride.trim() === "" ? null : p.line.priceOverride.trim(),
          perMember: members
            .map((m) => ({ memberId: m.id, quantity: num(p.line.perMember[m.id] ?? "") }))
            .filter((w) => w.quantity > 0),
        })),
    };

    startTransition(async () => {
      const result = await submit(payload);
      if (result.ok) {
        toast.success("Saved");
        router.push("/");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6 pb-28">
      <section className="space-y-4 rounded-lg border bg-card p-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="meal-date">Date</Label>
            <Input
              id="meal-date"
              type="date"
              value={mealDate}
              onChange={(e) => setMealDate(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="meal-type">Meal</Label>
            <select
              id="meal-type"
              value={mealType}
              onChange={(e) => setMealType(e.target.value as typeof mealType)}
              className="h-9 w-full rounded-md border bg-background px-3 text-sm"
            >
              <option value="lunch">Lunch</option>
              <option value="dinner">Dinner</option>
              <option value="other">Other</option>
            </select>
          </div>
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-medium">Where from</legend>
          <div className="flex gap-2">
            {vendors.map((vendor) => (
              <button
                key={vendor.id}
                type="button"
                onClick={() => {
                  setSource("vendor");
                  setVendorId(vendor.id);
                }}
                aria-pressed={source === "vendor" && vendorId === vendor.id}
                className={cn(
                  "tap rounded-md border px-3 py-2 text-sm transition-colors",
                  source === "vendor" && vendorId === vendor.id
                    ? "border-primary bg-accent text-accent-foreground"
                    : "hover:bg-muted",
                )}
              >
                {vendor.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setSource("home_cooked");
                setVendorId(null);
              }}
              aria-pressed={source === "home_cooked"}
              className={cn(
                "tap rounded-md border px-3 py-2 text-sm transition-colors",
                source === "home_cooked"
                  ? "border-primary bg-accent text-accent-foreground"
                  : "hover:bg-muted",
              )}
            >
              Cooked at home
            </button>
          </div>
        </fieldset>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold">What was ordered</h2>

        {priced.map((p, index) => (
          <LineEditor
            key={p.line.key}
            index={index}
            line={p.line}
            item={p.item}
            items={availableItems}
            members={members}
            unitPrice={p.unitPrice}
            menuPrice={p.menuPrice}
            total={p.total}
            balance={p.balance}
            shares={p.shares}
            priceDiffers={p.priceDiffers}
            onChange={(patch) => updateLine(p.line.key, patch)}
            onShareRemainder={() => shareRemainder(p.line.key)}
            onRemove={
              lines.length > 1
                ? () => setLines((c) => c.filter((l) => l.key !== p.line.key))
                : undefined
            }
          />
        ))}

        <Button
          type="button"
          variant="outline"
          className="tap w-full"
          onClick={() => setLines((c) => [...c, blankLine()])}
        >
          <Plus className="size-4" aria-hidden="true" />
          Add another item
        </Button>
      </section>

      <section className="space-y-3 rounded-lg border bg-card p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">This meal</h2>
          <Amount paise={mealTotal} size="lg" />
        </div>

        <div className="ruled border-t">
          {members
            .filter((m) => (perPersonTotals.get(m.id) ?? 0n) > 0n)
            .map((m) => (
              <div key={m.id} className="flex items-baseline justify-between py-2">
                <span className="text-sm">{m.displayName}</span>
                <Amount paise={perPersonTotals.get(m.id) ?? 0n} />
              </div>
            ))}
          {perPersonTotals.size === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">
              Add quantities per person to see the split.
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5 border-t pt-3">
          <Label htmlFor="paid-by">Who paid (optional)</Label>
          <select
            id="paid-by"
            value={paidBy}
            onChange={(e) => setPaidBy(e.target.value)}
            className="h-9 w-full rounded-md border bg-background px-3 text-sm"
          >
            <option value="">Nobody yet — vendor bills at month end</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
          </select>
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-md bg-debit-soft px-4 py-3 text-sm text-debit">
          {error}
        </p>
      ) : null}

      {/* Primary action pinned low, reachable one-handed. */}
      <div
        className="fixed inset-x-0 bottom-16 z-30 border-t bg-background/95 px-4 py-3 backdrop-blur"
        style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto flex max-w-lg items-center gap-3">
          <div className="flex-1">
            <p className="text-xs text-muted-foreground">Meal total</p>
            <Amount paise={mealTotal} size="lg" />
          </div>
          <Button type="submit" size="lg" disabled={!canSubmit} className="tap h-12 px-6">
            {pending ? "Saving…" : submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}

function LineEditor({
  index,
  line,
  item,
  items,
  members,
  unitPrice,
  menuPrice,
  total,
  balance,
  shares,
  priceDiffers,
  onChange,
  onShareRemainder,
  onRemove,
}: {
  readonly index: number;
  readonly line: DraftLine;
  readonly item: SerialisedMenuItem | undefined;
  readonly items: readonly SerialisedMenuItem[];
  readonly members: readonly MealFormMember[];
  readonly unitPrice: Paise | null;
  readonly menuPrice: Paise | null;
  readonly total: Paise | null;
  readonly balance: ReturnType<typeof quantityDelta>;
  readonly shares: ReturnType<typeof splitByWeights> | null;
  readonly priceDiffers: boolean;
  readonly onChange: (patch: Partial<DraftLine>) => void;
  readonly onShareRemainder: () => void;
  readonly onRemove?: (() => void) | undefined;
}) {
  const quantity = Number.parseFloat(line.quantity) || 0;
  const fractionalNotAllowed =
    item !== undefined && !item.allowsFractional && !Number.isInteger(quantity);

  return (
    <div className="rounded-lg border bg-card">
      <div className="flex items-start gap-2 border-b p-3">
        <div className="flex-1 space-y-2">
          <Label htmlFor={`item-${line.key}`} className="sr-only">
            Item {index + 1}
          </Label>
          <select
            id={`item-${line.key}`}
            value={line.menuItemId ?? ""}
            onChange={(e) => {
              const id = e.target.value || null;
              const picked = items.find((i) => i.id === id);
              onChange({ menuItemId: id, description: picked?.name ?? line.description });
            }}
            className="h-9 w-full rounded-md border bg-background px-3 text-sm"
          >
            <option value="">Something else…</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>

          {line.menuItemId === null ? (
            <Input
              placeholder="What was it?"
              value={line.description}
              onChange={(e) => onChange({ description: e.target.value })}
              maxLength={120}
            />
          ) : null}
        </div>

        {onRemove ? (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove item ${index + 1}`}
            className="tap flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive"
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-3 border-b p-3">
        <div className="space-y-1.5">
          <Label htmlFor={`qty-${line.key}`}>
            Quantity {item ? <span className="text-muted-foreground">({item.unitLabel})</span> : null}
          </Label>
          <Input
            id={`qty-${line.key}`}
            inputMode="decimal"
            placeholder="13"
            value={line.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            className="num"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`price-${line.key}`}>
            Unit price{" "}
            {menuPrice !== null && line.priceOverride.trim() === "" ? (
              <span className="text-muted-foreground">(from menu)</span>
            ) : null}
          </Label>
          <Input
            id={`price-${line.key}`}
            inputMode="decimal"
            placeholder={menuPrice !== null ? (Number(menuPrice) / 100).toFixed(2) : "0.00"}
            value={line.priceOverride}
            onChange={(e) => onChange({ priceOverride: e.target.value })}
            className="num"
          />
        </div>
      </div>

      {/* Per-person quantities: the granular truth the whole ledger rests on. */}
      <fieldset className="border-b p-3">
        <legend className="mb-2 text-xs font-medium text-muted-foreground">
          Who ate how much
        </legend>
        <div className="space-y-2">
          {members.map((m) => {
            const share = shares?.find((s) => s.memberId === m.id);
            return (
              <div key={m.id} className="flex items-center gap-3">
                <Label htmlFor={`q-${line.key}-${m.id}`} className="flex-1 text-sm font-normal">
                  {m.displayName}
                </Label>
                <Input
                  id={`q-${line.key}-${m.id}`}
                  inputMode="decimal"
                  placeholder="0"
                  value={line.perMember[m.id] ?? ""}
                  onChange={(e) =>
                    onChange({ perMember: { ...line.perMember, [m.id]: e.target.value } })
                  }
                  className="num h-9 w-20 text-right"
                />
                <span className="w-20 text-right">
                  {share ? <Amount paise={share.amountPaise} size="sm" tone="muted" /> : null}
                </span>
              </div>
            );
          })}
        </div>
      </fieldset>

      <div className="space-y-2 p-3">
        {quantity > 0 && !balance.balanced ? (
          <Warning>
            <span>
              The per-person amounts are{" "}
              {balance.delta > 0 ? "short by" : "over by"}{" "}
              <strong className="num">{Math.abs(balance.delta)}</strong>.
            </span>
            {balance.delta > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="tap mt-2"
                onClick={onShareRemainder}
              >
                Share the rest equally
              </Button>
            ) : null}
          </Warning>
        ) : null}

        {fractionalNotAllowed ? (
          <Warning>
            A {item?.name} cannot be split into fractions — use a whole number.
          </Warning>
        ) : null}

        {quantity > 0 && unitPrice === null ? (
          <Warning>This item has no price for that date. Enter one above.</Warning>
        ) : null}

        {priceDiffers && menuPrice !== null ? (
          <Warning>
            The menu says <Amount paise={menuPrice} size="sm" /> — you entered something else. This
            order uses your price; the menu is unchanged.
          </Warning>
        ) : null}

        <div className="flex items-baseline justify-between pt-1">
          <span className="text-xs text-muted-foreground">Line total</span>
          <Amount paise={total ?? 0n} />
        </div>
      </div>
    </div>
  );
}

function Warning({ children }: { readonly children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="flex gap-2 rounded-md bg-warn-soft px-3 py-2 text-xs text-foreground"
    >
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

/** Preview maths must never throw the form away mid-keystroke. */
function safe<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}
