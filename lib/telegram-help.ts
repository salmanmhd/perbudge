/**
 * Telegram /help: a short overview with topic buttons. Each topic lists what
 * the bot actually supports. Plain text (no parse_mode) so examples never
 * break Markdown.
 */
import {
  answerCallbackQuery,
  editTelegramMessageText,
  sendTelegramMessage,
  type InlineKeyboardMarkup,
} from "@/lib/telegram";

type Topic = "log" | "reports" | "money" | "cats" | "alerts" | "tips";

const TOPICS: { id: Topic; label: string }[] = [
  { id: "log", label: "Logging" },
  { id: "reports", label: "Reports" },
  { id: "money", label: "EMIs & dues" },
  { id: "cats", label: "Categories" },
  { id: "alerts", label: "Alerts" },
  { id: "tips", label: "Tips" },
];

const OVERVIEW =
  "Perbudge bot\n\n" +
  "Log anything by just sending it:\n" +
  "250 biryani\n" +
  "+5000 salary\n\n" +
  "Quick commands:\n" +
  "/today · /month · /budget · /bills · /card · /emi · /owed · /ask · /account\n\n" +
  "Pick a topic for everything else";

const TOPIC_TEXT: Record<Topic, string> = {
  log:
    "Logging expenses & income\n\n" +
    "Send: amount + what it was\n" +
    "• 250 biryani\n" +
    "• ₹250 biryani  or  rs 250 biryani\n" +
    "• 99.50 coffee  (paise are fine)\n" +
    "• +5000 salary  (a leading + means income)\n\n" +
    "Choose the category with #:\n" +
    "• 150 coffee #food\n" +
    "• 1200 wifi #bills\n" +
    "A #tag that doesn't exist yet offers a button to create it.\n\n" +
    "Paid by credit card? Add @ and the card:\n" +
    "• 450 swiggy @axis  (matches the card's name or last 4)\n" +
    "• 450 swiggy @cc  (your default card)\n" +
    "Or tap 💳 Card under the saved entry.\n\n" +
    "Change the date:\n" +
    "• 500 petrol yest  (also: yesterday, -1d)\n" +
    "• 1200 wifi 18/10  (18 Oct this year)\n" +
    "• 3000 rent 01/11/2026\n\n" +
    "After saving you get buttons:\n" +
    "• Category to change it\n" +
    "• 💳 Card to pick the credit card\n" +
    "• ↩️ Undo to delete it\n" +
    "Only the latest message keeps its buttons.",

  reports:
    "Reports\n\n" +
    "• /today: today's total and items\n" +
    "• /last: your last 5 expenses\n" +
    "• /month: this month's total\n" +
    "• /report: your last 7 days as a picture\n" +
    "• /analysis: month breakdown by category + an AI tip\n" +
    "• /insights: spending insights right now\n" +
    "• /budget: safe-to-spend left, per-day amount, category limits\n" +
    "• /ask <question>: ask Munshi about your money, e.g.\n" +
    "  /ask can I afford a ₹30k phone this month?\n" +
    "  /ask where am I overspending?",

  money:
    "EMIs & money owed\n\n" +
    "Loans / EMIs:\n" +
    "• /emi (or /loans): all active EMIs, soonest due first\n" +
    "• Tap Paid on a loan once its EMI is debited\n\n" +
    "Money owed:\n" +
    "• /lent 500 Rahul dinner: Rahul owes you ₹500\n" +
    "• /borrowed 2000 Amit: you owe Amit ₹2,000\n" +
    "• /owed: everything open, with Settle buttons\n\n" +
    "Add due dates and loans on the website to include them in your forecast.",

  cats:
    "Categories\n\n" +
    "• /categories: manage them with buttons\n" +
    "• /cat add Pet care: new expense category\n" +
    "• /cat add +Freelance: new income category\n" +
    "• /cat rename Grocery to Food\n" +
    "• /cat delete Grocery\n" +
    "• /cancel: stop an add/rename that's waiting for a name\n\n" +
    "The bot remembers: log '250 biryani' once as Food and next time it's filed as Food automatically.",

  alerts:
    "Alerts & automatic messages\n\n" +
    "• Budget alert: after a log, a warning when a category passes 80% of its monthly limit (and again at 100%)\n" +
    "• Daily insights around 9 PM, only when there's something worth saying\n" +
    "• EMI reminder the evening before an EMI is due\n" +
    "• Monthly recap on the 1st: an AI summary of last month\n\n" +
    "• /insights off: mute the daily messages\n" +
    "• /insights on: turn them back on\n\n" +
    "Set category limits on the Budget page of the website.",

  tips:
    "Tips\n\n" +
    "• Type / to see the command menu\n" +
    "• /bills: what is due in the next 2 weeks, with a Paid button for each bill\n" +
    "• /card: your credit cards with spend, free limit, EMIs and due dates\n" +
    "• /account: see which account this chat is connected to, or disconnect\n" +
    "• Keep descriptions short and consistent (milk, petrol) so search and auto-categories work well\n" +
    "• Logged the wrong amount? Tap ↩️ Undo and send it again\n" +
    "• Everything you log here shows up instantly on the website\n" +
    "• On the website, Transactions has the full history, search and a monthly summary",
};

function keyboard(active?: Topic): InlineKeyboardMarkup {
  const rows: InlineKeyboardMarkup["inline_keyboard"] = [];
  for (let i = 0; i < TOPICS.length; i += 2) {
    rows.push(
      TOPICS.slice(i, i + 2).map((t) => ({
        text: t.id === active ? `• ${t.label} •` : t.label,
        callback_data: `help:${t.id}`,
      }))
    );
  }
  if (active) rows.push([{ text: "⬅️ Back", callback_data: "help:home" }]);
  return { inline_keyboard: rows };
}

export async function sendHelp(chatId: number) {
  await sendTelegramMessage(chatId, OVERVIEW, { reply_markup: keyboard() });
}

/** Handles help:* buttons. Returns true when handled. */
export async function handleHelpCallback(
  chatId: number,
  messageId: number | undefined,
  callbackQueryId: string,
  data: string
): Promise<boolean> {
  if (!data.startsWith("help:")) return false;
  const id = data.slice(5);
  const topic = TOPICS.find((t) => t.id === id)?.id;
  const text = topic ? TOPIC_TEXT[topic] : OVERVIEW;
  if (messageId) {
    await editTelegramMessageText(chatId, messageId, text, { reply_markup: keyboard(topic) });
  } else {
    await sendTelegramMessage(chatId, text, { reply_markup: keyboard(topic) });
  }
  await answerCallbackQuery(callbackQueryId);
  return true;
}
