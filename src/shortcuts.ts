/**
 * Free-form coloring (/vibe, /c, /r, photo colors) would bypass the theme collection,
 * so players unlock it by level. AI-analyzed pack themes stay open to everyone.
 */
import type { ExtrasContext } from "./extras.js";
import { updateGame } from "./game.js";
import { levelOf, pointsForLevel } from "./themes.js";
import { answerCallbackQuery, sendMessage } from "./telegram-api.js";
import type { TelegramMessage } from "./types.js";

export const SHORTCUT_LEVEL = 5;

export function isShortcutMessage(msg: TelegramMessage): boolean {
  const text = (msg.text || msg.caption || "").trim();
  if (/^\/(vibe|generate|assistant|c|color|r|random|photo)(@\w+)?(\s|$)/i.test(text)) return true;
  // In private chats a photo replying to a sticker asks for its colors without any command.
  return msg.chat.type === "private" && Boolean(msg.photo?.length && msg.reply_to_message?.sticker);
}

export function isShortcutButton(data: string): boolean {
  if (/^(ws:apply|ws:applyid|pkp):/.test(data)) return true;
  // rc:tpl buttons belong to the AI-analyzed themes and stay open.
  return data.startsWith("rc:") && !/(^rc:|:)tpl:/.test(data);
}

/** The message to show when this player has not unlocked free coloring yet, otherwise null. */
async function lockedNotice(ctx: ExtrasContext, userId: number): Promise<string | null> {
  // Without a persistent store nobody could ever level up, so nothing is locked.
  if (!ctx.env.GITHUB_TOKEN) return null;
  if ((ctx.env.ADMIN_IDS || "").split(",").some((id) => Number(id.trim()) === userId)) return null;
  let points: number;
  try {
    points = await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players[String(userId)]?.points || 0, false);
  } catch {
    return null; // a storage outage must not break coloring
  }
  if (levelOf(points) >= SHORTCUT_LEVEL) return null;
  return `🔒 رنگ‌سازی آزاد از لول ${SHORTCUT_LEVEL} باز می‌شه. تو لول ${levelOf(points)} هستی و ${pointsForLevel(SHORTCUT_LEVEL) - points} امتیاز مونده. هر روز /spin بزن!`;
}

export async function gateShortcutMessage(ctx: ExtrasContext, msg: TelegramMessage) {
  if (!msg.from || !isShortcutMessage(msg)) return null;
  if (msg.chat.type !== "private" && !(await ctx.groupEnabled(msg.chat.id, msg.chat.title))) return null;
  const notice = await lockedNotice(ctx, msg.from.id);
  if (!notice) return null;
  await sendMessage(ctx.env.BOT_TOKEN, msg.chat.id, notice, undefined, ctx.fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: msg.message_thread_id });
  return { ok: true as const, handled: "shortcut_locked" };
}

export async function gateShortcutButton(ctx: ExtrasContext, cq: { id: string; data?: string; from: { id: number } }) {
  if (!isShortcutButton(cq.data || "")) return null;
  const notice = await lockedNotice(ctx, cq.from.id);
  if (!notice) return null;
  await answerCallbackQuery(ctx.env.BOT_TOKEN, { callbackQueryId: cq.id, text: notice, showAlert: true }, ctx.fetchImpl).catch(() => undefined);
  return { ok: true as const, handled: "shortcut_locked" };
}
