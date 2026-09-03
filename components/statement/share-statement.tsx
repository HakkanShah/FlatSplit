"use client";

import { useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * Share the month summary to the flat's WhatsApp group.
 *
 * `navigator.share` where it exists (every phone this app targets), falling
 * back to the clipboard on desktop. Both paths are guarded: the Web Share API
 * rejects when the user dismisses the sheet, and that is a cancellation, not
 * an error worth showing them.
 */
export function ShareStatement({
  text,
  monthLabel,
}: {
  readonly text: string;
  readonly monthLabel: string;
}) {
  const [copied, setCopied] = useState(false);

  async function share() {
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share({ title: `FlatSplit — ${monthLabel}`, text });
        return;
      } catch {
        // Dismissed, or the share target refused. Fall through to copying.
      }
    }

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Copied — paste it into the group");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Could not copy. Select the text and copy it manually.");
    }
  }

  return (
    <div className="space-y-2">
      <Button className="tap h-12 w-full" onClick={() => void share()}>
        {copied ? (
          <Check className="size-4" aria-hidden="true" />
        ) : (
          <Share2 className="size-4" aria-hidden="true" />
        )}
        Share the summary
      </Button>

      <details className="rounded-lg border bg-card">
        <summary className="tap cursor-pointer px-4 py-3 text-sm font-medium">
          Preview the message
        </summary>
        <pre className="num overflow-x-auto whitespace-pre-wrap border-t px-4 py-3 text-xs leading-relaxed">
          {text}
        </pre>
        <div className="border-t px-4 py-2">
          <Button
            variant="ghost"
            size="sm"
            className="tap"
            onClick={() => {
              void navigator.clipboard.writeText(text).then(
                () => toast.success("Copied"),
                () => toast.error("Could not copy"),
              );
            }}
          >
            <Copy className="size-3.5" aria-hidden="true" />
            Copy text
          </Button>
        </div>
      </details>
    </div>
  );
}
