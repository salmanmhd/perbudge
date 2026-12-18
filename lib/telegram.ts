const TELEGRAM_API_BASE = "https://api.telegram.org";

function getBotToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    throw new Error("TELEGRAM_BOT_TOKEN environment variable is not defined");
  }
  return token;
}

/**
 * Failures where the request never left, so sending again can't post anything
 * twice. A timeout while waiting for the reply is deliberately not one of them.
 */
const NOT_SENT = new Set(["UND_ERR_CONNECT_TIMEOUT", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH"]);
const ATTEMPTS = 3;

async function telegramFetch(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, init);
    } catch (error) {
      const code = (error as { cause?: { code?: string } }).cause?.code ?? "";
      if (attempt >= ATTEMPTS || !NOT_SENT.has(code)) throw error;
      // The URL holds the bot token, so only the code is logged.
      console.warn(`Telegram unreachable (${code}), attempt ${attempt} of ${ATTEMPTS}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 500));
    }
  }
}

export interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

export interface SendMessageOptions {
  parse_mode?: "Markdown" | "HTML";
  reply_markup?: InlineKeyboardMarkup;
}

/**
 * Sends a text message to a Telegram chat.
 */
export async function sendTelegramMessage(
  chatId: number | string,
  text: string,
  options?: SendMessageOptions
) {
  const token = getBotToken();
  const url = `${TELEGRAM_API_BASE}/bot${token}/sendMessage`;

  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
  };

  if (options?.parse_mode) payload.parse_mode = options.parse_mode;
  if (options?.reply_markup) payload.reply_markup = options.reply_markup;

  const res = await telegramFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  return await res.json();
}

export interface TelegramResult {
  ok: boolean;
  description?: string;
}

/** Uploads a file (photo or document) as multipart form data. */
async function sendTelegramUpload(
  method: "sendPhoto" | "sendDocument",
  chatId: number | string,
  field: "photo" | "document",
  file: Blob,
  filename: string,
  options?: { caption?: string; reply_markup?: InlineKeyboardMarkup }
): Promise<TelegramResult> {
  const form = new FormData();
  form.set("chat_id", String(chatId));
  form.set(field, file, filename);
  if (options?.caption) form.set("caption", options.caption);
  if (options?.reply_markup) form.set("reply_markup", JSON.stringify(options.reply_markup));
  const res = await telegramFetch(`${TELEGRAM_API_BASE}/bot${getBotToken()}/${method}`, {
    method: "POST",
    body: form,
  });
  return await res.json();
}

export function sendTelegramPhoto(
  chatId: number | string,
  png: ArrayBuffer,
  options?: { caption?: string; reply_markup?: InlineKeyboardMarkup }
) {
  return sendTelegramUpload("sendPhoto", chatId, "photo", new Blob([png], { type: "image/png" }), "report.png", options);
}

export function sendTelegramDocument(
  chatId: number | string,
  content: string,
  filename: string,
  type: string,
  options?: { caption?: string; reply_markup?: InlineKeyboardMarkup }
) {
  return sendTelegramUpload("sendDocument", chatId, "document", new Blob([content], { type }), filename, options);
}

/** A formatted message with headings and tables (Bot API 10.1+). */
export async function sendTelegramRichMessage(
  chatId: number | string,
  html: string,
  options?: { reply_markup?: InlineKeyboardMarkup }
): Promise<TelegramResult> {
  const res = await telegramFetch(`${TELEGRAM_API_BASE}/bot${getBotToken()}/sendRichMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, rich_message: { html }, reply_markup: options?.reply_markup }),
  });
  return await res.json();
}

/**
 * Edits an existing Telegram message in place.
 */
export async function editTelegramMessageText(
  chatId: number | string,
  messageId: number,
  text: string,
  options?: SendMessageOptions
) {
  const token = getBotToken();
  const url = `${TELEGRAM_API_BASE}/bot${token}/editMessageText`;

  const payload: Record<string, unknown> = {
    chat_id: chatId,
    message_id: messageId,
    text,
  };

  if (options?.parse_mode) payload.parse_mode = options.parse_mode;
  if (options?.reply_markup !== undefined) payload.reply_markup = options.reply_markup;

  const res = await telegramFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  return await res.json();
}

/**
 * Replaces (or clears, with an empty keyboard) the inline buttons on a message.
 */
export async function editTelegramReplyMarkup(
  chatId: number | string,
  messageId: number,
  replyMarkup: InlineKeyboardMarkup = { inline_keyboard: [] }
) {
  const token = getBotToken();
  const res = await telegramFetch(`${TELEGRAM_API_BASE}/bot${token}/editMessageReplyMarkup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, message_id: messageId, reply_markup: replyMarkup }),
  });
  return await res.json();
}

/**
 * Answers a Telegram callback query to dismiss loading state on inline buttons.
 */
export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string,
  showAlert: boolean = false
) {
  const token = getBotToken();
  const url = `${TELEGRAM_API_BASE}/bot${token}/answerCallbackQuery`;

  const payload: Record<string, unknown> = {
    callback_query_id: callbackQueryId,
  };

  if (text) {
    payload.text = text;
    payload.show_alert = showAlert;
  }

  const res = await telegramFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  return await res.json();
}

/** Bot commands shown in Telegram's Menu button. */
export const BOT_COMMANDS = [
  { command: "today", description: "Today's spending" },
  { command: "last", description: "Last 5 expenses" },
  { command: "month", description: "This month's total" },
  { command: "report", description: "Weekly report: image, rich message and file" },
  { command: "analysis", description: "Monthly breakdown with a note from Munshi" },
  { command: "insights", description: "Spending insights (/insights off to mute daily)" },
  { command: "budget", description: "Safe-to-spend & category limits" },
  { command: "emi", description: "Loans & EMIs, mark one paid" },
  { command: "owed", description: "Who owes whom, settle up" },
  { command: "lent", description: "They owe you: /lent 500 Rahul" },
  { command: "borrowed", description: "You owe them: /borrowed 500 Rahul" },
  { command: "ask", description: "Ask Munshi about your money" },
  { command: "categories", description: "Manage your categories" },
  { command: "bills", description: "What is due: bills, EMIs, card bills" },
  { command: "card", description: "Your credit cards: spend, free limit, due" },
  { command: "account", description: "Connected account, or disconnect" },
  { command: "help", description: "Everything the bot can do" },
];

/** Registers the command menu (idempotent, safe to call repeatedly). */
export async function setTelegramCommands() {
  const token = getBotToken();
  const res = await telegramFetch(`${TELEGRAM_API_BASE}/bot${token}/setMyCommands`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commands: BOT_COMMANDS }),
  });
  return await res.json();
}

/**
 * Registers the webhook URL with Telegram.
 */
export async function setTelegramWebhook(webhookUrl: string, secretToken?: string) {
  const token = getBotToken();
  const url = `${TELEGRAM_API_BASE}/bot${token}/setWebhook`;

  const payload: Record<string, unknown> = {
    url: webhookUrl,
    allowed_updates: ["message", "callback_query"],
  };

  if (secretToken) {
    payload.secret_token = secretToken;
  }

  const res = await telegramFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  return await res.json();
}

/**
 * Retrieves the current webhook status from Telegram.
 */
export async function getTelegramWebhookInfo() {
  const token = getBotToken();
  const url = `${TELEGRAM_API_BASE}/bot${token}/getWebhookInfo`;

  const res = await telegramFetch(url, {
    method: "GET",
  });

  return await res.json();
}

/** Shows "typing…" in the chat. Telegram clears it after ~5s or on the next message. */
export async function sendChatAction(chatId: number | string, action: "typing" = "typing") {
  const token = getBotToken();
  await telegramFetch(`${TELEGRAM_API_BASE}/bot${token}/sendChatAction`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, action }),
  }).catch(() => {});
}

/**
 * Keeps "typing…" visible while slow work (AI calls) runs, refreshing it every
 * 4s since Telegram drops it after ~5s.
 */
export async function withTyping<T>(chatId: number | string, work: () => Promise<T>): Promise<T> {
  void sendChatAction(chatId);
  const timer = setInterval(() => void sendChatAction(chatId), 4000);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}
