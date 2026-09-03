"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { ActionResult } from "@/lib/actions/errors";

/**
 * Add an item to the menu.
 *
 * `allowsFractional` is the field that matters and is easy to get wrong: a
 * plate can be half, a roti cannot. It is what lets the parser reject "aadha
 * roti" instead of quietly pricing half a piece of bread.
 */
export function AddMenuItem({
  vendors,
  today,
  submit,
}: {
  readonly vendors: readonly { id: string; name: string }[];
  readonly today: string;
  readonly submit: (input: unknown) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState("");
  const [vendorId, setVendorId] = useState(vendors[0]?.id ?? "");
  const [unitLabel, setUnitLabel] = useState("piece");
  const [allowsFractional, setAllowsFractional] = useState(false);
  const [aliases, setAliases] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await submit({
        vendorId: vendorId === "" ? null : vendorId,
        name: name.trim(),
        unitLabel: unitLabel.trim() || "piece",
        allowsFractional,
        aliases: aliases
          .split(",")
          .map((a) => a.trim())
          .filter((a) => a !== ""),
        price: price.trim(),
        effectiveFrom: today,
      });

      if (result.ok) {
        toast.success(`${name.trim()} added`);
        setName("");
        setAliases("");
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
      <Button variant="outline" className="tap w-full" onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden="true" />
        Add a menu item
      </Button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-lg border bg-card p-4">
      <div className="space-y-1.5">
        <Label htmlFor="item-name">Name</Label>
        <Input
          id="item-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="egg rice"
          required
          maxLength={60}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="item-price">Price</Label>
          <Input
            id="item-price"
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="55.00"
            className="num"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="item-unit">Unit</Label>
          <Input
            id="item-unit"
            value={unitLabel}
            onChange={(e) => setUnitLabel(e.target.value)}
            placeholder="plate"
            maxLength={20}
          />
        </div>
      </div>

      {vendors.length > 0 ? (
        <div className="space-y-1.5">
          <Label htmlFor="item-vendor">From</Label>
          <select
            id="item-vendor"
            value={vendorId}
            onChange={(e) => setVendorId(e.target.value)}
            className="h-9 w-full rounded-md border bg-background px-3 text-sm"
          >
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
            <option value="">Home kitchen</option>
          </select>
        </div>
      ) : null}

      <div className="flex items-start justify-between gap-4 rounded-md border p-3">
        <div>
          <Label htmlFor="item-fractional" className="text-sm">
            Can be halved
          </Label>
          <p className="mt-0.5 text-xs text-muted-foreground">
            A plate can be half. A roti cannot.
          </p>
        </div>
        <Switch
          id="item-fractional"
          checked={allowsFractional}
          onCheckedChange={setAllowsFractional}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="item-aliases">Other names (optional)</Label>
        <Input
          id="item-aliases"
          value={aliases}
          onChange={(e) => setAliases(e.target.value)}
          placeholder="rooti, ruti, chapati"
        />
        <p className="text-xs text-muted-foreground">
          Comma separated. These help match what people actually type.
        </p>
      </div>

      {error ? (
        <p role="alert" className="rounded-md bg-debit-soft px-3 py-2 text-sm text-debit">
          {error}
        </p>
      ) : null}

      <div className="flex gap-2">
        <Button type="submit" disabled={pending} className="tap flex-1">
          {pending ? "Adding…" : "Add item"}
        </Button>
        <Button type="button" variant="ghost" className="tap" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
