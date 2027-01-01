/** /save accepts only a sticker the bot colored for this same person, and only for a short time. */
import { splitOwner } from "./panels.js";
import type { TelegramMessage } from "./types.js";

export const SAVE_WINDOW_SECONDS = 60;

export function saveRefusal(msg: TelegramMessage, botToken: string, now = Date.now()): string | null {
  const reply = msg.reply_to_message as (TelegramMessage & { date?: number; reply_markup?: { inline_keyboard?: Array<Array<{ callback_data?: string }>> } }) | undefined;
  const botId = Number(botToken.split(":")[0]);
  if (!reply?.sticker || reply.from?.id !== botId) {
    return "فقط استیکرهایی که خودت با ربات رنگ کردی ذخیره می‌شن. روی همون استیکر ریپلای کن و <code>/save</code> بزن.";
  }
  // In a private chat every bot sticker is the user's own; in groups the buttons name the owner.
  if (msg.chat.type !== "private") {
    const mine = (reply.reply_markup?.inline_keyboard || []).flat().some((b) => splitOwner(b.callback_data || "").owner === msg.from?.id);
    if (!mine) return "🔒 فقط استیکر خودت رو می‌تونی ذخیره کنی.";
  }
  if (!reply.date || now / 1000 - reply.date > SAVE_WINDOW_SECONDS) {
    return `⌛️ مهلت ذخیره تموم شده (${SAVE_WINDOW_SECONDS} ثانیه). دوباره رنگش کن و سریع <code>/save</code> بزن.`;
  }
  return null;
}
