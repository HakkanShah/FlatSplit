import "server-only";

import { z } from "zod";
import { TOOL_DESCRIPTIONS, TOOL_SCHEMAS, type ToolName } from "./tools";

/**
 * `parseUtterance` -- the only place a language model is called.
 *
 * Contract:
 *   in  : a sentence, plus the roster and menu as context
 *   out : a tool name and a Zod-validated payload of *intent*, never money
 *
 * Everything after this returns is deterministic TypeScript. The model does
 * not price anything, does not split anything, and does not write anything.
 *
 * Structured output only -- Gemini function calling with schemas generated from
 * the same Zod objects the server validates against. Never free-text JSON
 * prompting: a model asked to "reply with JSON" will eventually reply with
 * prose, a code fence, or valid JSON of the wrong shape, and each of those is a
 * failure mode this app cannot absorb quietly.
 *
 * Two providers behind one interface: Gemini Flash-Lite first, Groq on 429 or
 * timeout. If both fail the caller falls back to the manual form. The app is
 * fully usable with the AI switched off, which is why none of this is on a
 * critical path.
 */

const GEMINI_MODEL = "gemini-flash-lite-latest";

/**
 * The fallback model.
 *
 * Was `llama-3.3-70b-versatile`, which Groq has since retired -- the endpoint
 * answers 404 `model_not_found`. That is the worst possible failure for a
 * fallback: invisible until the primary is rate-limited, which is exactly when
 * it is needed. Verified against the live account's model list before
 * changing, and `npm run check:providers` now re-checks it on demand.
 */
const GROQ_MODEL = "openai/gpt-oss-120b";

const TIMEOUT_MS = 12_000;

export type ParseContext = {
  /** Names as the flat says them, for the prompt's roster list. */
  readonly memberNames: readonly string[];
  readonly menuItemNames: readonly string[];
  readonly vendorNames: readonly string[];
  /** Today in Asia/Kolkata, resolved on the server. */
  readonly today: string;
  readonly speakerName: string;
};

export type ParseSuccess = {
  readonly ok: true;
  readonly toolName: ToolName;
  readonly payload: unknown;
  readonly provider: "gemini" | "groq";
};

export type ParseFailure = {
  readonly ok: false;
  readonly reason: "no_key" | "unavailable" | "invalid" | "no_tool_call";
  readonly message: string;
};

export type ParseResult = ParseSuccess | ParseFailure;

/**
 * The system prompt.
 *
 * Most of it is spent forbidding helpfulness. A general-purpose model's
 * instinct on "3 veg rice" with no names is to split it evenly, and that
 * instinct is precisely what produces a ledger nobody trusts.
 */
function systemPrompt(context: ParseContext): string {
  return [
    "You convert what a flatmate says into one structured tool call for a shared expense ledger.",
    "",
    `Today is ${context.today} (Asia/Kolkata). The person speaking is ${context.speakerName}.`,
    `People in this flat: ${context.memberNames.join(", ")}.`,
    context.vendorNames.length > 0 ? `Food vendors: ${context.vendorNames.join(", ")}.` : "",
    context.menuItemNames.length > 0 ? `Menu items: ${context.menuItemNames.join(", ")}.` : "",
    "",
    "Input is Hinglish (Hindi written in Latin script, mixed with English). Understand it directly.",
    "",
    "RULES — these matter more than being helpful:",
    "1. Never calculate money. Never output a total, a share, or a per-person amount.",
    "   Report quantities and names only. The application does all arithmetic.",
    "2. Never invent a price. Only fill statedUnitPrice/statedTotal if the user actually said a number.",
    "3. Never invent who ate something. If the sentence does not say who ate what,",
    "   leave perPerson empty — do NOT divide it evenly. The application will ask.",
    "4. Never invent a person. If a name is not in the flat list above, still report it",
    "   exactly as said; the application will offer to add them as a guest.",
    "5. Report quantities as the user said them: \"13\", \"1.5\", \"aadha\", \"1/2\", \"डेढ़\".",
    "   Do not convert words to numbers yourself.",
    '6. "kal" means yesterday with a past-tense verb and tomorrow with a future one.',
    '   "raat" is dinner, "dopahar" is lunch. "sabne"/"sab" means everyone — report the',
    '   word "sabne" as the person, do not expand it to names.',
    "7. If anything is ambiguous or missing, call need_clarification instead of guessing.",
    "",
    "Call exactly one tool.",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

/** Zod -> JSON Schema, in the dialect the function-calling APIs accept. */
function toolParameters(name: ToolName): Record<string, unknown> {
  const schema = z.toJSONSchema(TOOL_SCHEMAS[name], {
    target: "draft-7",
    // Function-calling APIs reject `$ref`; inline everything.
    io: "input",
  }) as Record<string, unknown>;

  delete schema["$schema"];
  return stripUnsupported(schema);
}

/**
 * Remove keywords the function-calling schema dialects reject.
 *
 * Gemini in particular refuses `additionalProperties`, `$schema` and several
 * validation keywords outright, failing the whole request rather than ignoring
 * them.
 */
function stripUnsupported(node: unknown): Record<string, unknown> {
  if (Array.isArray(node)) {
    return node.map(stripUnsupported) as unknown as Record<string, unknown>;
  }
  if (node === null || typeof node !== "object") {
    return node as Record<string, unknown>;
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === "additionalProperties" || key === "$schema" || key === "exclusiveMinimum") {
      continue;
    }
    out[key] = typeof value === "object" && value !== null ? stripUnsupported(value) : value;
  }
  return out;
}

export function functionDeclarations(): {
  name: ToolName;
  description: string;
  parameters: Record<string, unknown>;
}[] {
  return (Object.keys(TOOL_SCHEMAS) as ToolName[]).map((name) => ({
    name,
    description: TOOL_DESCRIPTIONS[name],
    parameters: toolParameters(name),
  }));
}

/**
 * Validate a tool call against its Zod schema.
 *
 * Exported so fixture tests can exercise the validation path without a live
 * API -- CI never calls a model.
 */
export function validateToolCall(
  name: string,
  args: unknown,
): { ok: true; toolName: ToolName; payload: unknown } | { ok: false; message: string } {
  if (!(name in TOOL_SCHEMAS)) {
    return { ok: false, message: `unknown tool: ${name}` };
  }

  const toolName = name as ToolName;
  const parsed = TOOL_SCHEMAS[toolName].safeParse(args);

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      message: `${toolName}: ${issue?.path.join(".") ?? ""} ${issue?.message ?? "invalid"}`.trim(),
    };
  }

  return { ok: true, toolName, payload: parsed.data };
}

/** One shot at Gemini, or `null` if it is unavailable and we should fall back. */
async function tryGemini(
  utterance: string,
  context: ParseContext,
): Promise<ParseResult | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const { GoogleGenAI } = await import("@google/genai");
  const client = new GoogleGenAI({ apiKey });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await client.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ role: "user", parts: [{ text: utterance }] }],
      config: {
        systemInstruction: systemPrompt(context),
        temperature: 0,
        abortSignal: controller.signal,
        tools: [{ functionDeclarations: functionDeclarations() as never }],
        toolConfig: {
          // Force a tool call. Without this the model may answer in prose,
          // which is not a parse result and cannot be confirmed.
          functionCallingConfig: { mode: "ANY" as never },
        },
      },
    });

    const call = response.functionCalls?.[0];
    if (!call?.name) {
      return { ok: false, reason: "no_tool_call", message: "the model did not call a tool" };
    }

    const validated = validateToolCall(call.name, call.args ?? {});
    if (!validated.ok) {
      return { ok: false, reason: "invalid", message: validated.message };
    }

    return {
      ok: true,
      toolName: validated.toolName,
      payload: validated.payload,
      provider: "gemini",
    };
  } catch (error) {
    // Rate limit, timeout or outage: fall through to the other provider rather
    // than failing the user's entry.
    if (isRetryable(error)) return null;
    return {
      ok: false,
      reason: "unavailable",
      message: error instanceof Error ? error.message : "Gemini failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function tryGroq(utterance: string, context: ParseContext): Promise<ParseResult | null> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;

  const { default: Groq } = await import("groq-sdk");
  const client = new Groq({ apiKey, timeout: TIMEOUT_MS });

  try {
    const response = await client.chat.completions.create({
      model: GROQ_MODEL,
      temperature: 0,
      messages: [
        { role: "system", content: systemPrompt(context) },
        { role: "user", content: utterance },
      ],
      tool_choice: "required",
      tools: functionDeclarations().map((declaration) => ({
        type: "function" as const,
        function: {
          name: declaration.name,
          description: declaration.description,
          parameters: declaration.parameters,
        },
      })),
    });

    const call = response.choices[0]?.message.tool_calls?.[0];
    if (!call) {
      return { ok: false, reason: "no_tool_call", message: "the model did not call a tool" };
    }

    let args: unknown;
    try {
      args = JSON.parse(call.function.arguments);
    } catch {
      return { ok: false, reason: "invalid", message: "the model returned malformed arguments" };
    }

    const validated = validateToolCall(call.function.name, args);
    if (!validated.ok) {
      return { ok: false, reason: "invalid", message: validated.message };
    }

    return {
      ok: true,
      toolName: validated.toolName,
      payload: validated.payload,
      provider: "groq",
    };
  } catch (error) {
    return {
      ok: false,
      reason: "unavailable",
      message: error instanceof Error ? error.message : "Groq failed",
    };
  }
}

function isRetryable(error: unknown): boolean {
  if (error instanceof Error) {
    if (error.name === "AbortError") return true;
    return /429|rate.?limit|timeout|ETIMEDOUT|ECONNRESET|503|502|overloaded/i.test(error.message);
  }
  return false;
}

/**
 * Parse a sentence into a tool call.
 *
 * Gemini first, Groq on a retryable failure. A `no_key`/`unavailable` result is
 * not an error state for the app -- the caller opens the manual form instead.
 */
export async function parseUtterance(
  utterance: string,
  context: ParseContext,
): Promise<ParseResult> {
  const trimmed = utterance.trim();
  if (trimmed === "") {
    return { ok: false, reason: "invalid", message: "nothing to parse" };
  }

  const gemini = await tryGemini(trimmed, context);
  if (gemini) return gemini;

  const groq = await tryGroq(trimmed, context);
  if (groq) return groq;

  return {
    ok: false,
    reason: "no_key",
    message:
      "No AI provider is configured or reachable. Use the form -- everything works without it.",
  };
}
