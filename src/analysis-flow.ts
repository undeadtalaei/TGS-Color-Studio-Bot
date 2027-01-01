/**
 * Pack analysis, admin only: analyze, edit by text, test before/after, then save.
 * Saved analysis is what all 200 themes are painted with.
 */
import { sourceLink } from "./card-source.js";
import type { ExtrasContext, Source } from "./extras.js";
import { makeRainbowLottie } from "./fx.js";
import type { PackProfile } from "./types.js";
import { openJson, sealJson } from "./private-store.js";
import { compressLottieToTgs, decompressTgsToLottie } from "./tgs-analyzer.js";
import { answerCallbackQuery, escapeHtml, fetchTelegramFileStream, getFileMeta, sendChatAction, sendMessage, sendSticker, type FetchLike } from "./telegram-api.js";
import { themeById } from "./themes.js";
import type { AppEnv, TelegramMessage } from "./types.js";

export type AnalysisContext = ExtrasContext & {
  isAdmin: (userId: number) => boolean;
  findProfile: (setName: string) => Promise<PackProfile | null>;
  saveProfile: (profile: PackProfile) => Promise<void>;
  analyze: (params: { setName: string; singleFileId: string; learnedBy: string; correctionText?: string; baseProfile?: PackProfile }) => Promise<{ profile: PackProfile; visionNote?: string }>;
};

const EDIT_MARK = "✏️ اصلاح تحلیل";
const FILE = "assets/analysis-drafts.json";
type Drafts = Record<string, PackProfile>; // "<admin id>:<set name>" -> unsaved analysis
let memory: Drafts = {};

async function updateDrafts<T>(env: AppEnv, fetchImpl: FetchLike, change: (drafts: Drafts) => T): Promise<T> {
  const repo = (env.GITHUB_REPO || "undeadtalaei/TGS-Color-Studio").trim();
  const branch = (env.GITHUB_BRANCH || "main").trim();
  const url = `https://api.github.com/repos/${repo}/contents/${FILE}`;
  const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "tgs-color-studio-bot" };
  let drafts = structuredClone(memory);
  let sha: string | undefined;
  if (env.GITHUB_TOKEN) {
    const res = await fetchImpl(`${url}?ref=${encodeURIComponent(branch)}`, { headers, cache: "no-store" });
    if (res.ok) {
      const file = (await res.json()) as { sha: string; content: string };
      sha = file.sha;
      drafts = (await openJson(JSON.parse(atob(file.content.replace(/\s/g, ""))), env.BOT_TOKEN)) as Drafts;
    } else if (res.status !== 404) throw new Error("drafts unavailable");
  }
  const before = JSON.stringify(drafts);
  const result = change(drafts);
  memory = drafts;
  if (env.GITHUB_TOKEN && JSON.stringify(drafts) !== before) {
    const content = btoa(await sealJson(drafts, env.BOT_TOKEN));
    const res = await fetchImpl(url, { method: "PUT", headers, body: JSON.stringify({ message: "chore(bot): update analysis drafts", content, branch, sha }) });
    if (!res.ok) throw new Error("draft not saved");
  }
  return result;
}

const button = (text: string, data: string) => ({ text, callback_data: data.slice(0, 64) });

/** Renders one theme with the given analysis (none = the built-in rules only) and sends it. */
export async function sendVersion(ctx: ExtrasContext, chatId: number, threadId: number | undefined, source: Source, themeId: string, parts: PackProfile["parts"], label: string) {
  const { env, fetchImpl } = ctx;
  const theme = themeById(themeId) || themeById("sunset")!;
  const meta = await getFileMeta(env.BOT_TOKEN, source.fileId, fetchImpl);
  const res = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path || "", fetchImpl);
  if (!res.ok) throw new Error("download failed");
  const original = await decompressTgsToLottie(new Uint8Array(await res.arrayBuffer()));
  let bytes = await compressLottieToTgs(makeRainbowLottie(original, parts, theme.style).lottie);
  if (bytes.byteLength > 64 * 1024) bytes = await compressLottieToTgs(makeRainbowLottie(original, parts, { ...theme.style, lite: true }).lottie);
  await sendMessage(env.BOT_TOKEN, chatId, label, undefined, fetchImpl, { messageThreadId: threadId });
  await sendSticker(env.BOT_TOKEN, { chatId, bytes, emoji: source.emoji || "✨", messageThreadId: threadId }, fetchImpl);
}

async function statusScreen(ctx: AnalysisContext, chatId: number, threadId: number | undefined, key: string, source: Source) {
  const profile = source.setName ? await ctx.findProfile(source.setName) : null;
  const rows = [[button(profile ? "🔁 تحلیل دوباره" : "🔬 تحلیل با AI", `an:run:${key}`)]];
  if (profile) rows[0].push(button("✏️ اصلاح با متن", `an:edit:${key}`));
  rows.push([button("🎨 تم‌ها", `th:${key}:0:s`), button("✖️ بستن", "nav:close")]);
  const state = !profile ? "تحلیل نشده" : profile.visionAnalyzed ? "تحلیل‌شده با AI ✅" : "تحلیل‌شده با موتور داخلی";
  const text = `🧠 <b>تحلیل پک ${escapeHtml(source.setName || "-")}</b>\nوضعیت: ${state}\nهر ۲۰۰ تم بر اساس تحلیل ذخیره‌شده رنگ می‌شن.`;
  await sendMessage(ctx.env.BOT_TOKEN, chatId, text + sourceLink(source.fileId, source.setName), { inline_keyboard: rows }, ctx.fetchImpl, { messageThreadId: threadId });
}

/** Builds a draft (new or text-corrected), shows before and after, and asks for approval. */
async function propose(ctx: AnalysisContext, chatId: number, threadId: number | undefined, userId: number, key: string, source: Source, correctionText?: string) {
  const { env, fetchImpl } = ctx;
  const say = (text: string) => sendMessage(env.BOT_TOKEN, chatId, text, undefined, fetchImpl, { messageThreadId: threadId });
  if (!source.setName) return void (await say("⚠️ این استیکر جزو هیچ پکی نیست، پس تحلیلش ذخیره نمی‌شه."));
  const draftKey = `${userId}:${source.setName}`;
  const saved = await ctx.findProfile(source.setName);
  const draft = await updateDrafts(env, fetchImpl, (d) => d[draftKey]);
  await say("⏳ دارم تحلیل می‌کنم…");
  await sendChatAction(env.BOT_TOKEN, chatId, "choose_sticker", fetchImpl, threadId);
  const result = await ctx.analyze({
    setName: source.setName,
    singleFileId: source.fileId,
    learnedBy: "admin",
    correctionText,
    baseProfile: correctionText ? draft || saved || undefined : undefined,
  });
  if (correctionText && result.visionNote) return void (await say(`⚠️ اصلاح انجام نشد: ${escapeHtml(result.visionNote)}`));
  await updateDrafts(env, fetchImpl, (d) => void (d[draftKey] = result.profile));
  await sendVersion(ctx, chatId, threadId, source, "sunset", saved?.parts || [], "⬅️ <b>قبل</b>");
  await sendVersion(ctx, chatId, threadId, source, "sunset", result.profile.parts, "➡️ <b>بعد</b>");
  const note = result.visionNote ? `\n⚠️ ${escapeHtml(result.visionNote)}` : "";
  await sendMessage(
    env.BOT_TOKEN,
    chatId,
    `این تحلیل ذخیره بشه؟${note}` + sourceLink(source.fileId, source.setName),
    { inline_keyboard: [[button("✅ ذخیره", `an:ok:${key}`), button("❌ رد", `an:no:${key}`)], [button("✏️ اصلاح با متن", `an:edit:${key}`)]] },
    fetchImpl,
    { messageThreadId: threadId }
  );
}

/** "/analyze" on a sticker, or a text reply to the edit question. */
export async function handleAnalysisMessage(ctx: AnalysisContext, msg: TelegramMessage): Promise<{ ok: true; handled: string } | null> {
  const text = (msg.text || "").trim();
  const replied = msg.reply_to_message;
  const isEdit = Boolean(replied?.from?.is_bot && replied.text?.startsWith(EDIT_MARK) && text && !text.startsWith("/"));
  if (!isEdit && !/^\/analyze(@\w+)?(\s|$)/i.test(text)) return null;
  if (!msg.from || !ctx.isAdmin(msg.from.id)) return null;
  const say = (m: string) => sendMessage(ctx.env.BOT_TOKEN, msg.chat.id, m, undefined, ctx.fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: msg.message_thread_id });
  const key = !isEdit && replied?.sticker?.is_animated ? ctx.keyFor(msg.chat.id, replied) : "edit";
  const source = replied ? ctx.sourceFor(key || "", replied) : null;
  if (!key || !source) {
    await say("روی یک استیکر متحرک ریپلای کن و <code>/analyze</code> بزن.");
  } else {
    try {
      if (isEdit) await propose(ctx, msg.chat.id, msg.message_thread_id, msg.from.id, ctx.keyFor(msg.chat.id, replied!) || key, source, text.slice(0, 500));
      else await statusScreen(ctx, msg.chat.id, msg.message_thread_id, key, source);
    } catch {
      await say("⚠️ تحلیل انجام نشد؛ دوباره امتحان کن.");
    }
  }
  return { ok: true, handled: isEdit ? "analysis_edit" : "analysis_status" };
}

export async function handleAnalysisCallback(
  ctx: AnalysisContext,
  cq: { id: string; data?: string; from: { id: number }; message?: TelegramMessage }
): Promise<{ ok: true; handled: string } | null> {
  const match = /^(an|cmp):(.*)$/.exec(cq.data || "");
  if (!match || !cq.message) return null;
  const { env, fetchImpl } = ctx;
  const chatId = cq.message.chat.id;
  const threadId = cq.message.message_thread_id;
  const answer = (text?: string, showAlert = false) => answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text, showAlert }, fetchImpl).catch(() => undefined);
  const parts = match[2].split(":");
  const action = match[1] === "cmp" ? "compare" : parts.length > 1 ? parts[0] : "status";
  const key = match[1] === "cmp" || parts.length === 1 ? parts[0] : parts[1];
  const source = ctx.sourceFor(key, cq.message.reply_to_message) || ctx.sourceFor(key, cq.message);
  if (!source) {
    await answer("استیکر اصلی پیدا نشد؛ دوباره بفرستش.", true);
    return { ok: true, handled: "analysis_no_source" };
  }
  try {
    if (action === "compare") {
      const profile = source.setName ? await ctx.findProfile(source.setName) : null;
      if (!profile) await answer("این پک هنوز تحلیل نشده؛ همین نسخه بدون تحلیله.", true);
      else {
        await answer("دارم می‌سازم…");
        await sendVersion(ctx, chatId, threadId, source, parts[1], profile.parts, "🧠 <b>با تحلیل</b>");
        await sendVersion(ctx, chatId, threadId, source, parts[1], [], "⚪️ <b>بدون تحلیل</b>");
      }
      return { ok: true, handled: "analysis_compare" };
    }
    if (!ctx.isAdmin(cq.from.id)) {
      await answer("تحلیل پک فقط برای ادمین رباته.", true);
      return { ok: true, handled: "analysis_forbidden" };
    }
    const draftKey = `${cq.from.id}:${source.setName}`;
    if (action === "ok" || action === "no") {
      const draft = await updateDrafts(env, fetchImpl, (d) => d[draftKey]);
      if (!draft) await answer("پیش‌نویسی نمونده؛ دوباره تحلیل کن.", true);
      else {
        if (action === "ok") await ctx.saveProfile(draft);
        await updateDrafts(env, fetchImpl, (d) => void delete d[draftKey]);
        await answer(action === "ok" ? "ذخیره شد ✅ همه‌ی تم‌ها از این استفاده می‌کنن." : "رد شد؛ چیزی تغییر نکرد.", true);
      }
    } else if (action === "edit") {
      await answer();
      await sendMessage(
        env.BOT_TOKEN,
        chatId,
        `${EDIT_MARK}\nدر جواب همین پیام بنویس چی عوض بشه. مثلاً: «نوک هم‌رنگ بدن نباشه»` + sourceLink(source.fileId, source.setName),
        { force_reply: true, selective: true } as never,
        fetchImpl,
        { messageThreadId: threadId }
      );
    } else if (action === "run") {
      await answer("شروع شد…");
      await propose(ctx, chatId, threadId, cq.from.id, key, source);
    } else {
      await answer();
      await statusScreen(ctx, chatId, threadId, key, source);
    }
  } catch {
    await answer("انجام نشد؛ دوباره امتحان کن.", true);
  }
  return { ok: true, handled: `analysis_${action}` };
}
