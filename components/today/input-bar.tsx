"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Loader2, Mic, Square } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The daily input bar.
 *
 * Per the design direction this is the one element allowed to be loud, and the
 * only one carrying elevation. Everything else on Today is quiet and ruled.
 *
 * Speech input uses the Web Speech API, which is only present in Chrome and
 * Safari. The mic is *not rendered at all* where it is unsupported rather than
 * being shown and failing on tap -- a dead button in a shared flat app is
 * worse than no button.
 *
 * Language is set to `hi-IN`, which handles the Hinglish these users actually
 * speak ("aaj raat Paripati se 13 roti") far better than `en-IN`, and still
 * transcribes English words.
 */

/** The vendor-prefixed constructor is still the only one Safari exposes. */
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionEventLike = {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
};

type SpeechCtor = new () => SpeechRecognitionLike;

function getSpeechRecognition(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** The capability never changes, so the store has nothing to notify. */
const NO_SUBSCRIBE = () => () => {};

export type InputBarProps = {
  /**
   * Where a submitted sentence goes. Phase 1 hands it to the manual form as a
   * prefill; Phase 3 replaces this with the parse endpoint.
   */
  readonly action: (utterance: string) => Promise<void> | void;
  readonly placeholder?: string;
  readonly busyLabel?: string;
};

export function InputBar({
  action,
  placeholder = "13 roti, 4 Suman 4 JJ 5 mujhe…",
  busyLabel = "Working on it",
}: InputBarProps) {
  const [value, setValue] = useState("");
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const router = useRouter();

  /**
   * Feature detection without a hydration mismatch. The server snapshot is
   * `false` (no mic in the first HTML) and the client snapshot reads the real
   * capability, so React reconciles the difference instead of warning about
   * it. `useSyncExternalStore` rather than an effect: the value never changes
   * after mount, so there is nothing to subscribe to.
   */
  const speechSupported = useSyncExternalStore(
    NO_SUBSCRIBE,
    () => getSpeechRecognition() !== null,
    () => false,
  );

  // Grow with the content up to a ceiling, so a long sentence is readable
  // without the bar swallowing the screen.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [value]);

  useEffect(() => {
    return () => recognitionRef.current?.stop();
  }, []);

  function toggleMic() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }

    const Ctor = getSpeechRecognition();
    if (!Ctor) return;

    const recognition = new Ctor();
    recognition.lang = "hi-IN";
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i]?.[0]?.transcript ?? "";
      }
      setValue(transcript);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => {
      setListening(false);
      textareaRef.current?.focus();
    };

    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
  }

  async function submit() {
    const utterance = value.trim();
    if (!utterance || busy) return;

    setBusy(true);
    try {
      await action(utterance);
      setValue("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sticky bottom-2 z-30 px-4">
      <div
        className={cn(
          "lift-input flex items-end gap-2 rounded-xl bg-card p-2 transition-shadow",
          listening && "ring-2 ring-primary",
        )}
      >
        <label htmlFor="utterance" className="sr-only">
          What did you eat or spend?
        </label>
        <textarea
          id="utterance"
          ref={textareaRef}
          rows={1}
          value={value}
          disabled={busy}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends; Shift+Enter is a newline. On a phone the on-screen
            // keyboard sends a plain Enter, which is what people expect here.
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder={listening ? "Listening…" : placeholder}
          className="max-h-[140px] min-h-[2.75rem] flex-1 resize-none bg-transparent px-2 py-2.5 text-base leading-snug outline-none placeholder:text-muted-foreground disabled:opacity-60"
        />

        {speechSupported ? (
          <button
            type="button"
            onClick={toggleMic}
            disabled={busy}
            aria-pressed={listening}
            aria-label={listening ? "Stop listening" : "Speak instead of typing"}
            className={cn(
              "tap flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors",
              listening
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {listening ? (
              <Square className="size-4 fill-current" aria-hidden="true" />
            ) : (
              <Mic className="size-5" aria-hidden="true" />
            )}
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy || value.trim() === ""}
          aria-label={busy ? busyLabel : "Log this"}
          className="tap flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground transition-opacity disabled:opacity-35"
        >
          {busy ? (
            <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowUp className="size-5" aria-hidden="true" strokeWidth={2.5} />
          )}
        </button>
      </div>

      <p aria-live="polite" className="sr-only">
        {busy ? busyLabel : listening ? "Listening" : ""}
      </p>
    </div>
  );
}
