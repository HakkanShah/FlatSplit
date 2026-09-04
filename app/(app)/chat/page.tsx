import { requireContext } from "@/lib/data/context";
import { createClient } from "@/lib/supabase/server";
import { AssistantBar } from "@/components/ai/assistant-bar";
import { confirmPendingAction, parseAndStage, rejectPendingAction } from "@/lib/actions/parse";
import { Amount } from "@/components/money/amount";
import { cn } from "@/lib/utils";
import { todayIST, formatDayRelative } from "@/lib/date/ist";
import { isDemoMode } from "@/lib/demo/mode";
import { demoMessages } from "@/lib/demo/fixtures";

/**
 * The conversation.
 *
 * The whole flat reads the same transcript -- someone should be able to see
 * the draft a flatmate dictated at dinner and confirm it themselves. It is
 * also the record of what the parser was actually asked, which is the pair you
 * need when a draft comes out wrong.
 */
export default async function ChatPage() {
  const context = await requireContext();
  const today = todayIST();

  const messages = isDemoMode()
    ? demoMessages()
    : (await loadMessages(context.householdId)).slice().reverse();

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] flex-col">
      <header className="px-4 pb-3 pt-6">
        <h1 className="text-2xl font-semibold tracking-tight">Assistant</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Type what you ate, or ask what someone has spent.
        </p>
      </header>

      <div className="flex-1 space-y-3 px-4 pb-4">
        {messages.length === 0 ? (
          <div className="rounded-lg border border-dashed px-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">Nothing yet. Try one of these:</p>
            <ul className="mt-3 space-y-1.5 text-sm">
              {[
                "aaj raat Paripati se 13 roti, 4 Suman 4 JJ 5 mujhe",
                "Suman ne is mahine kitna khaya?",
                "kal main ghar pe nahi tha",
              ].map((example) => (
                <li key={example} className="italic text-muted-foreground">
                  &ldquo;{example}&rdquo;
                </li>
              ))}
            </ul>
          </div>
        ) : (
          messages.map((message) => {
            const mine = message.member_id === context.me.id;
            const author =
              message.role === "user"
                ? (context.members.find((m) => m.id === message.member_id)?.displayName ?? "Someone")
                : "FlatSplit";

            return (
              <div
                key={message.id}
                className={cn("flex flex-col gap-1", mine ? "items-end" : "items-start")}
              >
                <span className="px-1 text-[0.6875rem] text-muted-foreground">
                  {author} · {formatDayRelative(String(message.created_at).slice(0, 10), today)}
                </span>

                <div
                  className={cn(
                    "max-w-[85%] rounded-lg px-3 py-2 text-sm",
                    message.role === "user"
                      ? mine
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-secondary-foreground"
                      : "border bg-card",
                  )}
                >
                  <p className="whitespace-pre-wrap">{message.body}</p>
                  <AnswerRows payload={message.payload} />
                </div>
              </div>
            );
          })
        )}
      </div>

      <AssistantBar
        parse={parseAndStage}
        confirm={confirmPendingAction}
        reject={rejectPendingAction}
      />
    </div>
  );
}

/** Replay the rows of a stored answer so the transcript reads as it did live. */
function AnswerRows({ payload }: { readonly payload: unknown }) {
  if (payload === null || typeof payload !== "object") return null;

  const rows = (payload as { rows?: { label: string; amountPaise: string }[] }).rows;
  if (!Array.isArray(rows) || rows.length === 0) return null;

  return (
    <div className="ruled mt-2 border-t pt-1">
      {rows.map((row) => (
        <div key={row.label} className="flex items-baseline justify-between gap-4 py-1">
          <span className="text-xs">{row.label}</span>
          <Amount paise={row.amountPaise} size="sm" tone="auto" />
        </div>
      ))}
    </div>
  );
}

/** The household transcript, newest first from the database. */
async function loadMessages(householdId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assistant_messages")
    .select("id, member_id, role, body, kind, payload, created_at")
    .eq("household_id", householdId)
    .order("created_at", { ascending: false })
    .limit(80);

  if (error) throw error;
  return data ?? [];
}
