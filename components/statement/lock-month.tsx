"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock, LockOpen } from "lucide-react";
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
 * Lock or reopen a month.
 *
 * Both are deliberately a two-step confirmation rather than a toggle. Locking
 * says "everyone has seen these numbers"; unlocking reopens figures people
 * have already paid against, so it asks for a reason and that reason lands in
 * the audit log.
 */
export function LockMonthButton({
  month,
  monthLabel,
  isLocked,
  lockedAt,
  lock,
  unlock,
}: {
  readonly month: string;
  readonly monthLabel: string;
  readonly isLocked: boolean;
  readonly lockedAt: string | null;
  readonly lock: (month: string) => Promise<ActionResult>;
  readonly unlock: (month: string, reason: string) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  function run(fn: () => Promise<ActionResult>, successMessage: string) {
    setError(null);
    startTransition(async () => {
      const result = await fn();
      if (result.ok) {
        toast.success(successMessage);
        setOpen(false);
        setReason("");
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
          <Button variant="outline" className="tap w-full">
            {isLocked ? (
              <LockOpen className="size-4" aria-hidden="true" />
            ) : (
              <Lock className="size-4" aria-hidden="true" />
            )}
            {isLocked ? "Reopen this month" : "Lock this month"}
          </Button>
        }
      />

      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>
            {isLocked ? `Reopen ${monthLabel}` : `Lock ${monthLabel}`}
          </DrawerTitle>
          <DrawerDescription>
            {isLocked
              ? `Locked on ${lockedAt ? new Date(lockedAt).toLocaleDateString("en-IN") : "an earlier date"}. Reopening lets people change numbers everyone has already settled against.`
              : "Freezes every entry in this month. The statement is snapshotted first, so it stays readable exactly as it is now."}
          </DrawerDescription>
        </DrawerHeader>

        <div className="space-y-4 px-4">
          {isLocked ? (
            <div className="space-y-1.5">
              <Label htmlFor="unlock-reason">Why are you reopening it?</Label>
              <Input
                id="unlock-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Missed a dinner on the 14th"
                maxLength={200}
              />
              <p className="text-xs text-muted-foreground">
                This goes into the audit log with your name.
              </p>
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-md bg-debit-soft px-3 py-2 text-sm text-debit">
              {error}
            </p>
          ) : null}
        </div>

        <DrawerFooter>
          <Button
            size="lg"
            className="tap h-12"
            disabled={pending || (isLocked && reason.trim() === "")}
            onClick={() =>
              isLocked
                ? run(() => unlock(month, reason), `${monthLabel} reopened`)
                : run(() => lock(month), `${monthLabel} locked`)
            }
          >
            {pending ? "Working…" : isLocked ? "Reopen it" : "Lock it"}
          </Button>
          <DrawerClose
            render={
              <Button type="button" variant="ghost" className="tap">
                Cancel
              </Button>
            }
          />
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
