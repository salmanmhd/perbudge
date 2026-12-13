/** The one place that talks to Gemini: model fallback, timeouts, JSON. */
import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type GenerateContentConfig,
  type Schema,
} from "@google/genai";
import { errorMessage } from "@/lib/errors";
import { aiErrorMessage } from "@/lib/ai/errors";

// Lite first: quicker, and a far larger free daily allowance.
const MODEL_CHAIN = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.8-flash"];

let cachedClient: { key: string; ai: GoogleGenAI } | null = null;

function getClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  if (cachedClient?.key !== key) cachedClient = { key, ai: new GoogleGenAI({ apiKey: key }) };
  return cachedClient.ai;
}

export interface GenerateOptions {
  system: string;
  /** "fast" for extraction and one-liners, where latency matters most. */
  speed?: "fast" | "thorough";
  /** Shown to the user when every model fails for an unremarkable reason. */
  fallbackError?: string;
}

export type AiResult<T> =
  | { success: true; data: T; modelUsed: string }
  | { success: false; error: string };

/** A bad or blocked key fails the same way on every model. */
function isAuthError(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  return status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/.test(errorMessage(err, ""));
}

async function run<T>(
  contents: string | Content[],
  options: GenerateOptions,
  extra: GenerateContentConfig,
  read: (text: string) => T
): Promise<AiResult<T>> {
  const ai = getClient();
  if (!ai) return { success: false, error: "AI is not set up yet (GEMINI_API_KEY is missing)." };

  const fast = options.speed === "fast";
  let lastError: unknown = null;

  for (const model of MODEL_CHAIN) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          ...extra,
          systemInstruction: options.system,
          thinkingConfig: { thinkingLevel: fast ? ThinkingLevel.LOW : ThinkingLevel.MEDIUM },
          // Only to get past a hung model. Kept generous: a slow reply at busy
          // times is still better than none.
          abortSignal: AbortSignal.timeout(fast ? 25_000 : 45_000),
        },
      });
      const text = response.text?.trim();
      if (!text) throw new Error("Empty response");
      return { success: true, data: read(text), modelUsed: model };
    } catch (err) {
      lastError = err;
      console.warn(`[ai] ${model} failed: ${errorMessage(err, String(err))}`);
      if (isAuthError(err)) break;
    }
  }

  return {
    success: false,
    error: aiErrorMessage(lastError, options.fallbackError ?? "The AI is busy right now. Please try again in a bit."),
  };
}

export function generateText(contents: string | Content[], options: GenerateOptions) {
  return run(contents, options, {}, (text) => text);
}

/**
 * Structured output. `read` validates the parsed JSON and should throw if it is
 * unusable, which moves on to the next model.
 */
export function generateJson<T>(
  contents: string,
  options: GenerateOptions & { schema: Schema; read: (value: unknown) => T }
) {
  return run(
    contents,
    options,
    { responseMimeType: "application/json", responseSchema: options.schema },
    (text) => options.read(JSON.parse(text))
  );
}

export type AiStream = { success: true; stream: AsyncGenerator<string> } | { success: false; error: string };

/** A model that goes quiet for this long is treated as hung. */
const STREAM_IDLE_MS = 45_000;

/**
 * Text as it is written. Another model is tried only until the first words
 * arrive; after that a failure ends the stream with an error.
 */
export async function streamText(
  contents: Content[],
  options: GenerateOptions & { signal?: AbortSignal }
): Promise<AiStream> {
  const ai = getClient();
  if (!ai) return { success: false, error: "AI is not set up yet (GEMINI_API_KEY is missing)." };

  let lastError: unknown = null;

  for (const model of MODEL_CHAIN) {
    const idle = new AbortController();
    let timer = setTimeout(() => idle.abort(), STREAM_IDLE_MS);
    const keepAlive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => idle.abort(), STREAM_IDLE_MS);
    };

    try {
      const response = await ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction: options.system,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          abortSignal: options.signal ? AbortSignal.any([idle.signal, options.signal]) : idle.signal,
        },
      });

      let first = "";
      while (!first) {
        const next = await response.next();
        if (next.done) throw new Error("Empty response");
        first = next.value.text ?? "";
      }

      async function* rest() {
        try {
          yield first;
          for await (const chunk of response) {
            keepAlive();
            if (chunk.text) yield chunk.text;
          }
        } finally {
          clearTimeout(timer);
        }
      }
      keepAlive();
      return { success: true, stream: rest() };
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      console.warn(`[ai] ${model} failed: ${errorMessage(err, String(err))}`);
      if (isAuthError(err) || options.signal?.aborted) break;
    }
  }

  return {
    success: false,
    error: aiErrorMessage(lastError, options.fallbackError ?? "The AI is busy right now. Please try again in a bit."),
  };
}
