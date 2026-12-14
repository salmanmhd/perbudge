/** The one place that talks to Gemini: model fallback, timeouts, JSON. */
import {
  FunctionCallingConfigMode,
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type GenerateContentConfig,
  type Part,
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

/** Things the model may ask the app to look up while answering. Read-only. */
export interface Toolbox {
  declarations: FunctionDeclaration[];
  call: (name: string, args: Record<string, unknown>) => Promise<object>;
}

export interface GenerateOptions {
  system: string;
  /** "fast" for extraction and one-liners, where latency matters most. */
  speed?: "fast" | "thorough";
  /** Shown to the user when every model fails for an unremarkable reason. */
  fallbackError?: string;
  tools?: Toolbox;
}

/** Rounds of lookups before the model has to answer. Each one is a request. */
const MAX_TOOL_ROUNDS = 2;

function toolConfig(tools: Toolbox | undefined, round: number): GenerateContentConfig {
  if (!tools) return {};
  return {
    tools: [{ functionDeclarations: tools.declarations }],
    ...(round >= MAX_TOOL_ROUNDS && {
      toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.NONE } },
    }),
  };
}

async function runTools(tools: Toolbox, calls: FunctionCall[]): Promise<Content> {
  const parts = await Promise.all(
    calls.map(async ({ id, name = "", args = {} }) => {
      const response = await tools.call(name, args).catch((err) => {
        console.error(`[ai] ${name} failed:`, err);
        return { error: "The lookup failed." };
      });
      return { functionResponse: { id, name, response: response as Record<string, unknown> } };
    })
  );
  return { role: "user", parts };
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
      let history: Content[] =
        typeof contents === "string" ? [{ role: "user", parts: [{ text: contents }] }] : contents;
      let response;
      for (let round = 0; ; round++) {
        response = await ai.models.generateContent({
          model,
          contents: history,
          config: {
            ...extra,
            ...toolConfig(options.tools, round),
            systemInstruction: options.system,
            thinkingConfig: { thinkingLevel: fast ? ThinkingLevel.LOW : ThinkingLevel.MEDIUM },
            // Only to get past a hung model. Kept generous: a slow reply at busy
            // times is still better than none.
            abortSignal: AbortSignal.timeout(fast ? 25_000 : 45_000),
          },
        });
        const calls = response.functionCalls;
        const asked = response.candidates?.[0]?.content;
        if (!options.tools || !calls?.length || !asked || round >= MAX_TOOL_ROUNDS) break;
        history = [...history, asked, await runTools(options.tools, calls)];
      }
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

    /** The answer's text, running any lookups the model asks for on the way. */
    async function* answer(ai: GoogleGenAI) {
      let history = contents;
      for (let round = 0; ; round++) {
        const response = await ai.models.generateContentStream({
          model,
          contents: history,
          config: {
            ...toolConfig(options.tools, round),
            systemInstruction: options.system,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            abortSignal: options.signal ? AbortSignal.any([idle.signal, options.signal]) : idle.signal,
          },
        });

        // Kept whole: the model needs its own parts back, signatures included.
        const parts: Part[] = [];
        const calls: FunctionCall[] = [];
        let said = false;
        for await (const chunk of response) {
          keepAlive();
          for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
            parts.push(part);
            if (part.functionCall) calls.push(part.functionCall);
            else if (part.text && !part.thought) {
              said = true;
              yield part.text;
            }
          }
        }
        if (!options.tools || !calls.length || round >= MAX_TOOL_ROUNDS) return;
        if (said) yield "\n\n";
        history = [...history, { role: "model", parts }, await runTools(options.tools, calls)];
        keepAlive();
      }
    }

    try {
      const text = answer(ai);
      const first = await text.next();
      if (first.done) throw new Error("Empty response");

      async function* rest(start: string) {
        try {
          yield start;
          yield* text;
        } finally {
          clearTimeout(timer);
        }
      }
      return { success: true, stream: rest(first.value) };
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
