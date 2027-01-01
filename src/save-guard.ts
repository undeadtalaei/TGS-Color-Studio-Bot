/** /save accepts only a sticker the bot colored for this same person (no time limit). */
import { splitOwner } from "./panels.js";
import type { TelegramMessage } from "./types.js";

export function saveRefusal(msg: TelegramMessage, botToken: string, _now?: number): string | null {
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
  return null;
}
