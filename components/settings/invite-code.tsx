"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** The code a flatmate types once to join. Big, monospaced, one tap to copy. */
export function InviteCode({ code }: { readonly code: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success("Invite code copied");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard access can be refused outright (insecure context, denied
      // permission). Reading eight characters aloud is a fine fallback.
      toast.error("Could not copy — read it out instead");
    }
  }

  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3">
      <code className="num flex-1 text-lg tracking-[0.25em]">{code}</code>
      <Button variant="outline" size="sm" className="tap" onClick={() => void copy()}>
        {copied ? (
          <Check className="size-3.5" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
