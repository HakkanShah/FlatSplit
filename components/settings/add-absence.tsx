"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/actions/errors";

/** Log a trip. Both dates are inclusive: a one-day trip has the same date twice. */
export function AddAbsence({
  members,
  today,
  submit,
}: {
  readonly members: readonly { id: string; displayName: string }[];
  readonly today: string;
  readonly submit: (input: unknown) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [memberId, setMemberId] = useState(members[0]?.id ?? "");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [error, setError] = useState<string | null>(null);

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await submit({
        memberId,
        startDate: start,
        endDate: end,
        note: null,
      });

      if (result.ok) {
        toast.success("Away days logged");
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
        Log time away
      </Button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-lg border bg-card p-4">
      <div className="space-y-1.5">
        <Label htmlFor="absence-member">Who</Label>
        <select
          id="absence-member"
          value={memberId}
          onChange={(e) => setMemberId(e.target.value)}
          className="h-9 w-full rounded-md border bg-background px-3 text-sm"
          required
        >
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.displayName}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="absence-start">From</Label>
          <Input
            id="absence-start"
            type="date"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="absence-end">To</Label>
          <Input
            id="absence-end"
            type="date"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            required
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Both days count as away. For a single day, use the same date twice.
      </p>

      {error ? (
        <p role="alert" className="rounded-md bg-debit-soft px-3 py-2 text-sm text-debit">
          {error}
        </p>
      ) : null}

      <div className="flex gap-2">
        <Button type="submit" disabled={pending} className="tap flex-1">
          {pending ? "Saving…" : "Log it"}
        </Button>
        <Button type="button" variant="ghost" className="tap" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
