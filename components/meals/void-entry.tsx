"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import type { ActionResult } from "@/lib/actions/errors";

/**
 * Void an entry.
 *
 * Nothing is ever hard-deleted: the rows stay, the entry stops counting, and
 * an audit row records who did it and why. The reason is required -- a voided
 * entry with no explanation is the thing people argue about three weeks later.
 *
 * Voiding is admin-only, enforced by RLS. The button is hidden for everyone
 * else rather than shown and then failing, but the policy is the real gate.
 */
export function VoidEntry({
  entryId,
  description,
  isAdmin,
  submit,
}: {
  readonly entryId: string;
  readonly description: string;
  readonly isAdmin: boolean;
  readonly submit: (id: string, reason: string) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <p className="text-center text-xs text-muted-foreground">
        An admin can void this entry.
      </p>
    );
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await submit(entryId, reason.trim());
      if (result.ok) {
        toast.success("Entry voided");
        setOpen(false);
        router.push("/");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger
        render={
          <Button variant="outline" className="tap w-full text-destructive">
            Void this entry
          </Button>
        }
      />

      <DrawerContent>
        <form onSubmit={onSubmit}>
          <DrawerHeader>
            <DrawerTitle>Void {description}</DrawerTitle>
            <DrawerDescription>
              It stops counting toward anyone&rsquo;s balance, but stays on the record. Balances
              return to exactly what they were before this entry.
            </DrawerDescription>
          </DrawerHeader>

          <div className="space-y-2 px-4">
            <Label htmlFor={`void-reason-${entryId}`}>Why?</Label>
            <Input
              id={`void-reason-${entryId}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ordered twice by mistake"
              maxLength={200}
              required
            />

            {error ? (
              <p role="alert" className="rounded-md bg-debit-soft px-3 py-2 text-sm text-debit">
                {error}
              </p>
            ) : null}
          </div>

          <DrawerFooter>
            <Button
              type="submit"
              size="lg"
              variant="destructive"
              className="tap h-12"
              disabled={pending || reason.trim() === ""}
            >
              {pending ? "Voiding…" : "Void it"}
            </Button>
            <DrawerClose
              render={
                <Button type="button" variant="ghost" className="tap">
                  Keep it
                </Button>
              }
            />
          </DrawerFooter>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
