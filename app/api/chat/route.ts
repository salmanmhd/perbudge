import type { Content } from "@google/genai";
import { auth } from "@clerk/nextjs/server";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { buildAiContext } from "@/lib/actions/finance-snapshot";
import { streamText } from "@/lib/ai/client";
import { moneyTools, yearOverview } from "@/lib/ai/money-lookup";
import { chatSystem } from "@/lib/ai/prompts";

export const maxDuration = 60;

/** Enough to follow a conversation without the cost growing forever. */
const MAX_TURNS = 12;
const MAX_CHARS = 2000;

const reply = (text: string, status: number) =>
  new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** The web chat's answer, sent as plain text while the model writes it. */
export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return reply("Please sign in again.", 401);
  // JSON only: another site can't send this content type with the user's cookies.
  if (!request.headers.get("content-type")?.includes("application/json")) return reply("Bad request.", 415);

  const body = (await request.json().catch(() => null)) as { messages?: unknown } | null;
  const history = Array.isArray(body?.messages) ? body.messages : [];
  const contents: Content[] = history.slice(-MAX_TURNS).map((m: { role?: string; content?: unknown }) => ({
    role: m?.role === "assistant" ? "model" : "user",
    parts: [{ text: String(m?.content ?? "").slice(0, MAX_CHARS) }],
  }));
  // The conversation sent to the model has to open with the user.
  while (contents[0]?.role === "model") contents.shift();
  if (!contents.length) return reply("Ask me something about your money.", 400);

  try {
    const user = await ensureUserInDb();
    if (!user) return reply("Please sign in again.", 401);
    const context =
      [await buildAiContext(), await yearOverview(user)].filter(Boolean).join("\n\n") ||
      "Nothing has been recorded yet.";
    const stop = new AbortController();
    const result = await streamText(contents, {
      system: chatSystem(context),
      tools: moneyTools(user),
      signal: AbortSignal.any([request.signal, stop.signal]),
    });
    if (!result.success) return reply(result.error, 502);

    const { stream } = result;
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const next = await stream.next();
            if (next.done) controller.close();
            else controller.enqueue(encoder.encode(next.value));
          } catch (error) {
            console.error("Chat stream error:", error);
            controller.error(error);
          }
        },
        cancel() {
          stop.abort();
        },
      }),
      {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  } catch (error) {
    console.error("Chat error:", error);
    return reply("Sorry, something went wrong. Please try again.", 500);
  }
}
