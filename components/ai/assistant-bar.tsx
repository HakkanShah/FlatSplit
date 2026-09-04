"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { InputBar } from "@/components/today/input-bar";
import { AnswerCard, ConfirmSheet } from "./confirm-sheet";
import type { Draft } from "@/lib/ai/draft";
import type { ReportAnswer } from "@/lib/ai/reports";
import type { ParseOutcome } from "@/lib/actions/parse";
import type { ActionResult } from "@/lib/actions/errors";

/**
 * The input bar plus everything that can come back from it.
 *
 * Four outcomes, and only one of them writes anything:
 *
 *   draft         -> the confirm sheet; nothing is written until Confirm
 *   answer        -> a read-only report, shown inline
 *   clarification -> a question, because the model refused to guess
 *   fallback      -> the AI is unavailable, so the manual form opens prefilled
 *
 * That last one is the important one: the app is fully usable with the model
 * switched off, and an outage is a redirect rather than an error.
 */
export function AssistantBar({
  parse,
  confirm,
  reject,
}: {
  readonly parse: (utterance: string) => Promise<ActionResult<ParseOutcome>>;
  readonly confirm: (actionId: string) => Promise<ActionResult<{ entityId: string }>>;
  readonly reject: (actionId: string) => Promise<ActionResult>;
}) {
  const router = useRouter();

  const [draft, setDraft] = useState<{ actionId: string; draft: Draft } | null>(null);
  const [answer, setAnswer] = useState<ReportAnswer | null>(null);
  const [utterance, setUtterance] = useState("");

  async function handle(said: string) {
    setUtterance(said);
    setAnswer(null);

    const result = await parse(said);

    if (!result.ok) {
      toast.error(result.error);
      return;
    }

    switch (result.data.kind) {
      case "draft":
        setDraft({ actionId: result.data.actionId, draft: result.data.draft });
        break;

      case "answer":
        setAnswer(result.data.answer);
        break;

      case "clarification":
        // The model declined to guess. Say so, and let them add the detail.
        toast(result.data.question, { duration: 6000 });
        break;

      case "fallback":
        toast.message("Filling in the form instead", { description: result.data.message });
        router.push(`/meals/new?utterance=${encodeURIComponent(said)}`);
        break;
    }
  }

  return (
    <>
      {/* One docked stack: an answer, when there is one, sitting directly on
          top of the bar that produced it, both clearing the nav. */}
      <div className="above-dock mx-auto w-full max-w-lg">
        {answer ? (
          <div className="px-3 pb-2">
            <AnswerCard
              headline={answer.headline}
              detail={answer.detail}
              rows={answer.rows}
              onDismiss={() => setAnswer(null)}
            />
          </div>
        ) : null}

        <InputBar action={handle} />
      </div>

      {draft ? (
        <ConfirmSheet
          open
          onOpenChange={(next) => {
            if (!next) setDraft(null);
          }}
          actionId={draft.actionId}
          draft={draft.draft}
          utterance={utterance}
          confirm={confirm}
          reject={reject}
          onEdit={() => {
            setDraft(null);
            router.push(`/meals/new?utterance=${encodeURIComponent(utterance)}`);
          }}
        />
      ) : null}
    </>
  );
}
