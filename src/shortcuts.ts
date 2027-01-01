/**
 * The 200-theme collection is the only way to color. Older tools (AI theme sets, free colors,
 * old galleries) are retired here, and rainbow/disco work only once unlocked.
 */
import type { ExtrasContext } from "./extras.js";
import { updateGame } from "./game.js";
import { answerCallbackQuery, sendMessage } from "./telegram-api.js";
import type { TelegramMessage } from "./types.js";

const RETIRED_COMMAND = /^\/(ai|vibe|generate|assistant|c|color|r|random|photo|pulse)(@\w+)?(\s|$)/i;
export const RETIRED_BUTTON = /^(ai:|ws:|rc:|pkp:|nav:ducks|nav:tpl|gs:theme)/;

async function owns(ctx: ExtrasContext, userId: number, themeId: string): Promise<boolean> {
  try {
    return await updateGame(ctx.env, ctx.fetchImpl, (d) => Boolean(d.players[String(userId)]?.owned?.includes(themeId)), false);
  } catch {
    return false;
  }
}

/** Rewrites retired commands into /themes (the game handler then shows the collection). */
export async function redirectRetired(ctx: ExtrasContext, msg: TelegramMessage): Promise<void> {
  const text = (msg.text || msg.caption || "").trim();
  if (msg.chat.type === "private" && msg.photo?.length && msg.reply_to_message?.sticker) {
    msg.photo = undefined;
    msg.caption = undefined;
    msg.text = "/themes";
    return;
  }
  const animated = /^\/(rainbow|disco)(@\w+)?(\s|$)/i.exec(text);
  const locked = animated && msg.from && !(await owns(ctx, msg.from.id, animated[1].toLowerCase()));
  if (locked) {
    await sendMessage(ctx.env.BOT_TOKEN, msg.chat.id, "🔒 این تم هنوز برات باز نشده؛ با /spin جمعش کن.", undefined, ctx.fetchImpl, {
      replyToMessageId: msg.message_id,
      messageThreadId: msg.message_thread_id,
    });
  }
  // For bot admins the old /ai command opens the new analysis screen.
  if (/^\/ai(@\w+)?(\s|$)/i.test(text) && (ctx.env?.ADMIN_IDS || "").split(",").some((id) => Number(id.trim()) === msg.from?.id)) {
    msg.text = "/analyze";
    return;
  }
  if (locked || RETIRED_COMMAND.test(text)) {
    msg.photo = undefined;
    msg.caption = undefined;
    msg.text = locked ? "" : "/themes";
  }
}

export async function gateRetiredButton(ctx: ExtrasContext, cq: { id: string; data?: string }) {
  if (!RETIRED_BUTTON.test(cq.data || "")) return null;
  await answerCallbackQuery(ctx.env.BOT_TOKEN, { callbackQueryId: cq.id, text: "این بخش برداشته شده. تم‌ها: /themes", showAlert: true }, ctx.fetchImpl).catch(() => undefined);
  return { ok: true as const, handled: "retired_button" };
}
