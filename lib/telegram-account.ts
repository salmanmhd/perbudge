/**
 * Telegram /account: shows which Perbudge account this chat is connected to and
 * lets the user disconnect it from here. Plain text (no parse_mode) so emails
 * with underscores never break Markdown.
 */
import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import User, { type IUser } from "@/lib/models/user";
import {
  answerCallbackQuery,
  editTelegramMessageText,
  sendTelegramMessage,
  type InlineKeyboardMarkup,
} from "@/lib/telegram";

type AccountUser = Pick<IUser, "email" | "firstName" | "lastName"> & {
  _id: mongoose.Types.ObjectId;
};

function accountView(user: AccountUser): { text: string; keyboard: InlineKeyboardMarkup } {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ");
  const who = name ? `${name}\n${user.email}` : user.email;
  return {
    text: `This chat is connected to the Perbudge account:\n\n${who}\n\nTo use a different Telegram account, disconnect here, then connect the other one from Settings on the website.`,
    keyboard: {
      // The account id stops an old button from disconnecting a later link.
      inline_keyboard: [[{ text: "Disconnect", callback_data: `acct:ask:${user._id}` }]],
    },
  };
}

/** Handles /account and /disconnect. Returns true when handled. */
export async function handleAccountCommand(
  user: AccountUser,
  chatId: number,
  command: string
): Promise<boolean> {
  if (command !== "/account" && command !== "/disconnect") return false;
  const view = accountView(user);
  await sendTelegramMessage(chatId, view.text, { reply_markup: view.keyboard });
  return true;
}

/** Handles acct:* buttons. Returns true when handled. */
export async function handleAccountCallback(
  user: AccountUser,
  chatId: number,
  messageId: number | undefined,
  callbackQueryId: string,
  data: string
): Promise<boolean> {
  if (!data.startsWith("acct:")) return false;
  const [, step, accountId] = data.split(":");

  if (accountId !== String(user._id)) {
    await answerCallbackQuery(callbackQueryId, "This button is out of date. Send /account again.", true);
    return true;
  }

  const show = async (text: string, keyboard: InlineKeyboardMarkup = { inline_keyboard: [] }) => {
    if (messageId) await editTelegramMessageText(chatId, messageId, text, { reply_markup: keyboard });
    else await sendTelegramMessage(chatId, text, { reply_markup: keyboard });
  };

  if (step === "ask") {
    await show(`Disconnect this chat from ${user.email}?\n\nYour data stays in Perbudge. Telegram logging, reminders and recaps stop.`, {
      inline_keyboard: [
        [
          { text: "Yes, disconnect", callback_data: `acct:yes:${user._id}` },
          { text: "Cancel", callback_data: `acct:no:${user._id}` },
        ],
      ],
    });
  } else if (step === "yes") {
    await User.updateOne(
      { _id: user._id, telegramChatId: chatId },
      { $unset: { telegramChatId: 1, telegramLinkToken: 1, telegramPending: 1, telegramLastActionMsgId: 1 } }
    );
    revalidatePath("/dashboard/settings");
    await show(
      `Disconnected from ${user.email}.\n\nTo connect again, open Perbudge on the web, go to Settings and tap Connect Telegram Bot.`
    );
  } else {
    const view = accountView(user);
    await show(view.text, view.keyboard);
  }

  await answerCallbackQuery(callbackQueryId);
  return true;
}
