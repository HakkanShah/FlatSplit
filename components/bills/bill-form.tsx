"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Amount } from "@/components/money/amount";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/actions/errors";
import type { SplitPreview } from "@/lib/actions/bills";

/**
 * Adding a bill, with the split previewed live as the rule changes.
 *
 * The preview is computed on the server rather than in the browser, because
 * present-day weights depend on the absence table -- the client does not have
 * it, and shipping the whole roster's movements to the browser to avoid one
 * round trip would be the wrong trade.
 */

const CATEGORIES = [
  { value: "rent", label: "Rent", rule: "equal" },
  { value: "electricity", label: "Electricity", rule: "by_present_days" },
  { value: "gas_cylinder", label: "Gas cylinder", rule: "by_present_days" },
  { value: "wifi", label: "Wifi", rule: "by_present_days" },
  { value: "water", label: "Water", rule: "by_present_days" },
  { value: "grocery", label: "Grocery", rule: "equal" },
  { value: "other", label: "Other", rule: "equal" },
] as const;

const RULES = [
  { value: "equal", label: "Equally", hint: "Every resident pays the same" },
  { value: "by_present_days", label: "By days here", hint: "Absences reduce the share" },
  { value: "custom", label: "Custom", hint: "Set the weights yourself" },
] as const;

export type BillFormProps = {
  readonly members: readonly { id: string; displayName: string; isResident: boolean }[];
  readonly defaultPeriodStart: string;
  readonly defaultPeriodEnd: string;
  readonly preview: (input: unknown) => Promise<
    ActionResult<{ shares: SplitPreview[]; totalPaise: string }>
  >;
  readonly submit: (input: unknown) => Promise<ActionResult<{ billId: string }>>;
};

export function BillForm({
  members,
  defaultPeriodStart,
  defaultPeriodEnd,
  preview,
  submit,
}: BillFormProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [category, setCategory] = useState<(typeof CATEGORIES)[number]["value"]>("electricity");
  const [label, setLabel] = useState("");
  const [total, setTotal] = useState("");
  const [periodStart, setPeriodStart] = useState(defaultPeriodStart);
  const [periodEnd, setPeriodEnd] = useState(defaultPeriodEnd);
  const [splitRule, setSplitRule] = useState<"equal" | "by_present_days" | "custom">(
    "by_present_days",
  );
  const [paidBy, setPaidBy] = useState("");
  const [customWeights, setCustomWeights] = useState<Record<string, string>>({});

  const [shares, setShares] = useState<SplitPreview[]>([]);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const payload = {
    category,
    label: label.trim() || defaultLabel(category, periodStart),
    periodStart,
    periodEnd,
    total: total.trim(),
    paidByMemberId: paidBy === "" ? null : paidBy,
    splitRule,
    customWeights:
      splitRule === "custom"
        ? members.map((m) => ({
            memberId: m.id,
            weight: Number.parseFloat(customWeights[m.id] ?? "0") || 0,
          }))
        : null,
    note: null,
    rawInput: null,
  };

  const previewKey = JSON.stringify(payload);

  // Re-price whenever anything that affects the split changes. Debounced so
  // typing an amount does not fire a request per keystroke, and guarded by a
  // cancellation flag so a slow response cannot overwrite a newer one.
  useEffect(() => {
    // Nothing to price yet. Return without touching state -- the empty case is
    // derived at render (`visibleShares`) rather than written here, so this
    // effect never causes a synchronous cascading re-render.
    if (total.trim() === "") return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await preview(JSON.parse(previewKey));
      if (cancelled) return;

      if (result.ok) {
        setShares(result.data.shares);
        setPreviewError(null);
      } else {
        setShares([]);
        setPreviewError(result.error);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [previewKey, preview, total]);

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await submit(payload);
      if (result.ok) {
        toast.success("Bill added");
        router.push("/bills");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  // Clearing the amount hides the previous split immediately, without an
  // effect having to reach in and blank the state.
  const visibleShares = total.trim() === "" ? [] : shares;
  const visibleError = total.trim() === "" ? null : previewError;
  const sharesTotal = visibleShares.reduce<bigint>((a, s) => a + BigInt(s.amountPaise), 0n);

  return (
    <form onSubmit={onSubmit} className="space-y-6 pb-28">
      <section className="space-y-4 rounded-lg border bg-card p-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">What is it</legend>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => {
                  setCategory(c.value);
                  setSplitRule(c.rule);
                }}
                aria-pressed={category === c.value}
                className={cn(
                  "tap rounded-md border px-3 py-2 text-sm transition-colors",
                  category === c.value
                    ? "border-primary bg-accent text-accent-foreground"
                    : "hover:bg-muted",
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="space-y-1.5">
          <Label htmlFor="bill-total">Amount</Label>
          <Input
            id="bill-total"
            inputMode="decimal"
            placeholder="3120.00"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            className="num text-lg"
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="period-start">Covers from</Label>
            <Input
              id="period-start"
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="period-end">to</Label>
            <Input
              id="period-end"
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="bill-label">Label (optional)</Label>
          <Input
            id="bill-label"
            placeholder={defaultLabel(category, periodStart)}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={80}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="bill-paid-by">Who paid</Label>
          <select
            id="bill-paid-by"
            value={paidBy}
            onChange={(e) => setPaidBy(e.target.value)}
            className="h-9 w-full rounded-md border bg-background px-3 text-sm"
          >
            <option value="">Not paid yet</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border bg-card p-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Split it</legend>
          <div className="grid gap-2">
            {RULES.map((r) => (
              <button
                key={r.value}
                type="button"
                onClick={() => setSplitRule(r.value)}
                aria-pressed={splitRule === r.value}
                className={cn(
                  "tap flex items-baseline justify-between gap-3 rounded-md border px-3 py-2.5 text-left transition-colors",
                  splitRule === r.value
                    ? "border-primary bg-accent text-accent-foreground"
                    : "hover:bg-muted",
                )}
              >
                <span className="text-sm font-medium">{r.label}</span>
                <span className="text-xs text-muted-foreground">{r.hint}</span>
              </button>
            ))}
          </div>
        </fieldset>

        {splitRule === "custom" ? (
          <div className="space-y-2 border-t pt-3">
            {members.map((m) => (
              <div key={m.id} className="flex items-center gap-3">
                <Label htmlFor={`w-${m.id}`} className="flex-1 text-sm font-normal">
                  {m.displayName}
                </Label>
                <Input
                  id={`w-${m.id}`}
                  inputMode="decimal"
                  placeholder="0"
                  value={customWeights[m.id] ?? ""}
                  onChange={(e) =>
                    setCustomWeights((c) => ({ ...c, [m.id]: e.target.value }))
                  }
                  className="num h-9 w-24 text-right"
                />
              </div>
            ))}
          </div>
        ) : null}

        {/* Live split preview -- the thing that makes the rule legible. */}
        <div className="border-t pt-3">
          {visibleError ? (
            <p role="alert" className="rounded-md bg-warn-soft px-3 py-2 text-sm">
              {visibleError}
            </p>
          ) : visibleShares.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Enter an amount to see who owes what.
            </p>
          ) : (
            <>
              <div className="ruled">
                {visibleShares.map((s) => (
                  <div key={s.memberId} className="flex items-baseline justify-between py-2">
                    <span className="text-sm">
                      {s.displayName}
                      {splitRule === "by_present_days" ? (
                        <span className="ml-2 text-xs text-muted-foreground">
                          <span className="num">{s.weight}</span> days
                        </span>
                      ) : null}
                    </span>
                    <Amount paise={s.amountPaise} />
                  </div>
                ))}
              </div>
              <div className="mt-2 flex items-baseline justify-between border-t pt-2">
                <span className="text-xs text-muted-foreground">Adds up to</span>
                <Amount paise={sharesTotal} size="lg" />
              </div>
            </>
          )}
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-md bg-debit-soft px-4 py-3 text-sm text-debit">
          {error}
        </p>
      ) : null}

      <div
        className="fixed inset-x-0 bottom-16 z-30 border-t bg-background/95 px-4 py-3 backdrop-blur"
        style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto max-w-lg">
          <Button
            type="submit"
            size="lg"
            disabled={pending || visibleShares.length === 0}
            className="tap h-12 w-full"
          >
            {pending ? "Saving…" : "Add bill"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function defaultLabel(category: string, periodStart: string): string {
  const month = new Date(`${periodStart}T00:00:00Z`).toLocaleString("en-IN", {
    month: "long",
    timeZone: "UTC",
  });
  const name = CATEGORIES.find((c) => c.value === category)?.label ?? "Bill";
  return `${month} ${name.toLowerCase()}`;
}
