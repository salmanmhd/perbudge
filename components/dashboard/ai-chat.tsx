"use client";

import { useState, useRef, useEffect, useLayoutEffect } from "react";
import {
  ArrowUp,
  Loader2,
  Copy,
  Check,
  RotateCcw,
  TrendingDown,
  Wallet,
  PiggyBank,
  Coffee,
} from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { AI_NAME } from "@/lib/ai/persona";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
}

const INITIAL_MESSAGE: Message = {
  id: "init-1",
  role: "assistant",
  content: `Namaste, I'm ${AI_NAME}. I keep your accounts: spending, budgets, EMIs and dues. Ask me whether you can afford something, where the money went, or how this month is going.`,
  timestamp: "Just now",
};

const SUGGESTIONS = [
  {
    icon: Wallet,
    title: "Monthly Spend",
    prompt: "How much did I spend this month and what is my biggest category?",
  },
  {
    icon: Coffee,
    title: "Food & Dining",
    prompt: "How much have I spent on food, groceries, and dining out?",
  },
  {
    icon: PiggyBank,
    title: "Savings Pace",
    prompt: "Am I on track to meet my savings target this month?",
  },
  {
    icon: TrendingDown,
    title: "Cut Expenses",
    prompt: "Where am I spending more than usual and where can I cut ₹3,000?",
  },
];

/**
 * Clean formatter for AI responses: supports bold, code spans, lists, and numbers.
 */
function FormattedMessage({ content }: { content: string }) {
  const lines = content.split("\n");

  return (
    <div className="space-y-2 text-sm leading-relaxed text-foreground/90">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1.5" />;
        }

        // Bullet point
        const isBullet =
          trimmed.startsWith("•") ||
          trimmed.startsWith("-") ||
          trimmed.startsWith("* ");
        const bulletText = isBullet
          ? trimmed.replace(/^[•\-*]\s*/, "")
          : trimmed;

        // Numbered list
        const isNumbered = /^\d+\.\s/.test(trimmed);
        const numberPrefix = isNumbered ? trimmed.match(/^\d+\.\s/)?.[0] : "";
        const itemText = isNumbered
          ? trimmed.replace(/^\d+\.\s/, "")
          : bulletText;

        // Parse inline elements (bold, code, currency)
        const renderFormattedText = (raw: string) => {
          // Split by bold (**text**), then code (`text`)
          const parts = raw.split(/(\*\*.*?\*\*|`.*?`)/g);

          return parts.map((part, pIdx) => {
            if (part.startsWith("**") && part.endsWith("**")) {
              return (
                <strong
                  key={pIdx}
                  className="font-semibold text-foreground tracking-tight"
                >
                  {part.slice(2, -2)}
                </strong>
              );
            }
            if (part.startsWith("`") && part.endsWith("`")) {
              return (
                <code
                  key={pIdx}
                  className="rounded bg-muted/80 px-1.5 py-0.5 text-xs font-mono text-primary border border-border/50"
                >
                  {part.slice(1, -1)}
                </code>
              );
            }
            return part;
          });
        };

        if (isBullet) {
          return (
            <div key={idx} className="flex items-start gap-2.5 ml-1">
              <span className="h-1.5 w-1.5 rounded-full bg-primary/70 mt-2 shrink-0" />
              <div className="flex-1">{renderFormattedText(itemText)}</div>
            </div>
          );
        }

        if (isNumbered) {
          return (
            <div key={idx} className="flex items-start gap-2 ml-1">
              <span className="text-xs font-bold text-primary font-mono mt-0.5 shrink-0">
                {numberPrefix}
              </span>
              <div className="flex-1">{renderFormattedText(itemText)}</div>
            </div>
          );
        }

        return <p key={idx}>{renderFormattedText(trimmed)}</p>;
      })}
    </div>
  );
}

function newId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function nowStamp() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function AiChat() {
  const [messages, setMessages] = useState<Message[]>([INITIAL_MESSAGE]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Cancels the reply that is being written.
  const requestRef = useRef<AbortController | null>(null);
  useEffect(() => () => requestRef.current?.abort(), []);

  // Follow the reply as it grows, unless the reader has scrolled up.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const mine = messages.at(-1)?.role === "user";
    if (mine || box.scrollHeight - box.scrollTop - box.clientHeight < 160) box.scrollTop = box.scrollHeight;
  }, [messages, isLoading]);

  // Auto-expand textarea up to 160px
  useLayoutEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 160)}px`;
    }
  }, [input]);

  const handleSend = async (textToSend?: string) => {
    const stamp = nowStamp();
    const query = (textToSend || input).trim();
    if (!query || isLoading) return;

    const userMessage: Message = {
      id: newId("u"),
      role: "user",
      content: query,
      timestamp: stamp,
    };

    const updated = [...messages, userMessage];
    setMessages(updated);
    setInput("");
    setIsLoading(true);

    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }

    const request = new AbortController();
    requestRef.current = request;
    const replyId = newId("a");
    const show = (content: string, timestamp: string) => {
      if (!request.signal.aborted) {
        setMessages([...updated, { id: replyId, role: "assistant", content, timestamp }]);
      }
    };

    // The text arrives in bursts; reveal it at a steady pace so it reads as typing.
    let received = "";
    let shown = 0;
    let finished = false;
    let typing: ReturnType<typeof setInterval> | undefined;
    const startTyping = () =>
      new Promise<void>((resolve) => {
        typing = setInterval(() => {
          if (shown < received.length) {
            shown += Math.max(2, Math.ceil((received.length - shown) / 24));
            show(received.slice(0, shown), stamp);
          } else if (finished || request.signal.aborted) {
            clearInterval(typing);
            resolve();
          }
        }, 30);
      });
    let typed: Promise<void> | undefined;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: request.signal,
        body: JSON.stringify({
          messages: updated
            .filter((m) => m.id !== "init-1" && m.timestamp !== "Error")
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      if (!response.ok || !response.body) {
        show((await response.text()) || "Sorry, I couldn't answer that. Please try again.", "Error");
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      typed = startTyping();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += decoder.decode(value, { stream: true });
      }
      finished = true;
      await typed;
      if (!received) show("Sorry, the reply came back empty. Please try again.", "Error");
    } catch {
      clearInterval(typing);
      show(
        received
          ? `${received}\n\n(The reply was cut off. Please ask again.)`
          : "Network issue. Please try again in a moment.",
        "Error"
      );
    } finally {
      clearInterval(typing);
      if (requestRef.current === request) {
        requestRef.current = null;
        setIsLoading(false);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleReset = () => {
    requestRef.current?.abort();
    requestRef.current = null;
    setIsLoading(false);
    setMessages([INITIAL_MESSAGE]);
    setInput("");
  };

  const isOnlyInitial = messages.length === 1;

  return (
    /* Phones get the whole screen; the card frame only appears on larger screens. */
    <div className="relative flex h-full w-full flex-col md:overflow-hidden md:rounded-3xl md:bg-card md:shadow-(--card-shadow) md:ring-1 md:ring-border/70">
      <div className="flex shrink-0 items-center gap-3 px-4 py-2.5 md:border-b md:border-border/60 md:px-6 md:py-3.5">
        <LogoMark className="h-9 w-9 shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base leading-tight font-medium">Ask {AI_NAME}</h1>
          <p className="truncate text-[11px] text-muted-foreground">Answers from your own records</p>
        </div>
        {messages.length > 1 && (
          <button
            type="button"
            onClick={handleReset}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-muted px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            title="Start fresh conversation"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            New chat
          </button>
        )}
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-5">
          {isOnlyInitial && !isLoading ? (
            <div className="my-auto space-y-6 py-4">
              <div className="space-y-2 text-center">
                <p className="text-2xl font-normal tracking-tight md:text-3xl">What do you want to know?</p>
                <p className="mx-auto max-w-md text-sm text-muted-foreground">
                  Ask whether you can afford something, where the money went, or how this month is going.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {SUGGESTIONS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => handleSend(item.prompt)}
                      className="flex min-w-0 cursor-pointer flex-col items-start gap-2 rounded-2xl bg-card p-3.5 text-left shadow-(--card-shadow) ring-1 ring-border/70 transition-transform hover:-translate-y-0.5 md:bg-muted/60 md:shadow-none"
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/12 text-primary">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-medium">{item.title}</span>
                      <span className="line-clamp-2 text-xs text-muted-foreground">{item.prompt}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            messages
              .filter((msg) => msg.id !== "init-1")
              .map((msg) =>
                msg.role === "user" ? (
                  <div key={msg.id} className="flex justify-end">
                    <p className="max-w-[85%] rounded-3xl rounded-br-md bg-primary px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-primary-foreground">
                      {msg.content}
                    </p>
                  </div>
                ) : (
                  /* Replies run the full width, without a bubble around them */
                  <div key={msg.id} className="group">
                    <FormattedMessage content={msg.content} />
                    <div className="mt-1.5 flex items-center gap-3 text-[11px] text-muted-foreground">
                      {msg.timestamp && <span>{msg.timestamp}</span>}
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.content)}
                        className="flex cursor-pointer items-center gap-1 hover:text-foreground"
                      >
                        {copiedId === msg.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedId === msg.id ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                )
              )
          )}

          {isLoading && messages.at(-1)?.role === "user" && (
            <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Looking through your records...
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 px-3 pb-2 md:px-6 md:pb-4">
        <div className="mx-auto flex w-full max-w-3xl items-end gap-2 rounded-[1.75rem] bg-card py-1.5 pr-1.5 pl-4 shadow-(--card-shadow) ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-primary/50 md:bg-muted/60 md:shadow-none">
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`Message ${AI_NAME}...`}
            aria-label="Your question"
            disabled={isLoading}
            className="max-h-[160px] min-h-10 min-w-0 flex-1 resize-none border-0 bg-transparent py-2.5 text-sm leading-5 placeholder:text-muted-foreground focus:outline-none disabled:opacity-50"
          />
          <button
            type="button"
            onClick={() => handleSend()}
            disabled={isLoading || !input.trim()}
            aria-label="Send"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity disabled:opacity-35"
          >
            {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-5 w-5" />}
          </button>
        </div>
        <p className="mt-1.5 hidden text-center text-[11px] text-muted-foreground md:block">
          {AI_NAME} works only from what you have logged. Check big decisions yourself.
        </p>
      </div>
    </div>
  );
}
