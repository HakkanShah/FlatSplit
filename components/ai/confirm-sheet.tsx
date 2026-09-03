"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Amount, Quantity } from "@/components/money/amount";
import { cn } from "@/lib/utils";
import type { Draft, DraftWarning } from "@/lib/ai/draft";
import type { ActionResult } from "@/lib/actions/errors";

/**
 * The confirm sheet: the AI's proposal, before anything is written.
 *
 * Shows the sentence it heard, the line items with resolved prices, the
 * per-person table, and any warnings in line with what they concern. A
 * blocking warning disables Confirm entirely -- the user fixes it on the form
 * rather than being allowed to save something that does not add up.
 *
 * Three actions, as the brief specifies: Confirm, Edit (the same data in the
 * manual form), Discard.
 */
export function ConfirmSheet({
  open,
  onOpenChange,
  actionId,
  draft,
  utterance,
  confirm,
  reject,
  onEdit,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly actionId: string;
  readonly draft: Draft;
  readonly utterance: string;
  readonly confirm: (actionId: string) => Promise<ActionResult<{ entityId: string }>>;
  readonly reject: (actionId: string) => Promise<ActionResult>;
  readonly onEdit: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const blocking = draft.warnings.filter((w) => w.severity === "blocking");
  const advisory = draft.warnings.filter((w) => w.severity === "advisory");

  function onConfirm() {
    setError(null);
    startTransition(async () => {
      const result = await confirm(actionId);
      if (result.ok) {
        toast.success("Saved");
        onOpenChange(false);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function onDiscard() {
    startTransition(async () => {
      await reject(actionId);
      onOpenChange(false);
    });
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[92dvh]">
        <DrawerHeader>
          <DrawerTitle>{draft.title}</DrawerTitle>
          <DrawerDescription>{draft.summary}</DrawerDescription>
        </DrawerHeader>

        <div className="overflow-y-auto px-4">
          {/* What it heard, verbatim. If this is wrong, nothing below matters. */}
          <p className="rounded-md border bg-muted px-3 py-2 text-sm italic text-muted-foreground">
            &ldquo;{utterance}&rdquo;
          </p>

          {blocking.length > 0 ? (
            <div className="mt-4 space-y-2">
              {blocking.map((warning, i) => (
                <WarningRow key={`${warning.code}-${i}`} warning={warning} tone="blocking" />
              ))}
            </div>
          ) : null}

          {advisory.length > 0 ? (
            <div className="mt-4 space-y-2">
              {advisory.map((warning, i) => (
                <WarningRow key={`${warning.code}-${i}`} warning={warning} tone="advisory" />
              ))}
            </div>
          ) : null}

          {draft.preview.lines && draft.preview.lines.length > 0 ? (
            <section className="mt-5">
              <h3 className="mb-2 text-xs font-medium text-muted-foreground">Items</h3>
              <div className="ruled rounded-lg border bg-card">
                {draft.preview.lines.map((line, i) => (
                  <div key={`${line.description}-${i}`} className="px-3 py-2.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium">{line.description}</span>
                      <Amount paise={line.lineTotalPaise} />
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      <Quantity value={line.quantity} className="text-xs" /> ×{" "}
                      <Amount
                        paise={line.unitPricePaise}
                        size="sm"
                        tone="muted"
                        className="text-xs"
                      />
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {line.shares.map((share) => (
                        <span
                          key={share.memberId}
                          className="inline-flex items-baseline gap-1 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
                        >
                          {share.displayName}
                          <Quantity value={share.quantity} className="text-xs" />
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {draft.preview.memberTotals && draft.preview.memberTotals.length > 0 ? (
            <section className="mt-5">
              <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                What each person owes
              </h3>
              <div className="ruled rounded-lg border bg-card px-3">
                {draft.preview.memberTotals.map((total) => (
                  <div
                    key={total.memberId}
                    className="flex items-baseline justify-between py-2"
                  >
                    <span className="text-sm">{total.displayName}</span>
                    <Amount paise={total.amountPaise} />
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {draft.preview.totalPaise ? (
            <div className="mt-4 flex items-baseline justify-between border-t pt-3">
              <span className="text-sm font-medium">Total</span>
              <Amount paise={draft.preview.totalPaise} size="lg" />
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="mt-4 rounded-md bg-debit-soft px-3 py-2 text-sm text-debit">
              {error}
            </p>
          ) : null}
        </div>

        <DrawerFooter>
          <Button
            size="lg"
            className="tap h-12"
            disabled={pending || !draft.canConfirm}
            onClick={onConfirm}
          >
            {pending ? "Saving…" : draft.canConfirm ? "Confirm" : "Cannot save yet"}
          </Button>

          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="tap flex-1"
              onClick={onEdit}
              disabled={pending}
            >
              Edit on the form
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="tap flex-1"
              onClick={onDiscard}
              disabled={pending}
            >
              Discard
            </Button>
          </div>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

function WarningRow({
  warning,
  tone,
}: {
  readonly warning: DraftWarning;
  readonly tone: "blocking" | "advisory";
}) {
  const Icon = tone === "blocking" ? CircleAlert : TriangleAlert;

  return (
    <div
      role={tone === "blocking" ? "alert" : "status"}
      className={cn(
        "flex gap-2 rounded-md px-3 py-2 text-sm",
        tone === "blocking" ? "bg-debit-soft text-foreground" : "bg-warn-soft text-foreground",
      )}
    >
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          tone === "blocking" ? "text-debit" : "text-warn",
        )}
        aria-hidden="true"
      />
      <div className="min-w-0">
        <p>{warning.message}</p>
        {warning.actions && warning.actions.length > 0 ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {/*
              Resolutions are offered, never applied. Sharing a missing roti
              equally is a decision the person making the entry has to take.
            */}
            {warning.actions.map((a) => a.label).join(" · ")}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** A read-only answer, for questions rather than entries. */
export function AnswerCard({
  headline,
  detail,
  rows,
  onDismiss,
}: {
  readonly headline: string;
  readonly detail?: string | undefined;
  readonly rows?: readonly { label: string; amountPaise: string }[] | undefined;
  readonly onDismiss: () => void;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex gap-2">
        <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{headline}</p>
          {detail ? <p className="mt-1 text-xs text-muted-foreground">{detail}</p> : null}

          {rows && rows.length > 0 ? (
            <div className="ruled mt-3 border-t">
              {rows.map((row) => (
                <div key={row.label} className="flex items-baseline justify-between py-1.5">
                  <span className="text-sm">{row.label}</span>
                  <Amount paise={row.amountPaise} tone="auto" />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <Button variant="ghost" size="sm" className="tap mt-3 w-full" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  );
}
