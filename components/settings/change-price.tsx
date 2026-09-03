"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/actions/errors";

/**
 * Change an item's price from a date onwards.
 *
 * This never edits the existing price row. It closes the current window the
 * day before the new one opens and inserts a new one, so entries already
 * written against the old price keep it forever.
 */
export function ChangePrice({
  menuItemId,
  itemName,
  today,
  submit,
}: {
  readonly menuItemId: string;
  readonly itemName: string;
  readonly today: string;
  readonly submit: (
    menuItemId: string,
    price: string,
    effectiveFrom: string,
  ) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [price, setPrice] = useState("");
  const [from, setFrom] = useState(today);
  const [error, setError] = useState<string | null>(null);

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await submit(menuItemId, price.trim(), from);
      if (result.ok) {
        toast.success(`${itemName} repriced`);
        setPrice("");
        setOpen(false);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="tap w-full text-left text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        Change price
      </button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 py-2">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`price-${menuItemId}`} className="text-xs">
            New price
          </Label>
          <Input
            id={`price-${menuItemId}`}
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="num h-9"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`from-${menuItemId}`} className="text-xs">
            From
          </Label>
          <Input
            id={`from-${menuItemId}`}
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="h-9"
            required
          />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Entries before this date keep the old price.
      </p>

      {error ? (
        <p role="alert" className="rounded-md bg-debit-soft px-3 py-2 text-xs text-debit">
          {error}
        </p>
      ) : null}

      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending} className="tap flex-1">
          {pending ? "Saving…" : "Save price"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="tap"
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
