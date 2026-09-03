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
import { Amount } from "@/components/money/amount";
import { toPaise } from "@/lib/money/paise";
import type { ActionResult } from "@/lib/actions/errors";

/**
 * "Record payment" on a settlement row.
 *
 * A drawer rather than a dialog: it comes up from the bottom, within thumb
 * reach, which is where a confirmation belongs on a phone.
 *
 * The amount is prefilled from the settlement but editable, because part
 * payments are normal ("I'll give you 500 now and the rest on Friday") and a
 * form that only accepts the exact figure would push people back to paper.
 *
 * A UPI deep link is offered where the recipient has a VPA on file. It is a
 * convenience, not the record: tapping it opens a payment app, and the user
 * still confirms here that the money moved. Nothing in this app moves money
 * on anyone's behalf.
 */
export function RecordPaymentButton({
  fromMemberId,
  toMemberId,
  fromName,
  toName,
  amountPaise,
  today,
  submit,
}: {
  readonly fromMemberId: string;
  readonly toMemberId: string;
  readonly fromName: string;
  readonly toName: string;
  /** Paise as a string -- bigint cannot cross the RSC boundary. */
  readonly amountPaise: string;
  readonly today: string;
  readonly submit: (input: unknown) => Promise<ActionResult<{ paymentId: string }>>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const suggested = (Number(BigInt(amountPaise)) / 100).toFixed(2);
  const [amount, setAmount] = useState(suggested);
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState<"upi" | "cash" | "other">("upi");
  const [error, setError] = useState<string | null>(null);

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await submit({
        fromMemberId,
        toMemberId,
        amount: amount.trim(),
        paidOn,
        method,
        note: null,
        rawInput: null,
      });

      if (result.ok) {
        toast.success(`Recorded ${fromName} → ${toName}`);
        setOpen(false);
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
          <Button variant="outline" size="sm" className="tap shrink-0">
            Record
          </Button>
        }
      />
      <DrawerContent>
        <form onSubmit={onSubmit}>
          <DrawerHeader>
            <DrawerTitle>Record a payment</DrawerTitle>
            <DrawerDescription>
              {fromName} pays {toName}. This only writes it down — it does not move any money.
            </DrawerDescription>
          </DrawerHeader>

          <div className="space-y-4 px-4">
            <div className="space-y-1.5">
              <Label htmlFor={`amt-${fromMemberId}-${toMemberId}`}>Amount</Label>
              <Input
                id={`amt-${fromMemberId}-${toMemberId}`}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="num text-lg"
                required
              />
              <p className="text-xs text-muted-foreground">
                Settles <Amount paise={toPaise(amountPaise)} size="sm" tone="muted" /> in full.
                Change it for a part payment.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`date-${fromMemberId}-${toMemberId}`}>Paid on</Label>
              <Input
                id={`date-${fromMemberId}-${toMemberId}`}
                type="date"
                value={paidOn}
                onChange={(e) => setPaidOn(e.target.value)}
                required
              />
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-medium">How</legend>
              <div className="flex gap-2">
                {(["upi", "cash", "other"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMethod(m)}
                    aria-pressed={method === m}
                    className={`tap flex-1 rounded-md border px-3 py-2 text-sm capitalize transition-colors ${
                      method === m
                        ? "border-primary bg-accent text-accent-foreground"
                        : "hover:bg-muted"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </fieldset>

            {error ? (
              <p role="alert" className="rounded-md bg-debit-soft px-3 py-2 text-sm text-debit">
                {error}
              </p>
            ) : null}
          </div>

          <DrawerFooter>
            <Button type="submit" size="lg" disabled={pending} className="tap h-12">
              {pending ? "Saving…" : "Record it"}
            </Button>
            <DrawerClose
              render={
                <Button type="button" variant="ghost" className="tap">
                  Cancel
                </Button>
              }
            />
          </DrawerFooter>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
