"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/actions/errors";

/**
 * Add a guest.
 *
 * Guests are members with `is_resident = false`: they appear in food entries
 * for the days they stayed and never receive a bill share. A departure date is
 * expected but not required, because people say "a few days" and mean it.
 */
export function AddGuest({
  today,
  submit,
}: {
  readonly today: string;
  readonly submit: (input: unknown) => Promise<ActionResult<{ memberId: string }>>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await submit({
        displayName: name.trim(),
        isResident: false,
        joinedOn: from,
        leftOn: to === "" ? null : to,
      });

      if (result.ok) {
        toast.success(`${name.trim()} added as a guest`);
        setName("");
        setTo("");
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
        Add a guest
      </Button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-lg border bg-card p-4">
      <div className="space-y-1.5">
        <Label htmlFor="guest-name">Name</Label>
        <Input
          id="guest-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Rahul"
          required
          maxLength={60}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="guest-from">Arrives</Label>
          <Input
            id="guest-from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="guest-to">Leaves (optional)</Label>
          <Input id="guest-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>

      {error ? (
        <p role="alert" className="rounded-md bg-debit-soft px-3 py-2 text-sm text-debit">
          {error}
        </p>
      ) : null}

      <div className="flex gap-2">
        <Button type="submit" disabled={pending} className="tap flex-1">
          {pending ? "Adding…" : "Add guest"}
        </Button>
        <Button type="button" variant="ghost" className="tap" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
