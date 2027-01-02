import { gateRetiredButton, redirectRetired } from "./shortcuts.js";
import {
  extractSoroushText,
  normalizeSoroushUpdate,
  resolveSoroushApiBase,
  sendSoroushMessage,
  verifySoroushWebhookToken,
} from "./soroush-adapter.js";
import { panelFetch, splitOwner } from "./panels.js";
import { saveRefusal } from "./save-guard.js";
import { handleChallengeCallback, handleChallengeMessage, tickChallenges, type ChallengeContext } from "./challenge.js";
import { handleAnalysisCallback, handleAnalysisMessage, type AnalysisContext } from "./analysis-flow.js";
import { handleGameCallback, handleGameMessage, updateGame } from "./game.js";
import { readSourceLink, sourceLink } from "./card-source.js";
import { runPackTick } from "./pack-jobs.js";
import { handleExtrasCallback, handleExtrasMessage, type ExtrasContext } from "./extras.js";
import { FX_PRESETS, askVibePalettes, makeRainbowLottie, type FxStyle, type VibePalette } from "./fx.js";
import { Hono } from "hono";
import { collectLottieColorOccurrences, recolorLottieSemanticColors } from "./semantic-tgs-edit.js";
import { selectSemanticLottiePaths } from "./semantic-vision.js";
import { UserWorkspaceManager, type WorkspacePalette } from "./user-store.js";
import { PublishJobManager, type PublishJob, type PublishJobItem } from "./publish-job-store.js";
import { runPublishQueueWorker } from "./publish-worker.js";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppEnv, GlobalTemplate, PackProfile, StickerOriginRecord, TelegramInlineKeyboardMarkup, TelegramMessage, TelegramUpdate, VerifiedInitData } from "./types.js";
import { extractInitDataFromHeader, verifyTelegramInitData } from "./telegram-auth.js";
import {
  analyzePackAnatomy,
  buildDuckTemplateFromLottie,
  buildSingleSpecializedTemplateForPack,
  extractLottieColorStats,
  buildPaletteTemplateFromLottie,
  compressLottieToTgs,
  decompressTgsToLottie,
  listStickerColors,
  findBestTemplateMatch,
  findCanonicalRecipeMatch,
  generateSpecializedTemplatesForPack,
  PACK_SPECIALIZED_RECIPES,
  isValidHex,
  normalizeHex,
  parseAdminTemplateIntent,
  recolorLottieRandom,
  recolorLottieWithHex,
  recolorLottieWithTemplate,
  stripThemeCharacterPrefix,
} from "./tgs-analyzer.js";
import {
  ADMIN_BOT_COMMANDS,
  ANATOMY_ROLE_CYCLE,
  ANATOMY_ROLE_META,
  DEFAULT_BOT_COMMANDS,
  GROUP_BOT_COMMANDS,
  QUICK_RECOLOR_PRESETS,
  THEME_EMOJI_BY_SLUG,
  buildAdminConfirmDeleteScreen,
  buildAdminHomeScreen,
  buildAdminLearnedPacksScreen,
  buildAdminListScreen,
  buildAiKnownPackPickerScreen,
  buildAiUnknownPackScreen,
  buildPackLearnEditorScreen,
  buildDuckGalleryScreen,
  buildGroupHelpScreen,
  buildGroupPackCard,
  buildGroupQuickPickerKeyboard,
  buildGroupSettingsScreen,
  buildGroupWelcomeScreen,
  buildHelpScreen,
  buildHomeScreen,
  buildQuickPacksScreen,
  buildRecoloredStickerKeyboard,
  buildStickerActionKeyboard,
  buildTemplateDetailScreen,
  buildUserStudioScreen,
  buildUserProfileScreen,
  btnDanger,
  btnGlass,
  btnPrimary,
  btnSuccess,
  type GalleryCategory,
} from "./bot-ui.js";
import {
  deleteGlobalTemplate,
  isAdminUser,
  parseAdminIds,
  readGlobalCatalog,
  resolveTemplatePack,
  upsertGlobalTemplate,
  upsertGlobalTemplatesBatch,
} from "./global-store.js";
import { GroupSettingsManager } from "./group-store.js";
import { buildAdminAnalyticsKeyboard, buildAdminAnalyticsReport, formatAdminSectionHtml, isBotAdminUser, type AdminReportSection } from "./admin-analytics.js";
import { evaluateGroupPublishRequest as _evalGroupPublish, formatGroupJobStatusMessage as _fmtGroupJob, isGroupChatId as _isGroupChatId } from "./group-publish-readiness.js";
void _evalGroupPublish; void _fmtGroupJob; void _isGroupChatId;
import { PackProfileManager } from "./pack-store.js";
import { analyzePackWithVision, bytesToBase64, guessImageMimeType, hasConfiguredGeminiKey,
  clearVisionCacheForPack,
  isPackForgotten,
  markPackForgotten,
  unmarkPackForgotten,
  hasConfiguredVisionProvider, type VisionImageInput } from "./vision-anatomy.js";
import {
  addStickerToSet,
  answerCallbackQuery,
  answerInlineQuery,
  buildUniqueSetName,
  createNewStickerSet,
  deleteStickerFromSet,
  deleteMessage,
  escapeHtml,
  extractPackNameFromText,
  fetchTelegramFileStream,
  getChatMember,
  getCustomEmojiStickers,
  getFileMeta,
  getUserProfilePhotos,
  getStickerSet,
  isOwnedSetName,
  isValidTgsGzip,
  sanitizeEmoji,
  paceFloodControl,
  resolveBotUsername,
  getTelegramWebhookInfo,
  editMessageText,
  sendChatAction,
  sendMessage,
  sendSticker,
  sendStickerByFileId,
  sendTgsDocument,
  setMyCommands,
  setTelegramMenuButton,
  setTelegramWebhook,
  TelegramApiError,
  type FetchLike,
  type UploadStickerItem,
} from "./telegram-api.js";

const DEFAULT_MINI_APP_URL = "https://undeadtalaei.github.io/TGS-Color-Studio/";
const DEFAULT_ORIGIN = "https://undeadtalaei.github.io";
const TME_BASE = "https://t.me";
const MAX_FILES_PER_CREATE = 50;
const MAX_FILES_PER_APPEND = 10;
const PUBLISH_APPEND_BUDGET_MS = 22_000;
const MAX_PUBLISH_REQUEST_BYTES = 4 * 1024 * 1024;
const MAX_SINGLE_TGS_REQUEST_BYTES = 96 * 1024;
const MAX_PUBLISH_JOBS_REQUEST_BYTES = 1024 * 1024;
const MAX_VISION_REQUEST_BYTES = 1_600_000;
const MAX_ADMIN_TEMPLATE_BYTES = 256 * 1024;

/** Buffers a request only up to a strict cap; rejects oversized bodies even without Content-Length. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

async function readRequestBodyLimited(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isSafeInteger(length) || length < 0 || length > maxBytes) return null;
  }
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

type WebhookStatus = { known: boolean; active: boolean };
let webhookStatusCache: { at: number; status: WebhookStatus } | null = null;

async function readWebhookStatus(env: AppEnv, fetchImpl: FetchLike): Promise<WebhookStatus> {
  const now = Date.now();
  if (webhookStatusCache && now - webhookStatusCache.at < 30_000) return webhookStatusCache.status;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const boundedFetch = ((input: RequestInfo | URL, init?: RequestInit) =>
      fetchImpl(input, { ...init, signal: controller.signal })) as FetchLike;
    const info = await getTelegramWebhookInfo(env.BOT_TOKEN, boundedFetch);
    const status = { known: true, active: Boolean(info.url) };
    webhookStatusCache = { at: now, status };
    return status;
  } catch {
    const status = { known: false, active: false };
    webhookStatusCache = { at: now, status };
    return status;
  } finally {
    clearTimeout(timer);
  }
}

type AppVariables = {
  auth: VerifiedInitData;
};

export interface CreateAppOptions {
  fetchImpl?: FetchLike;
  floodPaceMs?: number;
  /** Keeps the retired coloring tools reachable; used by their older tests only. */
  legacyTools?: boolean;
  groupCooldownMs?: number;
  msgLockMs?: number;
  apiRateLimitMax?: number;
  apiRateLimitWindowMs?: number;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function getEnv(c: Context<{ Bindings: AppEnv; Variables: AppVariables }>): AppEnv {
  const bindings = (c.env || {}) as Partial<AppEnv>;
  const procEnv = (typeof process !== "undefined" && process.env ? process.env : {}) as Partial<AppEnv>;
  return {
    BOT_TOKEN: bindings.BOT_TOKEN || procEnv.BOT_TOKEN || "",
    BOT_USERNAME: bindings.BOT_USERNAME || procEnv.BOT_USERNAME || "",
    WEBHOOK_SECRET: bindings.WEBHOOK_SECRET || procEnv.WEBHOOK_SECRET || "",
    PUBLISH_CRON_SECRET: bindings.PUBLISH_CRON_SECRET || procEnv.PUBLISH_CRON_SECRET || "",
    MINI_APP_URL: bindings.MINI_APP_URL || procEnv.MINI_APP_URL || DEFAULT_MINI_APP_URL,
    MINI_APP_DIRECT_URL: bindings.MINI_APP_DIRECT_URL || procEnv.MINI_APP_DIRECT_URL || "",
    PUBLIC_API_URL: bindings.PUBLIC_API_URL || procEnv.PUBLIC_API_URL || "",
    ALLOWED_ORIGINS: bindings.ALLOWED_ORIGINS || procEnv.ALLOWED_ORIGINS || DEFAULT_ORIGIN,
    INIT_DATA_MAX_AGE_SEC: bindings.INIT_DATA_MAX_AGE_SEC || procEnv.INIT_DATA_MAX_AGE_SEC || "3600",
    ADMIN_IDS: bindings.ADMIN_IDS || procEnv.ADMIN_IDS || "",
    GITHUB_TOKEN: bindings.GITHUB_TOKEN || procEnv.GITHUB_TOKEN || "",
    GITHUB_REPO: bindings.GITHUB_REPO || procEnv.GITHUB_REPO || "undeadtalaei/TGS-Color-Studio",
    GITHUB_BRANCH: bindings.GITHUB_BRANCH || procEnv.GITHUB_BRANCH || "main",
    GEMINI_API_KEY: bindings.GEMINI_API_KEY || procEnv.GEMINI_API_KEY || "",
    GEMINI_API_KEYS: bindings.GEMINI_API_KEYS || procEnv.GEMINI_API_KEYS || "",
    GEMINI_VISION_MODEL: bindings.GEMINI_VISION_MODEL || procEnv.GEMINI_VISION_MODEL || "",
    OPENROUTER_API_KEY: bindings.OPENROUTER_API_KEY || procEnv.OPENROUTER_API_KEY || "",
    OPENROUTER_VISION_MODEL: bindings.OPENROUTER_VISION_MODEL || procEnv.OPENROUTER_VISION_MODEL || "",
    AI_PROVIDER_ORDER: bindings.AI_PROVIDER_ORDER || procEnv.AI_PROVIDER_ORDER || "gemini,openrouter",
  };
}

function normalizeOriginEntry(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "*") return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function resolveCorsOrigin(requestOrigin: string | undefined, allowedRaw: string): string {
  const list = allowedRaw
    .split(",")
    .map(normalizeOriginEntry)
    .filter(Boolean);
  if (list.includes("*")) return "*";
  const reqNorm = requestOrigin ? requestOrigin.trim().replace(/\/+$/, "") : "";
  if (reqNorm && list.includes(reqNorm)) return reqNorm;
  if (reqNorm && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqNorm)) {
    return reqNorm;
  }
  return list[0] || DEFAULT_ORIGIN;
}

function buildMiniAppLink(
  miniAppUrl: string,
  apiOrigin: string,
  opts?: string | { setName?: string; fileId?: string; fileName?: string }
): string {
  const url = new URL(miniAppUrl || DEFAULT_MINI_APP_URL);
  if (typeof opts === "string") {
    if (opts) url.searchParams.set("set", opts);
  } else if (opts) {
    if (opts.setName) url.searchParams.set("set", opts.setName);
    if (opts.fileId) url.searchParams.set("file", opts.fileId);
    if (opts.fileName) url.searchParams.set("name", opts.fileName.slice(0, 64));
  }
  if (apiOrigin) url.searchParams.set("api", apiOrigin);
  url.searchParams.set("v", "4.18.0");
  return url.toString();
}

function isGroupChat(chat?: { type?: string }): boolean {
  return chat?.type === "group" || chat?.type === "supergroup";
}

function buildGroupStudioUrl(botUsername: string, env: AppEnv, startParam?: string): string {
  const cleanBot = (botUsername || env.BOT_USERNAME || "").trim().replace(/^@/, "");
  const directBase = (env.MINI_APP_DIRECT_URL || "").trim().replace(/\/+$/, "");
  if (directBase && directBase.toLowerCase().startsWith(`${TME_BASE}/`)) {
    return startParam ? `${directBase}?startapp=${encodeURIComponent(startParam)}` : directBase;
  }
  if (cleanBot) {
    return startParam
      ? `${TME_BASE}/${cleanBot}?start=${encodeURIComponent(startParam)}`
      : `${TME_BASE}/${cleanBot}`;
  }
  return env.MINI_APP_URL || DEFAULT_MINI_APP_URL;
}

function parseSlashCommand(
  rawText: string,
  botUsername: string
): { cmd: string; arg: string; addressedToOtherBot: boolean } | null {
  const m = (rawText || "").trim().match(/^\/([a-zA-Z0-9_]+|تم)(?:@([a-zA-Z0-9_]+))?(?:\s+([\s\S]+))?$/);
  if (!m) return null;
  const cmd = m[1].toLowerCase();
  const targetBot = (m[2] || "").toLowerCase();
  const ownBot = (botUsername || "").trim().replace(/^@/, "").toLowerCase();
  const addressedToOtherBot = Boolean(targetBot && ownBot && targetBot !== ownBot);
  return { cmd, arg: (m[3] || "").trim(), addressedToOtherBot };
}


function extractTgsFileFromMessage(msg?: TelegramMessage): { fileId: string; fileName: string } | null {
  if (!msg) return null;
  if (msg.sticker && msg.sticker.is_animated && msg.sticker.file_id) {
    return { fileId: msg.sticker.file_id, fileName: `${msg.sticker.set_name || "sticker"}.tgs` };
  }
  if (msg.document && msg.document.file_id) {
    const nm = (msg.document.file_name || "").trim();
    if (nm.toLowerCase().endsWith(".tgs") || msg.document.mime_type === "application/x-tgsticker") {
      return { fileId: msg.document.file_id, fileName: nm || "sticker.tgs" };
    }
  }
  return null;
}

function formatTemplateSummaryHtml(tpl: GlobalTemplate): string {
  const lines = [
    `✅ <b>قالب جهانی با موفقیت برای همه منتشر شد!</b>`,
    ``,
    `🏷 نام: <b>${escapeHtml(tpl.name)}</b>`,
    `📂 دسته: <b>${escapeHtml(tpl.group)}</b>`,
    `🆔 شناسه: <code>${escapeHtml(tpl.id)}</code>`,
  ];
  if (tpl.mappings.length > 0) {
    lines.push("", "🎨 <b>نگاشت رنگ‌های استخراج‌شده:</b>");
    for (const m of tpl.mappings.slice(0, 8)) {
      lines.push(`• <code>${escapeHtml(m.source)}</code> ➔ <code>${escapeHtml(m.target)}</code>${m.label ? ` (${escapeHtml(m.label)})` : ""}`);
    }
  } else if (tpl.palette.length > 0) {
    lines.push("", `🎨 پالت: ${tpl.palette.map((h) => `<code>${escapeHtml(h)}</code>`).join(" · ")}`);
  }
  lines.push("", "الان هر کاربری مینی‌اپ یا سایت رو باز کنه این قالب براش میاد.");
  return lines.join("\n");
}

export function createApp(options: CreateAppOptions = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseFetch = fetchImpl;
  const floodPaceMs = options.floodPaceMs ?? 420;
  const groupCooldownMs = options.groupCooldownMs ?? 8000;
  const msgLockMs = options.msgLockMs ?? 2500;
  const groupStore = new GroupSettingsManager();
  const packStore = new PackProfileManager();
  const userStore = new UserWorkspaceManager();
  const handlePersonalStickerCommand = async (env: AppEnv, command: "save" | "delete" | "mypack" | "packcount", msg: TelegramMessage, chatId: number, threadId: number | undefined, userId: number): Promise<string> => {
    const reply = msg.reply_to_message;
    const replySticker = reply?.sticker;
    if (!msg.from?.id) {
      await sendMessage(env.BOT_TOKEN, chatId, "برای ساخت پک اختصاصی، باید پیام با حساب شخصی ارسال شود؛ ارسال ناشناس گروه قابل استفاده نیست.", undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
      return "personal_pack_anonymous_sender";
    }
    const workspace = await userStore.getWorkspace(env, userId, fetchImpl);
    const replyOpts = { replyToMessageId: msg.message_id, messageThreadId: threadId };
    if (command === "save") {
      if (!replySticker || replySticker.type !== "regular") {
        await sendMessage(env.BOT_TOKEN, chatId, "برای ذخیره، روی یک استیکر معمولی ریپلای کن و <code>/save</code> بفرست. استیکرهای custom emoji و ماسک پشتیبانی نمی‌شوند.", undefined, fetchImpl, replyOpts);
        return "personal_pack_usage";
      }
      if (!env.GITHUB_TOKEN) {
        await sendMessage(env.BOT_TOKEN, chatId, "⚠️ ذخیره‌سازی دائمی پک شخصی هنوز پیکربندی نشده است. اتصال ذخیره‌ساز GitHub ربات لازم است.", undefined, fetchImpl, replyOpts);
        return "personal_pack_storage_unavailable";
      }
      const refusal = options.legacyTools ? null : saveRefusal(msg, env.BOT_TOKEN);
      if (refusal) {
        await sendMessage(env.BOT_TOKEN, chatId, refusal, undefined, fetchImpl, replyOpts);
        return "personal_pack_refused";
      }
      const format = replySticker.is_video ? "video" : replySticker.is_animated ? "animated" : "static";
      const item: UploadStickerItem = { fileId: replySticker.file_id, fileName: `${replySticker.file_unique_id}.${format === "video" ? "webm" : format === "animated" ? "tgs" : "webp"}`, emoji: replySticker.emoji || "✨", format };
      const botName = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl);
      let pack = workspace.personalStickerPack;
      let count = 0;
      if (pack?.name) {
        try {
          const current = await getStickerSet(env.BOT_TOKEN, pack.name, fetchImpl);
          count = current.stickers.length;
          if (current.stickers.some((sticker) => sticker.file_unique_id === replySticker.file_unique_id)) {
            await sendMessage(env.BOT_TOKEN, chatId, `این استیکر از قبل داخل پک شخصی‌ات هست.\n📦 <a href="https://t.me/addstickers/${pack.name}">مشاهده پک</a> · ${count} استیکر`, undefined, fetchImpl, replyOpts);
            return "personal_pack_duplicate";
          }
          if (count >= 120) {
            await sendMessage(env.BOT_TOKEN, chatId, `پک شخصی‌ات به سقف ۱۲۰ استیکر رسیده است.\n📦 <a href="https://t.me/addstickers/${pack.name}">مشاهده پک</a>`, undefined, fetchImpl, replyOpts);
            return "personal_pack_full";
          }
          await addStickerToSet(env.BOT_TOKEN, { userId, name: pack.name, item }, fetchImpl);
          count += 1;
        } catch (error) {
          const detail = error instanceof Error ? error.message : "Telegram API error";
          if (detail.includes("PEER_ID_INVALID")) {
            await sendMessage(env.BOT_TOKEN, chatId, `برای مدیریت پک، اول ربات را در پی‌وی فعال کن: <a href="https://t.me/${botName}?start=personal_pack">باز کردن گفت‌وگوی خصوصی ربات</a>؛ سپس <code>/start</code> بفرست و دوباره امتحان کن.`, undefined, fetchImpl, replyOpts);
          } else {
            await sendMessage(env.BOT_TOKEN, chatId, `⚠️ افزودن استیکر انجام نشد: <code>${escapeHtml(detail.slice(0, 220))}</code>`, undefined, fetchImpl, replyOpts);
          }
          return "personal_pack_add_failed";
        }
      } else {
        const title = `پک شخصی ${msg.from?.first_name || "کاربر"}`.slice(0, 64);
        const name = buildUniqueSetName(userId, "my_stickers", botName);
        try {
          await createNewStickerSet(env.BOT_TOKEN, { userId, name, title, stickerType: "regular", items: [item] }, fetchImpl);
          pack = { name, title, count: 1 };
          count = 1;
        } catch (error) {
          const detail = error instanceof Error ? error.message : "Telegram API error";
          if (detail.includes("PEER_ID_INVALID")) {
            await sendMessage(env.BOT_TOKEN, chatId, `برای ساخت پک، اول باید ربات را در گفت‌وگوی خصوصی فعال کنی. از این لینک وارد پی‌وی شو و <code>/start</code> بفرست؛ بعد دوباره روی همان استیکر ریپلای کن و <code>/save</code> بزن.\n<a href="https://t.me/${botName}?start=personal_pack">باز کردن گفت‌وگوی خصوصی ربات</a>`, undefined, fetchImpl, replyOpts);
          } else {
            await sendMessage(env.BOT_TOKEN, chatId, `⚠️ ساخت پک شخصی انجام نشد: <code>${escapeHtml(detail.slice(0, 220))}</code>`, undefined, fetchImpl, replyOpts);
          }
          return "personal_pack_create_failed";
        }
      }
      const saved = await userStore.setPersonalStickerPack(env, userId, { name: pack!.name, title: pack!.title, count }, fetchImpl);
      const note = saved.persisted ? "" : "\n⚠️ پک ساخته شد، اما ذخیره مشخصات آن در مخزن پایدار تأیید نشد.";
      await sendMessage(env.BOT_TOKEN, chatId, `✅ استیکر به پک شخصی‌ات اضافه شد!\n📦 <a href="https://t.me/addstickers/${pack!.name}">باز کردن پک من</a>\n🔢 تعداد: ${count}${note}`, undefined, fetchImpl, replyOpts);
      return "personal_pack_saved";
    }
    const pack = workspace.personalStickerPack;
    if (!pack?.name) {
      await sendMessage(env.BOT_TOKEN, chatId, "هنوز پک شخصی نداری. روی یک استیکر ریپلای کن و <code>/save</code> بفرست تا ساخته شود.", undefined, fetchImpl, replyOpts);
      return "personal_pack_empty";
    }
    if (command === "delete") {
      if (!replySticker || replySticker.type !== "regular") {
        await sendMessage(env.BOT_TOKEN, chatId, "برای حذف، روی همان استیکر در پک شخصی‌ات ریپلای کن و <code>/delete</code> بفرست.", undefined, fetchImpl, replyOpts);
        return "personal_pack_delete_usage";
      }
      try {
        const current = await getStickerSet(env.BOT_TOKEN, pack.name, fetchImpl);
        const target = current.stickers.find((sticker) => sticker.file_unique_id === replySticker.file_unique_id);
        if (!target) {
          await sendMessage(env.BOT_TOKEN, chatId, "این استیکر داخل پک شخصی‌ات پیدا نشد؛ فقط استیکرهای همان پک قابل حذف‌اند.", undefined, fetchImpl, replyOpts);
          return "personal_pack_delete_not_found";
        }
        await deleteStickerFromSet(env.BOT_TOKEN, target.file_id, fetchImpl);
        const count = Math.max(0, current.stickers.length - 1);
        await userStore.setPersonalStickerPack(env, userId, { name: pack.name, title: pack.title, count }, fetchImpl);
        await sendMessage(env.BOT_TOKEN, chatId, `🗑 استیکر از پک شخصی‌ات حذف شد.\n🔢 تعداد باقی‌مانده: ${count}\n<a href="https://t.me/addstickers/${pack.name}">باز کردن پک</a>`, undefined, fetchImpl, replyOpts);
        return "personal_pack_deleted";
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Telegram API error";
        await sendMessage(env.BOT_TOKEN, chatId, `⚠️ حذف استیکر انجام نشد: <code>${escapeHtml(detail.slice(0, 220))}</code>`, undefined, fetchImpl, replyOpts);
        return "personal_pack_delete_failed";
      }
    }
    let count = pack.count;
    try { count = (await getStickerSet(env.BOT_TOKEN, pack.name, fetchImpl)).stickers.length; } catch { /* use saved count when Telegram lookup is temporarily unavailable */ }
    const link = `https://t.me/addstickers/${pack.name}`;
    const message = command === "mypack" ? `📦 <b>پک اختصاصی تو</b>\n<a href="${link}">باز کردن پک در تلگرام</a>\n🔢 تعداد استیکرها: ${count}` : `🔢 تعداد استیکرهای پک شخصی: <b>${count}</b>\n<a href="${link}">مشاهده پک</a>`;
    await sendMessage(env.BOT_TOKEN, chatId, message, undefined, fetchImpl, replyOpts);
    return command === "mypack" ? "personal_pack_link" : "personal_pack_count";
  };
  const publishJobStore = new PublishJobManager();
  const learnDrafts = new Map<string, { profile: PackProfile; sampleLottie: Record<string, unknown> | null; thumbImages: VisionImageInput[]; manualMode: boolean; visionNote?: string; updatedAt: number }>();
  const aiFeedbackDrafts = new Map<string, { profile: PackProfile; thumbImages: VisionImageInput[]; origin: StickerOriginRecord; updatedAt: number }>();
  const pendingAiFeedback = new Map<string, { originKey: string; updatedAt: number; expiresAt: number }>();
  const userGroupCooldowns = new Map<string, number>();
  const msgActionLocks = new Map<string, number>();
  const groupAdminCache = new Map<string, { ok: boolean; until: number }>();
  const stickerOriginsByMsg = new Map<string, StickerOriginRecord>();
  const stickerOriginsByUniqueId = new Map<string, StickerOriginRecord>();
  const stickerOriginsByKey = new Map<string, StickerOriginRecord>();
  let originSeq = 0;
  const learningInFlight = new Set<string>();
  const reportedStickers = new Set<string>();
  const fxCooldown = new Map<number, number>();
  // Starts the next slice without waiting for it: the called function keeps running on its own.
  const apiRateBuckets = new Map<string, { count: number; resetAt: number }>();
  const apiRateLimitMax = options.apiRateLimitMax ?? 120;
  const apiRateLimitWindowMs = options.apiRateLimitWindowMs ?? 60_000;
  const checkApiRateLimit = (key: string): number => {
    if (apiRateLimitMax <= 0) return 0;
    const now = Date.now();
    const cur = apiRateBuckets.get(key);
    if (!cur || cur.resetAt <= now) {
      if (apiRateBuckets.size > 2000) apiRateBuckets.clear();
      apiRateBuckets.set(key, { count: 1, resetAt: now + apiRateLimitWindowMs });
      return 0;
    }
    if (cur.count >= apiRateLimitMax) {
      return Math.max(1, Math.ceil((cur.resetAt - now) / 1000));
    }
    cur.count += 1;
    return 0;
  };

  const kickPackTick = async (env: AppEnv, origin: string): Promise<void> => {
    const cronSecret = (env.PUBLISH_CRON_SECRET || env.WEBHOOK_SECRET || "").trim();
    const headers: Record<string, string> = {};
    if (cronSecret) headers["X-Cron-Secret"] = cronSecret;
    await fetchImpl(`${origin}/api/recolor/tick`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(1500),
    }).catch(() => undefined);
  };
  const challengeContext = (env: AppEnv, origin: string, send: typeof fetchImpl): ChallengeContext => ({
    ...extrasContext(env, origin),
    fetchImpl: send,
    isGroupAdmin: (chatId, userId) => isGroupAdmin(env, chatId, userId),
  });
  const extrasContext = (env: AppEnv, origin: string): ExtrasContext => ({
    kick: () => kickPackTick(env, origin),
    env,
    fetchImpl,
    partsFor: async (setName) => (setName ? (await packStore.findProfile(env, { setName }, fetchImpl).catch(() => null))?.parts || [] : []),
    sourceFor: (key, replied) => {
      const chatId = replied?.chat?.id ?? 0;
      const origin = stickerOriginsByKey.get(key) || resolveStickerOrigin(chatId, replied)?.origin;
      return origin ? { fileId: origin.fileId, setName: origin.profileSetName || origin.setName, emoji: origin.emoji } : null;
    },
    keyFor: (chatId, sticker) => resolveStickerOrigin(chatId, sticker)?.originKey || null,
    groupEnabled: async (chatId, title) => (await groupStore.getSettings(env, chatId, title, fetchImpl)).enabled,
    mayUseAi: async (chatId, userId, title) =>
      (await groupStore.getSettings(env, chatId, title, fetchImpl)).aiAdminsOnly === false || (await isGroupAdmin(env, chatId, userId)),
    botUsername: () => resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(() => env.BOT_USERNAME || ""),
    personalPackFor: async (userId) => (await userStore.getWorkspace(env, userId, fetchImpl).catch(() => null))?.personalStickerPack,
  });
  const FX_MENU_TEXT = "🎇 <b>استودیو افکت</b>\nیک لمس کن تا ساخته بشه. برای حس‌وحال دلخواه هم ریپلای کن: <code>/vibe شب بارونی</code>";
  const fxMenuKeyboard = (originKey: string) => {
    const buttons = FX_PRESETS.map((p) => btnGlass(p.label, { callback_data: `fxr:${originKey}:${p.id}` }));
    const rows = [buttons.slice(0, 3)];
    for (let i = 3; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
    rows.push([
      btnPrimary("🖼 پیش‌نمایش تم‌ها", { callback_data: `pv:${originKey}:0` }),
      btnPrimary("📦 رنگ کل پک", { callback_data: `pk:${originKey}:menu` }),
    ]);
    rows.push([btnGlass("✖️ بستن", { callback_data: "nav:close" })]);
    return { inline_keyboard: rows };
  };

  const makeOriginKey = (origin: StickerOriginRecord): string => {
    for (const [k, v] of stickerOriginsByKey.entries()) {
      if (v.fileId === origin.fileId && v.setName === origin.setName) {
        return k;
      }
    }
    if (stickerOriginsByKey.size > 400) {
      const oldest = stickerOriginsByKey.keys().next().value;
      if (oldest) stickerOriginsByKey.delete(oldest);
    }
    originSeq = (originSeq + 1) % 1_000_000;
    const key = `o${originSeq.toString(36)}${(origin.fileUniqueId || origin.fileId).replace(/[^A-Za-z0-9]/g, "").slice(-4)}`;
    stickerOriginsByKey.set(key, origin);
    return key;
  };

  const bindSentStickerToOrigin = (
    chatIdTarget: number,
    sentMsg: TelegramMessage | null,
    origin: StickerOriginRecord
  ): void => {
    if (!sentMsg) return;
    if (stickerOriginsByMsg.size > 600) {
      const oldest = stickerOriginsByMsg.keys().next().value;
      if (oldest) stickerOriginsByMsg.delete(oldest);
    }
    if (sentMsg.message_id) {
      stickerOriginsByMsg.set(`${chatIdTarget}:${sentMsg.message_id}`, origin);
    }
    const uniq = sentMsg.sticker?.file_unique_id;
    if (uniq) {
      if (stickerOriginsByUniqueId.size > 600) {
        const oldest = stickerOriginsByUniqueId.keys().next().value;
        if (oldest) stickerOriginsByUniqueId.delete(oldest);
      }
      stickerOriginsByUniqueId.set(uniq, origin);
    }
  };

  const resolveStickerOrigin = (
    chatIdTarget: number,
    targetMsg?: TelegramMessage | null
  ): { origin: StickerOriginRecord; originKey: string; fromRegistry: boolean } | null => {
    if (!targetMsg) return null;
    const byMsg = targetMsg.message_id
      ? stickerOriginsByMsg.get(`${chatIdTarget}:${targetMsg.message_id}`)
      : undefined;
    if (byMsg) {
      return { origin: byMsg, originKey: makeOriginKey(byMsg), fromRegistry: true };
    }
    const uniq = targetMsg.sticker?.file_unique_id;
    const byUniq = uniq ? stickerOriginsByUniqueId.get(uniq) : undefined;
    if (byUniq) {
      return { origin: byUniq, originKey: makeOriginKey(byUniq), fromRegistry: true };
    }
    const linked = readSourceLink(targetMsg);
    const extracted = extractTgsFileFromMessage(targetMsg) || (linked ? { fileId: linked.fileId, fileName: "sticker.tgs" } : null);
    if (!extracted) return null;
    const fresh: StickerOriginRecord = {
      fileId: extracted.fileId,
      fileName: extracted.fileName,
      fileUniqueId: targetMsg.sticker?.file_unique_id,
      setName: targetMsg.sticker?.set_name || linked?.setName,
      emoji: targetMsg.sticker?.emoji || "✨",
      thumbFileId: targetMsg.sticker?.thumbnail?.file_id || targetMsg.sticker?.thumb?.file_id,
      createdAt: Date.now(),
    };
    return { origin: fresh, originKey: makeOriginKey(fresh), fromRegistry: false };
  };

  const checkGroupUserCooldown = (chatId: number, userId: number, overrideMs?: number): number => {
    const effectiveMs = typeof overrideMs === "number" ? overrideMs : groupCooldownMs;
    if (effectiveMs <= 0) return 0;
    const now = Date.now();
    const key = `${chatId}:${userId}`;
    const last = userGroupCooldowns.get(key) || 0;
    const rem = last + effectiveMs - now;
    if (rem > 0) return Math.ceil(rem / 1000);
    if (userGroupCooldowns.size > 1000) userGroupCooldowns.clear();
    userGroupCooldowns.set(key, now);
    return 0;
  };

  const isGroupAdmin = async (env: AppEnv, chatId: number, userId?: number): Promise<boolean> => {
    if (!userId) return false;
    if (isAdminUser(env, userId)) return true;
    const now = Date.now();
    const key = `${chatId}:${userId}`;
    const cached = groupAdminCache.get(key);
    if (cached && cached.until > now) return cached.ok;
    try {
      const member = await getChatMember(env.BOT_TOKEN, chatId, userId, fetchImpl);
      const ok = member?.status === "creator" || member?.status === "administrator";
      if (groupAdminCache.size > 500) groupAdminCache.clear();
      groupAdminCache.set(key, { ok, until: now + 60_000 });
      return ok;
    } catch {
      return false;
    }
  };

  const acquireMessageLock = (chatId: number, messageId: number): boolean => {
    if (msgLockMs <= 0) return true;
    const now = Date.now();
    const key = `${chatId}:${messageId}`;
    const until = msgActionLocks.get(key) || 0;
    if (until > now) return false;
    if (msgActionLocks.size > 500) msgActionLocks.clear();
    msgActionLocks.set(key, now + msgLockMs);
    return true;
  };

  const app = new Hono<{ Bindings: AppEnv; Variables: AppVariables }>();

  app.use("*", async (c, next) => {
    const env = getEnv(c);
    const origin = resolveCorsOrigin(c.req.header("Origin"), env.ALLOWED_ORIGINS || "*");
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    c.header("Access-Control-Allow-Headers", "Authorization, Content-Type");
    c.header("Access-Control-Expose-Headers", "Retry-After");
    c.header("Access-Control-Max-Age", "86400");
    if (origin !== "*") {
      c.header("Vary", "Origin");
    }
    if (c.req.method === "OPTIONS") {
      return c.body(null, 204);
    }
    await next();
  });

  app.get("/", (c) => {
    const env = getEnv(c);
    return c.json({
      ok: true,
      service: "tgs-color-studio-bot",
      version: "3.0.0",
      mini_app_url: env.MINI_APP_URL,
      configured: Boolean(env.BOT_TOKEN),
    });
  });

  // Reachability check only: can this host talk to Soroush Plus? Sends no token.
  app.get("/splus-ping", async (c) => {
    const started = Date.now();
    try {
      const res = await baseFetch("https://api.splus.ir/bot0:ping/getMe", { signal: AbortSignal.timeout(9000) });
      return c.json({ reachable: true, status: res.status, ms: Date.now() - started });
    } catch (err) {
      return c.json({ reachable: false, error: err instanceof Error ? err.name : "unknown", ms: Date.now() - started });
    }
  });

  app.get("/health", (c) => {
    const env = getEnv(c);
    return c.json({
      ok: true,
      service: "tgs-color-studio-bot",
      configured: Boolean(env.BOT_TOKEN),
      soroush_configured: Boolean(env.SOROUSH_BOT_TOKEN),
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/soroush/status", (c) => {
    const env = getEnv(c);
    return c.json({
      ok: true,
      platform: "soroush-plus",
      configured: Boolean(env.SOROUSH_BOT_TOKEN),
      api_base: resolveSoroushApiBase(env),
      webhook_path: "/webhook/soroush",
      sticker_pack_api_supported: false,
      note: "Adapter scaffold ready; set SOROUSH_BOT_TOKEN and SOROUSH_API_BASE in Vercel env.",
    });
  });

  app.post("/webhook/soroush", async (c) => {
    const env = getEnv(c);
    if (!env.SOROUSH_BOT_TOKEN) {
      return c.json({ ok: false, error: "SOROUSH_BOT_TOKEN is not configured" }, 503);
    }
    if (env.SOROUSH_WEBHOOK_SECRET) {
      const provided =
        c.req.header("X-Soroush-Token") ||
        c.req.header("X-Webhook-Secret") ||
        c.req.query("secret") ||
        "";
      if (!verifySoroushWebhookToken(provided, env.SOROUSH_WEBHOOK_SECRET)) {
        return c.json({ ok: false, error: "Forbidden: invalid soroush webhook secret" }, 403);
      }
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ ok: false, error: "Invalid JSON payload" }, 400);
    }

    const normalized = normalizeSoroushUpdate(rawBody);
    const chatId = normalized?.message?.chat.id;
    const text =
      normalized?.message?.text ||
      (rawBody && typeof rawBody === "object"
        ? extractSoroushText(rawBody as Record<string, unknown>)
        : "");

    if (!chatId) {
      return c.json({ ok: true, ignored: true, reason: "missing_chat_id" });
    }

    const replyText =
      /^\/start\b/i.test(text)
        ? "🎨 به TGS Color Studio در سروش پلاس خوش آمدی! هستهٔ ربات روی سرور فعاله؛ برای ساخت پک استیکر تلگرامی از مینی‌اپ/ربات تلگرام استفاده کن."
        : /^\/help\b/i.test(text)
          ? "راهنمای سروش پلاس: /start • /help • /status (آداپتور اولیه فعال است؛ بخش استیکرساز اختصاصی تلگرام در سروش پلاس غیرفعال است)."
          : "پیام شما در آداپتور سروش پلاس دریافت شد. نسخهٔ کامل استیکر و پک فعلاً روی تلگرام فعال است.";

    const sent = await sendSoroushMessage(env, { chatId, text: replyText }, fetchImpl).catch(() => ({
      ok: false,
      status: 502,
    }));

    return c.json({
      ok: sent.ok,
      platform: "soroush-plus",
      forwarded_status: sent.status,
    }, sent.ok ? 200 : 502);
  });


  app.get("/setup", async (c) => {
    const env = getEnv(c);
    if (!env.BOT_TOKEN) {
      return c.json({ ok: false, error: "BOT_TOKEN is not configured" }, 500);
    }
    if (!env.WEBHOOK_SECRET) {
      return c.json({ ok: false, error: "WEBHOOK_SECRET must be configured to use /setup" }, 500);
    }
    const provided = (c.req.query("secret") || c.req.header("X-Setup-Secret") || "").trim();
    if (!timingSafeEqualStr(provided, env.WEBHOOK_SECRET)) {
      return c.json({ ok: false, error: "Forbidden: invalid setup secret" }, 403);
    }

    const reqOrigin = new URL(c.req.url).origin;
    const apiOrigin = (env.PUBLIC_API_URL || reqOrigin).replace(/\/+$/, "");
    const webhookUrl = `${apiOrigin}/webhook`;
    const menuUrl = buildMiniAppLink(env.MINI_APP_URL || DEFAULT_MINI_APP_URL, apiOrigin);

    try {
      const botUsername = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl);
      await setTelegramWebhook(env.BOT_TOKEN, { url: webhookUrl, secretToken: env.WEBHOOK_SECRET }, fetchImpl);
      await setTelegramMenuButton(env.BOT_TOKEN, { text: "🎨 TGS Studio", url: menuUrl }, fetchImpl);
      try {
        await setMyCommands(env.BOT_TOKEN, DEFAULT_BOT_COMMANDS, undefined, fetchImpl);
        await setMyCommands(env.BOT_TOKEN, DEFAULT_BOT_COMMANDS, { type: "all_private_chats" }, fetchImpl).catch(() => {});
        await setMyCommands(env.BOT_TOKEN, GROUP_BOT_COMMANDS, { type: "all_group_chats" }, fetchImpl).catch(() => {});
        const adminIds = Array.from(parseAdminIds(env.ADMIN_IDS));
        for (const adminChatId of adminIds) {
          await setMyCommands(
            env.BOT_TOKEN,
            ADMIN_BOT_COMMANDS,
            { type: "chat", chat_id: adminChatId },
            fetchImpl
          ).catch(() => {});
        }
      } catch {
        // Non-fatal if setMyCommands is mocked or rate-limited
      }
      const info = await getTelegramWebhookInfo(env.BOT_TOKEN, fetchImpl);
      return c.json({
        ok: true,
        bot_username: botUsername,
        webhook_url: webhookUrl,
        menu_button_url: menuUrl,
        webhook_info: {
          url: info.url || webhookUrl,
          pending_update_count: info.pending_update_count ?? 0,
          last_error_message: info.last_error_message || null,
        },
      });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : "Setup failed" },
        502
      );
    }
  });

  app.post("/webhook", async (c) => {
    const env = getEnv(c);
    if (!env.BOT_TOKEN) {
      return c.json({ ok: false, error: "BOT_TOKEN is not configured" }, 500);
    }

    if (!env.WEBHOOK_SECRET) {
      return c.json({ ok: false, error: "WEBHOOK_SECRET is required to accept Telegram webhook updates" }, 503);
    }

    {
      const providedSecret = c.req.header("X-Telegram-Bot-Api-Secret-Token") || "";
      if (!timingSafeEqualStr(providedSecret, env.WEBHOOK_SECRET)) {
        return c.json({ ok: false, error: "Forbidden: invalid webhook secret" }, 403);
      }
    }

    let update: TelegramUpdate;
    try {
      update = (await c.req.json()) as TelegramUpdate;
    } catch {
      return c.json({ ok: false, error: "Invalid JSON update" }, 400);
    }

    const actorId = update.callback_query?.from?.id ?? update.message?.from?.id;
    // Shadows the app-wide fetch so every panel sent while handling this update is cleaned and owned.
    const fetchImpl = options.legacyTools ? baseFetch : panelFetch(baseFetch, actorId, isAdminUser(env, actorId));

    const reqOrigin = new URL(c.req.url).origin;
    const apiOrigin = (env.PUBLIC_API_URL || reqOrigin).replace(/\/+$/, "");
    const miniAppBase = env.MINI_APP_URL || DEFAULT_MINI_APP_URL;

    const botVersion = "3.0.0";

    const safeAnswerCallback = async (
      callbackQueryId: string,
      opts?: { text?: string; showAlert?: boolean }
    ): Promise<boolean> => {
      try {
        await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId, ...opts }, fetchImpl);
        return true;
      } catch {
        // Non-fatal if Telegram already expired or answered the callback query
        return false;
      }
    };

    const sendOrEdit = async (
      chatIdTarget: number,
      messageIdTarget: number | undefined,
      screen: { text: string; replyMarkup: TelegramInlineKeyboardMarkup | Record<string, unknown> },
      threadIdTarget?: number
    ): Promise<void> => {
      if (messageIdTarget) {
        await editMessageText(
          env.BOT_TOKEN,
          {
            chatId: chatIdTarget,
            messageId: messageIdTarget,
            text: screen.text,
            replyMarkup: screen.replyMarkup,
          },
          fetchImpl
        );
      } else {
        await sendMessage(
          env.BOT_TOKEN,
          chatIdTarget,
          screen.text,
          screen.replyMarkup,
          fetchImpl,
          threadIdTarget ? { messageThreadId: threadIdTarget } : undefined
        );
      }
    };

    /** Shared instant recolor helper for both private chats & group/supergroup topics (Source-of-Truth aware). */
    const executeInstantRecolor = async (params: {
      chatId: number;
      threadId?: number;
      replyToMessageId?: number;
      targetFileId: string;
      targetFileName: string;
      emoji?: string;
      mode: "random" | "hex" | "template" | "preset" | "tpl_index" | "recipe" | "rainbow";
      query?: string;
      isGroup: boolean;
      botUsername?: string;
      setName?: string;
      origin?: StickerOriginRecord;
      originKey?: string;
      fx?: FxStyle;
    }): Promise<{ ok: true; label: string; bytes: number; originKey: string } | { ok: false; reason: string }> => {
      await sendChatAction(env.BOT_TOKEN, params.chatId, "choose_sticker", fetchImpl, params.threadId);
      const effectiveOrigin: StickerOriginRecord = params.origin || {
        fileId: params.targetFileId,
        fileName: params.targetFileName,
        setName: params.setName,
        emoji: params.emoji || "✨",
        createdAt: Date.now(),
      };
      const effectiveFileId = effectiveOrigin.fileId;
      const effectiveFileName = effectiveOrigin.fileName;
      const effectiveSetName = effectiveOrigin.profileSetName || effectiveOrigin.setName || params.setName;
      const effectiveOriginKey = params.originKey || makeOriginKey(effectiveOrigin);

      const meta = await getFileMeta(env.BOT_TOKEN, effectiveFileId, fetchImpl);
      if (!meta.file_path) throw new Error("فایل استیکر از تلگرام دریافت نشد");
      const upstream = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
      if (!upstream.ok) throw new Error(`خطای دانلود فایل (${upstream.status})`);
      const rawBytes = new Uint8Array(await upstream.arrayBuffer());
      const lottie = await decompressTgsToLottie(rawBytes);
      const stickerHexes = extractLottieColorStats(lottie).slice(0, 12).map((s) => s.hex);
      const learnedProfile = await packStore
        .findProfile(env, { setName: effectiveSetName, stickerHexes }, fetchImpl)
        .catch(() => null);
      if (learnedProfile && !effectiveOrigin.profileSetName) {
        effectiveOrigin.profileSetName = learnedProfile.setName;
      }

      let outLottie: Record<string, unknown>;
      let precompressedBytes: Uint8Array | null = null;
      let labelUsed = "تصادفی";

      if (params.mode === "rainbow") {
        outLottie = makeRainbowLottie(lottie, learnedProfile?.parts, params.fx).lottie;
        // Telegram rejects animated stickers above 64 KB, so fall back to fewer keyframes.
        precompressedBytes = await compressLottieToTgs(outLottie);
        if (precompressedBytes.byteLength > 64 * 1024) {
          outLottie = makeRainbowLottie(lottie, learnedProfile?.parts, { ...params.fx, lite: true }).lottie;
          precompressedBytes = await compressLottieToTgs(outLottie);
          if (precompressedBytes.byteLength > 64 * 1024) {
            return { ok: false, reason: "too_large" };
          }
        }
        labelUsed = params.fx?.palette?.name || (params.fx?.disco ? "دیسکو" : params.fx?.pulse ? "نبض نور" : "رنگین‌کمان");
      } else if (params.mode === "random") {
        const res = recolorLottieRandom(lottie, undefined, learnedProfile);
        outLottie = res.lottie;
        labelUsed = `تصادفی (${res.hueShift}°)`;
      } else if (params.mode === "hex" && params.query) {
        const res = recolorLottieWithHex(lottie, params.query, learnedProfile);
        outLottie = res.lottie;
        labelUsed = res.hex;
      } else if (params.mode === "recipe" && params.query) {
        const rec =
          PACK_SPECIALIZED_RECIPES.find((r) => r.slug === params.query) ||
          findCanonicalRecipeMatch(params.query);
        if (!rec) return { ok: false, reason: "not_found" };
        const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
          catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
        }));
        const activePackLow = (learnedProfile?.setName || effectiveSetName || "").trim().toLowerCase();
        const exactPackTpl = activePackLow
          ? catalog.templates.find(
              (t) =>
                (resolveTemplatePack(t) || "").toLowerCase() === activePackLow &&
                (t.id.endsWith(`_${rec.slug}`) || stripThemeCharacterPrefix(t.name, t.shortLabel) === rec.shortLabel)
            )
          : undefined;
        const chosenTpl =
          exactPackTpl ||
          (learnedProfile
            ? buildSingleSpecializedTemplateForPack(learnedProfile, rec, "ai")
            : {
                id: `canonical_${rec.slug}`,
                name: rec.shortLabel,
                shortLabel: rec.shortLabel,
                group: "🎨 ۱۲ تم اختصاصی AI",
                description: rec.shortLabel,
                mode: "palette" as const,
                defaultTolerance: 4,
                previewType: "pack_custom" as const,
                previewColors: {
                  body: rec.body,
                  stroke: rec.stroke,
                  highlight: rec.highlight,
                  beak: rec.accent,
                  beakStroke: rec.accentStroke,
                  beakHighlight: rec.accentHighlight,
                  mouth: "#2B1014",
                },
                mappings: [],
                palette: [],
                isGlobal: true as const,
                createdAt: 0,
              });
        const res = recolorLottieWithTemplate(lottie, chosenTpl, learnedProfile);
        outLottie = res.lottie;
        labelUsed = rec.shortLabel;
      } else if (params.mode === "preset" && params.query) {
        const preset = QUICK_RECOLOR_PRESETS.find((p) => p.key === params.query);
        if (!preset) return { ok: false, reason: "قالب رنگ فوری نامعتبر است" };
        const rec = PACK_SPECIALIZED_RECIPES.find((r) => r.slug === preset.recipeSlug);
        const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
          catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
        }));
        const activePackLow = (learnedProfile?.setName || effectiveSetName || "").trim().toLowerCase();
        const packScoped = activePackLow
          ? catalog.templates.filter((t) => (resolveTemplatePack(t) || "").toLowerCase() === activePackLow)
          : [];
        const liveMatch =
          (rec && packScoped.find((t) => t.id.endsWith(`_${rec.slug}`) || stripThemeCharacterPrefix(t.name, t.shortLabel) === rec.shortLabel)) ||
          packScoped.find((t) => preset.matchKeywords.some((kw) => t.name.includes(kw) || (t.shortLabel || "").includes(kw))) ||
          (learnedProfile && rec ? buildSingleSpecializedTemplateForPack(learnedProfile, rec, "ai") : undefined) ||
          preset.fallback;
        const res = recolorLottieWithTemplate(lottie, liveMatch, learnedProfile);
        outLottie = res.lottie;
        labelUsed = stripThemeCharacterPrefix(liveMatch.name, liveMatch.shortLabel);
      } else if (params.mode === "tpl_index") {
        const ref = String(params.query ?? "");
        const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
          catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
        }));
        // Buttons carry the template id; older messages still carry a list position.
        const chosen =
          catalog.templates.find((t) => t.id === ref) ||
          (/^\d+$/.test(ref) ? catalog.templates[Number(ref)] : null);
        if (!chosen) return { ok: false, reason: "قالب تخصصی پیدا نشد" };
        const res = recolorLottieWithTemplate(lottie, chosen, learnedProfile);
        outLottie = res.lottie;
        labelUsed = params.isGroup ? stripThemeCharacterPrefix(chosen.name, chosen.shortLabel) : chosen.name;
      } else {
        const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
          catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
        }));
        const activePackLow = (learnedProfile?.setName || effectiveSetName || "").trim().toLowerCase();
        const packScoped = activePackLow
          ? catalog.templates.filter((t) => (resolveTemplatePack(t) || "").toLowerCase() === activePackLow)
          : [];

        // 1) Try exact pack-exclusive template first
        let matched: GlobalTemplate | null = findBestTemplateMatch(packScoped, params.query || "");
        // 2) Next try canonical 12-theme recipe bound cleanly to this pack's anatomy (zero cross-pack leak)
        if (!matched) {
          const rec = findCanonicalRecipeMatch(params.query || "");
          if (rec) {
            matched = learnedProfile
              ? buildSingleSpecializedTemplateForPack(learnedProfile, rec, "ai")
              : {
                  id: `canonical_${rec.slug}`,
                  name: rec.shortLabel,
                  shortLabel: rec.shortLabel,
                  group: "🎨 ۱۲ تم اختصاصی AI",
                  description: rec.shortLabel,
                  mode: "palette",
                  defaultTolerance: 4,
                  previewType: "pack_custom",
                  previewColors: {
                    body: rec.body,
                    stroke: rec.stroke,
                    highlight: rec.highlight,
                    beak: rec.accent,
                    beakStroke: rec.accentStroke,
                    beakHighlight: rec.accentHighlight,
                    mouth: "#2B1014",
                  },
                  mappings: [],
                  palette: [],
                  isGlobal: true,
                  createdAt: 0,
                };
          }
        }
        // 3) Fallback to catalog palette match (mode coerced to palette if from another pack)
        if (!matched) {
          matched = findBestTemplateMatch(catalog.templates, params.query || "");
        }
        if (!matched) {
          return { ok: false, reason: "not_found" };
        }
        const res = recolorLottieWithTemplate(lottie, matched, learnedProfile);
        outLottie = res.lottie;
        labelUsed = params.isGroup ? stripThemeCharacterPrefix(matched.name, matched.shortLabel) : matched.name;
      }

      const outBytes = precompressedBytes ?? (await compressLottieToTgs(outLottie));
      const studioUrl = params.isGroup
        ? buildGroupStudioUrl(
            params.botUsername || env.BOT_USERNAME || "",
            env,
            effectiveSetName ? `pack_${effectiveSetName}` : "studio"
          )
        : buildMiniAppLink(miniAppBase, apiOrigin, {
            fileId: effectiveFileId,
            fileName: effectiveFileName,
          });

      const sentStickerMsg = await sendSticker(
        env.BOT_TOKEN,
        {
          chatId: params.chatId,
          bytes: outBytes,
          emoji: params.emoji || effectiveOrigin.emoji || "✨",
          replyToMessageId: params.replyToMessageId,
          messageThreadId: params.threadId,
          replyMarkup: buildRecoloredStickerKeyboard(studioUrl, params.isGroup, effectiveOriginKey),
        },
        fetchImpl
      );
      bindSentStickerToOrigin(params.chatId, sentStickerMsg, effectiveOrigin);
      return { ok: true, label: labelUsed, bytes: outBytes.byteLength, originKey: effectiveOriginKey };
    };


    /** Samples up to 6 diverse animated stickers + up to 3 visual thumbnails, and runs Gemini Vision auto-anatomy when configured. */
    const analyzePackForAdmin = async (params: {
      setName?: string;
      singleFileId?: string;
      singleFileName?: string;
      singleThumbFileId?: string;
      learnedBy: string;
      correctionText?: string;
      baseProfile?: PackProfile;
    }): Promise<{
      profile: PackProfile;
      sampleLottie: Record<string, unknown>;
      thumbImages: VisionImageInput[];
      visionNote?: string;
    }> => {
      const lotties: Array<Record<string, unknown>> = [];
      const thumbImages: VisionImageInput[] = [];
      let packTitle = params.setName || params.singleFileName || "Sticker Pack";
      let setNameFinal = params.setName || "custom_pack";
      let icon = "✨";
      let sampleFileId = params.singleFileId;

      const tryFetchThumb = async (thumbId?: string): Promise<void> => {
        if (!thumbId || thumbImages.length >= 3) return;
        try {
          const tm = await getFileMeta(env.BOT_TOKEN, thumbId, fetchImpl);
          if (!tm.file_path) return;
          const tr = await fetchTelegramFileStream(env.BOT_TOKEN, tm.file_path, fetchImpl);
          if (!tr.ok) return;
          const tBytes = new Uint8Array(await tr.arrayBuffer());
          if (tBytes.byteLength < 32 || tBytes.byteLength > 1024 * 1024) return;
          thumbImages.push({
            mimeType: guessImageMimeType(tm.file_path, tr.headers.get("content-type")),
            base64: bytesToBase64(tBytes),
          });
        } catch {
          // Non-fatal: continue without this thumbnail
        }
      };

      if (params.setName) {
        const pack = await getStickerSet(env.BOT_TOKEN, params.setName, fetchImpl);
        packTitle = pack.title || pack.name;
        setNameFinal = pack.name;
        const animated = (pack.stickers || []).filter((s) => s.is_animated && s.file_id);
        if (animated.length === 0) {
          throw new Error(`پک «${packTitle}» هیچ استیکر متحرک (.tgs) ندارد`);
        }
        icon = animated[0].emoji || "✨";
        sampleFileId = animated[0].file_id;

        const maxSamples = Math.min(2, animated.length);
        const indices = new Set<number>();
        for (let i = 0; i < maxSamples; i++) {
          const idx = maxSamples === 1 ? 0 : Math.round((i * (animated.length - 1)) / (maxSamples - 1));
          indices.add(idx);
        }
        const fetchedSamples = await Promise.all(
          Array.from(indices).map(async (idx) => {
            const st = animated[idx];
            try {
              const meta = await getFileMeta(env.BOT_TOKEN, st.file_id, fetchImpl);
              if (!meta.file_path) return null;
              const res = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
              if (!res.ok) return null;
              const bytes = new Uint8Array(await res.arrayBuffer());
              const lot = await decompressTgsToLottie(bytes);
              let thumb: VisionImageInput | null = null;
              const thumbId = st.thumbnail?.file_id || st.thumb?.file_id;
              if (thumbId) {
                try {
                  const tm = await getFileMeta(env.BOT_TOKEN, thumbId, fetchImpl);
                  if (tm.file_path) {
                    const tr = await fetchTelegramFileStream(env.BOT_TOKEN, tm.file_path, fetchImpl);
                    if (tr.ok) {
                      const tBytes = new Uint8Array(await tr.arrayBuffer());
                      if (tBytes.byteLength >= 32 && tBytes.byteLength <= 1024 * 1024) {
                        thumb = {
                          mimeType: guessImageMimeType(tm.file_path, tr.headers.get("content-type")),
                          base64: bytesToBase64(tBytes),
                        };
                      }
                    }
                  }
                } catch {
                  // Non-fatal thumbnail error
                }
              }
              return { lot, thumb };
            } catch {
              return null;
            }
          })
        );
        for (const item of fetchedSamples) {
          if (!item) continue;
          lotties.push(item.lot);
          if (item.thumb && thumbImages.length < 3) {
            thumbImages.push(item.thumb);
          }
        }
      } else if (params.singleFileId) {
        const meta = await getFileMeta(env.BOT_TOKEN, params.singleFileId, fetchImpl);
        if (!meta.file_path) throw new Error("فایل استیکر از تلگرام دریافت نشد");
        const res = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
        if (!res.ok) throw new Error(`خطای دانلود فایل (${res.status})`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        lotties.push(await decompressTgsToLottie(bytes));
        if (params.singleThumbFileId) await tryFetchThumb(params.singleThumbFileId);
      }

      if (lotties.length === 0) {
        throw new Error("هیچ فایل .tgs قابل تحلیلی از این پک دریافت نشد");
      }

      let analyzed = analyzePackAnatomy(lotties, {
        setName: setNameFinal,
        title: packTitle,
        icon,
        sampleFileId,
        learnedBy: params.learnedBy,
      });

      let visionNote: string | undefined;
      if (hasConfiguredVisionProvider(env) && thumbImages.length > 0) {
        const vRes = await analyzePackWithVision({
          env,
          profile: params.baseProfile || analyzed,
          images: thumbImages,
          correctionText: params.correctionText,
          isIsolatedColorMap: false,
          fetchImpl,
        });
        if (vRes.ok) {
          analyzed = vRes.profile;
        } else {
          visionNote = vRes.error || "آناتومی با موتور هوشمند داخلی تحلیل شد.";
        }
      } else if (!hasConfiguredVisionProvider(env)) {
        visionNote = "تحلیل با موتور آناتومی هوشمند داخلی انجام شد.";
      }

      // Preserve hand-tuned roles if re-opening an existing pack that wasn't just freshly vision-classified
      const existing = await packStore.findProfile(env, { setName: setNameFinal }, fetchImpl).catch(() => null);
      if (params.correctionText && !thumbImages.length) visionNote = "این استیکر تصویر نمونه ندارد.";
      if (existing && !analyzed.visionAnalyzed && !params.correctionText) {
        const oldRoleByHex = new Map(existing.parts.map((p) => [p.hex.toUpperCase(), p.role]));
        analyzed.parts = analyzed.parts.map((p) => ({
          ...p,
          role: oldRoleByHex.get(p.hex.toUpperCase()) || p.role,
        }));
        analyzed.preserveProps = existing.preserveProps;
      }

      return { profile: analyzed, sampleLottie: lotties[0], thumbImages, visionNote };
    };

    const analysisContext = (): AnalysisContext => ({
      ...extrasContext(env, new URL(c.req.url).origin),
      fetchImpl,
      isAdmin: (userId) => isAdminUser(env, userId),
      findProfile: async (setName) => (await packStore.findProfile(env, { setName }, fetchImpl).catch(() => null)) || null,
      saveProfile: async (profile) => {
        await packStore.upsertProfile(env, profile, fetchImpl);
        unmarkPackForgotten(profile.setName);
      },
      analyze: (params) => analyzePackForAdmin(params),
    });

    const resolveProfileForOrigin = async (
      origin: StickerOriginRecord
    ): Promise<PackProfile | null> => {
      const candidateSet = origin.profileSetName || origin.setName;
      if (candidateSet) {
        const bySet = await packStore.findProfile(env, { setName: candidateSet }, fetchImpl).catch(() => null);
        if (bySet) {
          origin.profileSetName = bySet.setName;
          return bySet;
        }
      }
      try {
        const meta = await getFileMeta(env.BOT_TOKEN, origin.fileId, fetchImpl);
        if (!meta.file_path) return null;
        const upstream = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
        if (!upstream.ok) return null;
        const lottie = await decompressTgsToLottie(new Uint8Array(await upstream.arrayBuffer()));
        const hexes = extractLottieColorStats(lottie).slice(0, 12).map((s) => s.hex);
        const byFp = await packStore.findProfile(env, { setName: candidateSet, stickerHexes: hexes }, fetchImpl).catch(() => null);
        if (byFp) {
          origin.profileSetName = byFp.setName;
          return byFp;
        }
      } catch {
        // Non-fatal
      }
      return null;
    };

    const handleSemanticStickerEdit = async (params: {
      chatId: number;
      threadId?: number;
      msg: TelegramMessage;
      instruction: string;
    }) => {
      const target = params.msg.reply_to_message;
      if (!target?.sticker?.is_animated || !target.sticker.file_id) {
        await sendMessage(env.BOT_TOKEN, params.chatId, "برای ویرایش هوشمند، روی یک استیکر متحرک TGS ریپلای کن و دستور تغییر را بنویس.", undefined, fetchImpl, {
          replyToMessageId: params.msg.message_id, messageThreadId: params.threadId,
        });
        return { ok: false, handled: "semantic_missing_tgs" };
      }
      const colorMatch = params.instruction.match(/#(?:[0-9a-f]{3}|[0-9a-f]{6})\b/i);
      const colorNames: Array<[RegExp, string]> = [
        [/آبی|سرمه.?ای|نیلی/i, "#2878FF"], [/قرمز|زرشکی/i, "#E53945"],
        [/سبز|یشمی/i, "#22A06B"], [/زرد|طلایی/i, "#F4C542"],
        [/بنفش|یاسی/i, "#9565D8"], [/صورتی/i, "#F18AB5"],
        [/نارنجی/i, "#F28C28"], [/سفید/i, "#FFFFFF"], [/مشکی|سیاه/i, "#202020"],
        [/قهوه.?ای/i, "#8B5A2B"], [/خاکستری|طوسی/i, "#888888"],
        [/فیروزه.?ای|turquoise/i, "#35BFC1"], [/سبزآبی|teal/i, "#24AFA5"],
        [/blue/i, "#2878FF"], [/red/i, "#E53945"], [/green/i, "#22A06B"], [/yellow|gold/i, "#F4C542"],
        [/purple|violet/i, "#9565D8"], [/pink/i, "#F18AB5"], [/orange/i, "#F28C28"], [/white/i, "#FFFFFF"], [/black/i, "#202020"],
      ];
      const colorHex = colorMatch ? normalizeHex(colorMatch[0]) : colorNames.find(([pattern]) => pattern.test(params.instruction))?.[1];
      if (!colorHex) {
        await sendMessage(env.BOT_TOKEN, params.chatId, "رنگ مقصد را مشخص کن؛ مثلاً «فقط موهاشو آبی کن» یا «لباسش رو #2878FF کن».", undefined, fetchImpl, {
          replyToMessageId: params.msg.message_id, messageThreadId: params.threadId,
        });
        return { ok: false, handled: "semantic_color_missing" };
      }
      const thumbId = target.sticker.thumbnail?.file_id || target.sticker.thumb?.file_id;
      if (!thumbId) {
        await sendMessage(env.BOT_TOKEN, params.chatId, "برای تشخیص دقیق اجزای این استیکر، تصویر پیش‌نمایش در دسترس نیست؛ این استیکر را فعلاً نمی‌توانم با اطمینان ویرایش کنم.", undefined, fetchImpl, {
          replyToMessageId: params.msg.message_id, messageThreadId: params.threadId,
        });
        return { ok: false, handled: "semantic_thumbnail_missing" };
      }
      await sendChatAction(env.BOT_TOKEN, params.chatId, "typing", fetchImpl, params.threadId);
      const [stickerMeta, thumbMeta] = await Promise.all([
        getFileMeta(env.BOT_TOKEN, target.sticker.file_id, fetchImpl),
        getFileMeta(env.BOT_TOKEN, thumbId, fetchImpl),
      ]);
      if (!stickerMeta.file_path || !thumbMeta.file_path) throw new Error("فایل استیکر یا پیش‌نمایش دریافت نشد.");
      const [stickerResponse, thumbResponse] = await Promise.all([
        fetchTelegramFileStream(env.BOT_TOKEN, stickerMeta.file_path, fetchImpl),
        fetchTelegramFileStream(env.BOT_TOKEN, thumbMeta.file_path, fetchImpl),
      ]);
      if (!stickerResponse.ok || !thumbResponse.ok) throw new Error("دانلود استیکر یا پیش‌نمایش ناموفق بود.");
      const [stickerBytes, thumbBytes] = await Promise.all([
        stickerResponse.arrayBuffer(), thumbResponse.arrayBuffer(),
      ]);
      if (stickerBytes.byteLength > 512 * 1024) throw new Error("حجم فایل TGS از محدودیت پردازش بیشتر است.");
      const lottie = await decompressTgsToLottie(new Uint8Array(stickerBytes));
      const occurrences = collectLottieColorOccurrences(lottie);
      if (!occurrences.length) throw new Error("رنگ‌های قابل‌ویرایش در فایل Lottie پیدا نشدند.");
      const vision = await selectSemanticLottiePaths({
        env,
        instruction: params.instruction,
        image: {
          mimeType: guessImageMimeType(thumbMeta.file_path, thumbResponse.headers.get("content-type")),
          base64: bytesToBase64(new Uint8Array(thumbBytes)),
        },
        occurrences,
        fetchImpl,
      });
      if (!vision.ok) {
        await sendMessage(env.BOT_TOKEN, params.chatId, `⚠️ این بار نتوانستم بخش موردنظر را با اطمینان از بقیه اجزا جدا کنم؛ برای جلوگیری از تغییر اشتباه چیزی دست نزدم.\n${escapeHtml(vision.reason)}`, undefined, fetchImpl, {
          replyToMessageId: params.msg.message_id, messageThreadId: params.threadId,
        });
        return { ok: false, handled: "semantic_target_ambiguous", reason: vision.reason };
      }
      const selected = occurrences.filter((item) => vision.selection.targetPaths.includes(item.path));
      const mappings = Array.from(new Set(selected.map((item) => item.hex))).map((hex) => ({
        from: hex, to: colorHex, targetPaths: selected.filter((item) => item.hex === hex).map((item) => item.path),
      }));
      const edited = recolorLottieSemanticColors(lottie, mappings);
      if (!edited.changedColorValues) throw new Error("هیچ رنگی در بخش تشخیص‌داده‌شده تغییر نکرد.");
      const output = await compressLottieToTgs(edited.lottie);
      if (output.byteLength > 64 * 1024) {
        throw new Error("حجم نسخه ویرایش‌شده از محدودیت استیکر متحرک تلگرام بیشتر شد؛ فایل اصلی دست‌نخورده باقی ماند.");
      }
      await sendSticker(env.BOT_TOKEN, {
        chatId: params.chatId,
        bytes: output,
        emoji: target.sticker.emoji || "✨",
        replyToMessageId: target.message_id,
        messageThreadId: params.threadId,
      }, fetchImpl);
      return {
        ok: true,
        handled: "semantic_tgs_edit",
        changed: edited.changedColorValues,
        confidence: vision.selection.confidence,
        model: vision.model,
      };
    };

    const handleAiCommand = async (params: {
      chatId: number;
      threadId?: number;
      msg: TelegramMessage;
      arg: string;
      senderId: number;
      isGroup: boolean;
      botUsername: string;
      effectiveCdMs: number;
      aiAdminsOnly: boolean;
      senderIsAnonymousAdmin?: boolean;
    }) => {
      const targetMsg = extractTgsFileFromMessage(params.msg.reply_to_message)
        ? params.msg.reply_to_message!
        : extractTgsFileFromMessage(params.msg)
          ? params.msg
          : null;
      const resolved = resolveStickerOrigin(params.chatId, targetMsg);
      if (!resolved || !targetMsg) {
        await sendMessage(
          env.BOT_TOKEN,
          params.chatId,
          [
            "🧠 <b>رنگ‌آمیزی هوشمند با ۱۲ تم اختصاصی AI</b>",
            "",
            "روی یک <b>استیکر متحرک (.tgs)</b> ریپلای کن و بنویس:",
            "• <code>/ai</code> — نمایش ۱۲ تم اختصاصی پک یا تحلیل پک جدید با AI",
            "• <code>/ai سایبرپانک</code> — اعمال مستقیم تم روی نسخه خام اصلی",
          ].join("\n"),
          params.isGroup ? { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] } : undefined,
          fetchImpl,
          { replyToMessageId: params.msg.message_id, messageThreadId: params.threadId }
        );
        return { ok: true, handled: "ai_no_sticker" };
      }

      const { origin, originKey } = resolved;
      const studioUrl = params.isGroup
        ? buildGroupStudioUrl(params.botUsername, env, origin.setName ? `pack_${origin.setName}` : "studio")
        : buildMiniAppLink(miniAppBase, apiOrigin, origin.setName ? origin.setName : { fileId: origin.fileId, fileName: origin.fileName });

      const _kp = await resolveProfileForOrigin(origin);
      const knownProfile = isPackForgotten(_kp?.setName, originKey) || isPackForgotten(origin.setName) ? null : _kp;
      const requestedRec = params.arg ? findCanonicalRecipeMatch(params.arg) : null;

      if (knownProfile) {
        if (params.arg) {
          if (params.isGroup && checkGroupUserCooldown(params.chatId, params.senderId, params.effectiveCdMs) > 0) {
            return { ok: true, handled: "group_cooldown" };
          }
          const res = await executeInstantRecolor({
            chatId: params.chatId,
            threadId: params.threadId,
            replyToMessageId: targetMsg.message_id,
            targetFileId: origin.fileId,
            targetFileName: origin.fileName,
            emoji: origin.emoji || "✨",
            mode: requestedRec ? "recipe" : "template",
            query: requestedRec ? requestedRec.slug : params.arg,
            isGroup: params.isGroup,
            botUsername: params.botUsername,
            setName: knownProfile.setName,
            origin,
            originKey,
          });
          if (res.ok) {
            return { ok: true, handled: "ai_direct_recolor", label: res.label, bytes: res.bytes, set_name: knownProfile.setName };
          }
          const picker = buildAiKnownPackPickerScreen({
            profile: knownProfile,
            originKey,
            studioUrl,
            isGroup: params.isGroup,
            visionNote: `تم «${params.arg}» پیدا نشد — از ۱۲ تم زیر انتخاب کن:`,
          });
          await sendMessage(env.BOT_TOKEN, params.chatId, picker.text, picker.replyMarkup, fetchImpl, {
            replyToMessageId: targetMsg.message_id,
            messageThreadId: params.threadId,
          });
          return { ok: true, handled: "ai_theme_not_found", query: params.arg };
        }

        const picker = buildAiKnownPackPickerScreen({
          profile: knownProfile,
          originKey,
          studioUrl,
          isGroup: params.isGroup,
        });
        await sendMessage(env.BOT_TOKEN, params.chatId, picker.text, picker.replyMarkup, fetchImpl, {
          replyToMessageId: targetMsg.message_id,
          messageThreadId: params.threadId,
        });
        return { ok: true, handled: "ai_known_picker", set_name: knownProfile.setName };
      }

      // Unknown pack -> offer AI analysis button
      const canAnalyze = !params.isGroup
        ? true
        : !params.aiAdminsOnly ||
          Boolean(params.senderIsAnonymousAdmin) ||
          (await isGroupAdmin(env, params.chatId, params.senderId));
      const screen = buildAiUnknownPackScreen({
        packTitle: origin.setName || origin.fileName.replace(/\.tgs$/i, ""),
        setName: origin.setName,
        originKey,
        requestedSlug: requestedRec?.slug,
        requestedLabel: requestedRec?.shortLabel,
        canAnalyze,
        aiAdminsOnly: params.aiAdminsOnly,
        studioUrl,
        isGroup: params.isGroup,
      });
      await sendMessage(env.BOT_TOKEN, params.chatId, screen.text, screen.replyMarkup, fetchImpl, {
        replyToMessageId: targetMsg.message_id,
        messageThreadId: params.threadId,
      });
      return { ok: true, handled: "ai_unknown_pack", set_name: origin.setName || null, can_analyze: canAnalyze };
    };

    const handlePaletteCommand = async (params: { chatId: number; threadId?: number; msg: TelegramMessage; arg: string; senderId: number; isGroup: boolean; botUsername: string; senderIsAnonymousAdmin?: boolean }) => {
      const targetMsg = extractTgsFileFromMessage(params.msg.reply_to_message) ? params.msg.reply_to_message! : extractTgsFileFromMessage(params.msg) ? params.msg : null;
      const prompt = params.arg.trim().slice(0, 200);
      if (!targetMsg || !prompt) {
        const help = "✨ روی یک استیکر متحرک ریپلای کن و حس‌وحالش رو بنویس:\n<code>/vibe غروب کنار دریا</code>";
        await sendMessage(env.BOT_TOKEN, params.chatId, help, undefined, fetchImpl, { replyToMessageId: params.msg.message_id, messageThreadId: params.threadId });
        return { ok: true, handled: "palette_usage" };
      }
      if (params.isGroup) {
        const settings = await groupStore.getSettings(env, params.chatId, params.msg.chat.title, fetchImpl);
        if (!settings.enabled) return { ok: true, ignored: "group_disabled" };
        if (settings.aiAdminsOnly !== false && !params.senderIsAnonymousAdmin && !(await isGroupAdmin(env, params.chatId, params.senderId))) {
          await sendMessage(env.BOT_TOKEN, params.chatId, "🛡 ساخت تم با AI در این گروه فقط برای ادمین‌ها فعال است.", undefined, fetchImpl, { replyToMessageId: params.msg.message_id, messageThreadId: params.threadId });
          return { ok: true, handled: "palette_ai_forbidden" };
        }
        const wait = checkGroupUserCooldown(params.chatId, params.senderId, settings.cooldownSec * 1000);
        if (wait > 0) return { ok: true, handled: "group_cooldown", retry_after: wait };
      }
      await sendChatAction(env.BOT_TOKEN, params.chatId, "typing", fetchImpl, params.threadId);
      const palettes = await askVibePalettes(env, prompt, fetchImpl);
      if (!palettes.length) { await sendMessage(env.BOT_TOKEN, params.chatId, "⚠️ فعلاً نتوانستم پالت مناسبی بسازم. کمی بعد دوباره امتحان کن.", undefined, fetchImpl, { replyToMessageId: params.msg.message_id, messageThreadId: params.threadId }); return { ok: false, handled: "palette_generation_failed" }; }
      const packKey = resolveStickerOrigin(params.chatId, targetMsg)?.originKey;
      const rows = palettes.slice(0, 3).map((palette, index) => {
        const hex = (value: string) => value.replace(/^#/, "").toUpperCase();
        const encoded = [hex(palette.body), hex(palette.outline), hex(palette.accent), hex(palette.light)].join(":");
        return [btnSuccess("🎨 اعمال " + (index + 1), { callback_data: ("ws:apply:" + encoded).slice(0, 64) }), btnGlass("💾 ذخیره", { callback_data: ("ws:save:" + encoded).slice(0, 64) }), ...(packKey ? [btnGlass("📦 پک", { callback_data: `pkp:${packKey}:${encoded}`.slice(0, 64) })] : [])];
      });
      const lines = ["✨ <b>وایب</b>", "درخواست: <i>" + escapeHtml(prompt) + "</i>", ""];
      palettes.slice(0, 3).forEach((p, i) => lines.push((i + 1) + ". <b>" + escapeHtml(p.name) + "</b>\n   بدنه " + escapeHtml(p.body) + " · دورخط " + escapeHtml(p.outline) + "\n   اکسنت " + escapeHtml(p.accent) + " · نور " + escapeHtml(p.light)));
      lines.push("", "برای دیدن نتیجه «اعمال» را بزن؛ برای نگه‌داری در فضای شخصی «ذخیره» را انتخاب کن.");
      await userStore.recordActivity(env, params.senderId, "generated", prompt, fetchImpl);
      await sendMessage(env.BOT_TOKEN, params.chatId, lines.join("\n") + sourceLink(extractTgsFileFromMessage(targetMsg)!.fileId, targetMsg.sticker?.set_name), { inline_keyboard: rows }, fetchImpl, { replyToMessageId: targetMsg.message_id, messageThreadId: params.threadId });
      return { ok: true, handled: "ai_theme_generated", count: Math.min(3, palettes.length) };
    };
    // ---- 1. Group Membership Welcome Card (my_chat_member) ----
    if (update.my_chat_member?.chat?.id) {
      const mcm = update.my_chat_member;
      const wasOut = mcm.old_chat_member?.status === "left" || mcm.old_chat_member?.status === "kicked";
      const isNowIn = mcm.new_chat_member?.status === "member" || mcm.new_chat_member?.status === "administrator";
      if (isGroupChat(mcm.chat) && wasOut && isNowIn) {
        try {
          const botUsername = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(
            () => env.BOT_USERNAME || ""
          );
          const groupStudioUrl = buildGroupStudioUrl(botUsername, env, "studio");
          const screen = buildGroupWelcomeScreen(groupStudioUrl);
          await sendMessage(env.BOT_TOKEN, mcm.chat.id, screen.text, screen.replyMarkup, fetchImpl);
          return c.json({ ok: true, handled: "group_welcome", chat_id: mcm.chat.id });
        } catch (err) {
          return c.json({ ok: false, error: err instanceof Error ? err.message : "Welcome error" }, 200);
        }
      }
      return c.json({ ok: true, ignored: "my_chat_member" });
    }

    // ---- 2. Inline Query (Live Template + Pack Search) ----
    if (update.inline_query?.id) {
      const iq = update.inline_query;
      const q = (iq.query || "").trim();
      try {
        const botUsername = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl);
        const results: Array<Record<string, unknown>> = [];
        const parsedPack = q ? extractPackNameFromText(q) : null;
        if (parsedPack) {
          const deepLink = buildGroupStudioUrl(botUsername, env, `pack_${parsedPack}`);
          results.push({
            type: "article",
            id: `pack_${parsedPack}`,
            title: `🎨 رنگ‌آمیزی پک ${parsedPack}`,
            description: "ارسال کارت آماده باز کردن کل این پک در TGS Color Studio",
            input_message_content: {
              message_text: `🎨 <b>پک آماده رنگ‌آمیزی در TGS Color Studio</b>\n\n📦 <code>${escapeHtml(parsedPack)}</code>\nدکمه پایین رو بزن تا کل پک مستقیم توی استودیو باز بشه و رنگش رو عوض کنی:`,
              parse_mode: "HTML",
            },
            reply_markup: {
              inline_keyboard: [[btnPrimary("🎨 باز کردن پک در استودیو", { url: deepLink })]],
            },
          });
        }

        const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
          catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
        }));
        const qLower = q.toLowerCase();
        const matchedTemplates = q
          ? catalog.templates.filter((t) =>
              `${t.name} ${t.shortLabel || ""} ${t.description || ""} ${t.id}`.toLowerCase().includes(qLower)
            )
          : catalog.templates.slice(0, 5);

        for (const tpl of matchedTemplates.slice(0, 8)) {
          const tplPack = resolveTemplatePack(tpl) || "UtyaDuck";
          const pc = tpl.previewColors;
          const colorLine = pc
            ? `بدنه: <code>${escapeHtml(pc.body)}</code> • دورخط: <code>${escapeHtml(pc.stroke)}</code>`
            : `${tpl.mappings.length} نگاشت رنگی دقیق`;
          results.push({
            type: "article",
            id: `tpl_${tpl.id}`.slice(0, 64),
            title: `🎨 ${tpl.name}`,
            description: (tpl.description || tpl.group).slice(0, 120),
            input_message_content: {
              message_text: [
                `🎨 <b>قالب آماده: ${escapeHtml(tpl.name)}</b>`,
                `<i>${escapeHtml(tpl.description || tpl.group)}</i>`,
                colorLine,
                "",
                `دکمه پایین را بزن تا پک <code>${escapeHtml(tplPack)}</code> در استودیو باز شود:`,
              ].join("\n"),
              parse_mode: "HTML",
            },
            reply_markup: {
              inline_keyboard: [
                [btnPrimary("🎨 باز کردن پک در استودیو", { url: buildGroupStudioUrl(botUsername, env, `pack_${tplPack}`) })],
                [btnGlass("✨ باز کردن ربات استودیو", { url: `${TME_BASE}/${botUsername}` })],
              ],
            },
          });
        }

        results.push({
          type: "article",
          id: "studio_duck_demo",
          title: "🦆 رنگ‌آمیزی پک اردک (تست سریع)",
          description: "ارسال کارت شروع سریع با پک متحرک UtyaDuck در TGS Color Studio",
          input_message_content: {
            message_text:
              "✨ <b>TGS Color Studio</b> — تغییر رنگ استیکرهای متحرک (.tgs) در چند ثانیه و ساخت پک جدید مستقیم در تلگرام!",
            parse_mode: "HTML",
          },
          reply_markup: {
            inline_keyboard: [
              [btnSuccess("🦆 شروع سریع با پک اردک", { url: buildGroupStudioUrl(botUsername, env, "pack_UtyaDuck") })],
              [btnGlass("🎨 باز کردن ربات استودیو", { url: `${TME_BASE}/${botUsername}` })],
            ],
          },
        });
        await answerInlineQuery(env.BOT_TOKEN, { inlineQueryId: iq.id, results: results.slice(0, 15) }, fetchImpl);
        return c.json({ ok: true, handled: "inline_query", count: Math.min(results.length, 15) });
      } catch (err) {
        return c.json({ ok: false, error: err instanceof Error ? err.message : "Inline query error" }, 200);
      }
    }

    // ---- 3. Callback Queries (Private + Group-Safe Menus & Instant Recolor) ----
    if (update.callback_query?.id) {
      const cq = update.callback_query;
      const panel = splitOwner(String(cq.data || ""));
      if (panel.owner !== null && panel.owner !== cq.from?.id) {
        await safeAnswerCallback(cq.id, { text: "این پنل مال تو نیست 🙂 خودت /themes بزن.", showAlert: true });
        return c.json({ ok: true, handled: "panel_not_yours" });
      }
      cq.data = panel.data;
      const challengeCb = await handleChallengeCallback(challengeContext(env, new URL(c.req.url).origin, fetchImpl), cq);
      if (challengeCb) return c.json(challengeCb);
      const analysisCb = await handleAnalysisCallback(analysisContext(), cq);
      if (analysisCb) return c.json(analysisCb);
      if (!options.legacyTools) {
        const retired = await gateRetiredButton({ ...extrasContext(env, new URL(c.req.url).origin), fetchImpl }, cq);
        if (retired) return c.json(retired);
      }
      const data = String(cq.data || "");
      const fromId = cq.from?.id;
      const chatIdCb = cq.message?.chat?.id || fromId;
      const msgIdCb = cq.message?.message_id;
      const threadIdCb = cq.message?.message_thread_id;
      const isGroupCb = isGroupChat(cq.message?.chat);
      const cbIsAdmin = isAdminUser(env, fromId);
      const launchUrl = buildMiniAppLink(miniAppBase, apiOrigin);
      const duckUrl = buildMiniAppLink(miniAppBase, apiOrigin, "UtyaDuck");

      try {
        if (data === "nav:noop") {
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          return c.json({ ok: true, handled: "nav_noop" });
        }

        if (data === "nav:close") {
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "بسته شد ✓" }, fetchImpl);
          if (msgIdCb) {
            await deleteMessage(env.BOT_TOKEN, chatIdCb, msgIdCb, fetchImpl);
          }
          return c.json({ ok: true, handled: "nav_close" });
        }

        if (data.startsWith("adm_stats:")) {
          if (isGroupCb || !isBotAdminUser(env, fromId)) {
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "فقط ادمین در پی‌وی", showAlert: true }, fetchImpl);
            return c.json({ ok: true, handled: "admin_stats_denied" });
          }
          const rawSec = data.slice("adm_stats:".length) as AdminReportSection;
          const validSecs: AdminReportSection[] = ["overview", "users", "groups", "queue", "themes", "security", "export"];
          const section: AdminReportSection = validSecs.includes(rawSec) ? rawSec : "overview";
          const [gameData, jobs, profRes, webhookStatus] = await Promise.all([
            updateGame(env, fetchImpl, (d) => d, false).catch(() => ({ serial: 0, players: {} })),
            publishJobStore.listJobs(env, fetchImpl).catch(() => []),
            packStore.readCatalog(env, fetchImpl, false).catch(() => ({ catalog: { profiles: [] } })),
            readWebhookStatus(env, fetchImpl),
          ]);
          const report = buildAdminAnalyticsReport({
            env,
            gameData,
            jobs,
            learnedPacksCount: profRes.catalog.profiles.filter((profile) => profile.visionAnalyzed).length,
            knownPacksCount: profRes.catalog.profiles.length,
            webhookActive: webhookStatus.active,
            webhookStatusKnown: webhookStatus.known,
            cronConfigured: Boolean(env.PUBLISH_CRON_SECRET || env.WEBHOOK_SECRET),
          });
          const html = formatAdminSectionHtml(report, section);
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          await sendOrEdit(chatIdCb, msgIdCb, { text: html, replyMarkup: buildAdminAnalyticsKeyboard() }, threadIdCb);
          return c.json({ ok: true, handled: "admin_stats_section", section });
        }

        if (data === "nav:home") {
          if (isGroupCb) {
            const botUsername = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(
              () => env.BOT_USERNAME || ""
            );
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
            await sendOrEdit(chatIdCb, msgIdCb, buildGroupHelpScreen(buildGroupStudioUrl(botUsername, env, "studio")), threadIdCb);
            return c.json({ ok: true, handled: "nav_group_help" });
          }
          const [{ catalog }, { catalog: profCat }] = await Promise.all([
            readGlobalCatalog(env, fetchImpl).catch(() => ({
              catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
            })),
            packStore.readCatalog(env, fetchImpl, false),
          ]);
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          const screen = buildHomeScreen({
            launchUrl,
            duckUrl,
            templateCount: catalog.templates.length,
            profileCount: profCat.profiles.length,
            isAdmin: cbIsAdmin,
          });
          await sendOrEdit(chatIdCb, msgIdCb, screen);
          return c.json({ ok: true, handled: "nav_home" });
        }

        if (data === "nav:help") {
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          if (isGroupCb) {
            const botUsername = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(
              () => env.BOT_USERNAME || ""
            );
            await sendOrEdit(chatIdCb, msgIdCb, buildGroupHelpScreen(buildGroupStudioUrl(botUsername, env, "studio")), threadIdCb);
          } else {
            await sendOrEdit(chatIdCb, msgIdCb, buildHelpScreen(launchUrl));
          }
          return c.json({ ok: true, handled: "nav_help" });
        }

        if (data === "nav:packs") {
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          const screen = buildQuickPacksScreen(
            (setName) => buildMiniAppLink(miniAppBase, apiOrigin, setName),
            launchUrl
          );
          await sendOrEdit(chatIdCb, msgIdCb, screen);
          return c.json({ ok: true, handled: "nav_packs" });
        }

        if (data.startsWith("nav:ducks:")) {
          const parts = data.split(":");
          const catRaw = (parts[2] || "all") as GalleryCategory;
          const cat: GalleryCategory = ["all", "metal", "neon", "cool", "warm"].includes(catRaw) ? catRaw : "all";
          const page = Math.max(0, Number(parts[3] || 0) || 0);
          const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
            catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
          }));
          const effectiveDuckUrl = isGroupCb
            ? buildGroupStudioUrl(
                await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(() => env.BOT_USERNAME || ""),
                env,
                "pack_UtyaDuck"
              )
            : duckUrl;
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          const screen = buildDuckGalleryScreen({
            allTemplates: catalog.templates,
            cat,
            page,
            duckUrl: effectiveDuckUrl,
            isGroup: isGroupCb,
          });
          await sendOrEdit(chatIdCb, msgIdCb, screen, threadIdCb);
          return c.json({ ok: true, handled: "nav_ducks", cat, page });
        }

        if (data.startsWith("nav:tpl:")) {
          const parts = data.split(":");
          const idx = Number(parts[2] ?? -1);
          const backCat = (parts[3] || "all") as GalleryCategory;
          const backPage = Math.max(0, Number(parts[4] || 0) || 0);
          const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
            catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
          }));
          const tpl = idx >= 0 && idx < catalog.templates.length ? catalog.templates[idx] : null;
          if (!tpl) {
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "قالب پیدا نشد", showAlert: true }, fetchImpl);
            return c.json({ ok: true, handled: "nav_tpl_missing" });
          }
          const tplPackName = resolveTemplatePack(tpl) || "UtyaDuck";
          const effectiveDuckUrl = isGroupCb
            ? buildGroupStudioUrl(
                await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(() => env.BOT_USERNAME || ""),
                env,
                `pack_${tplPackName}`
              )
            : buildMiniAppLink(miniAppBase, apiOrigin, tplPackName);
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          await sendOrEdit(
            chatIdCb,
            msgIdCb,
            buildTemplateDetailScreen({ template: tpl, duckUrl: effectiveDuckUrl, backCat, backPage, isGroup: isGroupCb }),
            threadIdCb
          );
          return c.json({ ok: true, handled: "nav_tpl", template_id: tpl.id });
        }

        // ---- Group Settings Callbacks (Group Admins Only) ----
        if (data.startsWith("gs:")) {
          if (!isGroupCb) {
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "این پنل مخصوص گروه‌هاست" }, fetchImpl);
            return c.json({ ok: true, handled: "gs_private_ignored" });
          }
          const allowed = await isGroupAdmin(env, chatIdCb, fromId);
          if (!allowed) {
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: "⛔️ فقط ادمین‌های گروه می‌توانند تنظیمات را تغییر دهند", showAlert: true },
              fetchImpl
            );
            return c.json({ ok: true, handled: "gs_forbidden" });
          }
          const botUsername = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(
            () => env.BOT_USERNAME || ""
          );
          const groupStudioUrl = buildGroupStudioUrl(botUsername, env, "studio");
          const chatTitle = cq.message?.chat?.title;

          if (data === "gs:open") {
            const settings = await groupStore.getSettings(env, chatIdCb, chatTitle, fetchImpl);
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
            await sendOrEdit(chatIdCb, msgIdCb, buildGroupSettingsScreen(settings, groupStudioUrl), threadIdCb);
            return c.json({ ok: true, handled: "gs_open" });
          }

          if (data === "gs:toggle_on") {
            const { settings } = await groupStore.updateSettings(
              env,
              chatIdCb,
              (cur) => ({ ...cur, title: chatTitle || cur.title, enabled: !cur.enabled, updatedBy: fromId }),
              "chore(groups): update group settings",
              fetchImpl
            );
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: settings.enabled ? "ربات در گروه روشن شد ✅" : "ربات در گروه خاموش شد ⛔️" },
              fetchImpl
            );
            await sendOrEdit(chatIdCb, msgIdCb, buildGroupSettingsScreen(settings, groupStudioUrl), threadIdCb);
            return c.json({ ok: true, handled: "gs_toggle_on", enabled: settings.enabled });
          }

          if (data === "gs:toggle_admins") {
            const { settings } = await groupStore.updateSettings(
              env,
              chatIdCb,
              (cur) => ({ ...cur, title: chatTitle || cur.title, adminsOnly: !cur.adminsOnly, updatedBy: fromId }),
              "chore(groups): update group settings",
              fetchImpl
            );
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: settings.adminsOnly ? "دسترسی محدود به ادمین‌ها شد 🛡" : "دسترسی برای همه اعضا باز شد 👥" },
              fetchImpl
            );
            await sendOrEdit(chatIdCb, msgIdCb, buildGroupSettingsScreen(settings, groupStudioUrl), threadIdCb);
            return c.json({ ok: true, handled: "gs_toggle_admins", adminsOnly: settings.adminsOnly });
          }

          if (data.startsWith("gs:cd:")) {
            const sec = Math.max(0, Math.min(60, Number.isFinite(Number(data.slice(6))) ? Number(data.slice(6)) : 8));
            const { settings } = await groupStore.updateSettings(
              env,
              chatIdCb,
              (cur) => ({ ...cur, title: chatTitle || cur.title, cooldownSec: sec, updatedBy: fromId }),
              "chore(groups): update group settings",
              fetchImpl
            );
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: `فاصله ضداسپم روی ${sec} ثانیه تنظیم شد ✓` },
              fetchImpl
            );
            await sendOrEdit(chatIdCb, msgIdCb, buildGroupSettingsScreen(settings, groupStudioUrl), threadIdCb);
            return c.json({ ok: true, handled: "gs_cooldown", cooldownSec: sec });
          }

          if (data === "gs:toggle_ai_admins") {
            const { settings } = await groupStore.updateSettings(
              env,
              chatIdCb,
              (cur) => ({
                ...cur,
                title: chatTitle || cur.title,
                aiAdminsOnly: !(cur.aiAdminsOnly !== false),
                updatedBy: fromId,
              }),
              "chore(groups): update group settings",
              fetchImpl
            );
            const aiAdm = settings.aiAdminsOnly !== false;
            await answerCallbackQuery(
              env.BOT_TOKEN,
              {
                callbackQueryId: cq.id,
                text: aiAdm ? "تحلیل AI به ادمین‌ها محدود شد 🛡" : "تحلیل AI برای همه اعضا باز شد 👥",
              },
              fetchImpl
            );
            await sendOrEdit(chatIdCb, msgIdCb, buildGroupSettingsScreen(settings, groupStudioUrl), threadIdCb);
            return c.json({ ok: true, handled: "gs_toggle_ai_admins", aiAdminsOnly: aiAdm });
          }

          if (data.startsWith("gs:theme:")) {
            const tk = data.slice(9).trim();
            const themeMap: Record<string, { mode: "template"; query: string; label: string } | null> = {
              cyber: { mode: "template", query: "سایبرپانک", label: "سایبرپانک" },
              obsidian: { mode: "template", query: "آبسیدین طلایی", label: "آبسیدین طلایی" },
              chrome: { mode: "template", query: "کروم یاسی", label: "کروم یاسی" },
              lime: { mode: "template", query: "نئون لایم", label: "نئون لایم" },
              matrix: { mode: "template", query: "ماتریکس", label: "ماتریکس" },
              clear: null,
            };
            const nextTheme = tk in themeMap ? themeMap[tk] : null;
            const { settings } = await groupStore.updateSettings(
              env,
              chatIdCb,
              (cur) => ({ ...cur, title: chatTitle || cur.title, defaultTheme: nextTheme, updatedBy: fromId }),
              "chore(groups): update group settings",
              fetchImpl
            );
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: nextTheme ? `تم پیش‌فرض گروه: ${nextTheme.label} ✓` : "تم پیش‌فرض گروه حذف شد" },
              fetchImpl
            );
            await sendOrEdit(chatIdCb, msgIdCb, buildGroupSettingsScreen(settings, groupStudioUrl), threadIdCb);
            return c.json({ ok: true, handled: "gs_theme", theme: nextTheme?.label || null });
          }
        }

        // ---- AI Smart 12-Theme & On-Demand Analysis Callbacks (ai:*) ----
        if (data.startsWith("ai:")) {
          const parts = data.split(":");
          const action = parts[1] || "";
          const originKeyArg = parts[2] || "";
          const extraArg = parts[3] || "";

          const originFromKey = originKeyArg ? stickerOriginsByKey.get(originKeyArg) : undefined;
          const fallbackResolved = !originFromKey
            ? resolveStickerOrigin(chatIdCb, cq.message?.reply_to_message || cq.message)
            : null;
          const activeOrigin = originFromKey || fallbackResolved?.origin;
          const activeOriginKey = originFromKey ? originKeyArg : fallbackResolved?.originKey || "";

          if (!activeOrigin) {
            await answerCallbackQuery(
              env.BOT_TOKEN,
              {
                callbackQueryId: cq.id,
                text: "نشست استیکر منقضی شد — دوباره روی استیکر ریپلای کن /ai",
                showAlert: true,
              },
              fetchImpl
            );
            return c.json({ ok: true, handled: "ai_missing_origin" });
          }

          const gSettings = isGroupCb
            ? await groupStore.getSettings(env, chatIdCb, cq.message?.chat?.title, fetchImpl)
            : null;
          if (isGroupCb && gSettings) {
            if (!gSettings.enabled) {
              await answerCallbackQuery(
                env.BOT_TOKEN,
                { callbackQueryId: cq.id, text: "⛔️ ربات توسط ادمین در این گروه غیرفعال شده است", showAlert: true },
                fetchImpl
              );
              return c.json({ ok: true, handled: "group_disabled" });
            }
            if (gSettings.adminsOnly) {
              const okAdm = await isGroupAdmin(env, chatIdCb, fromId);
              if (!okAdm) {
                await answerCallbackQuery(
                  env.BOT_TOKEN,
                  { callbackQueryId: cq.id, text: "🛡 استفاده از ربات در این گروه فقط برای ادمین‌ها باز است", showAlert: true },
                  fetchImpl
                );
                return c.json({ ok: true, handled: "group_admins_only" });
              }
            }
          }

          const botUsername = isGroupCb
            ? await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(() => env.BOT_USERNAME || "")
            : env.BOT_USERNAME || "";
          const studioUrl = isGroupCb
            ? buildGroupStudioUrl(botUsername, env, activeOrigin.setName ? `pack_${activeOrigin.setName}` : "studio")
            : buildMiniAppLink(
                miniAppBase,
                apiOrigin,
                activeOrigin.setName ? activeOrigin.setName : { fileId: activeOrigin.fileId, fileName: activeOrigin.fileName }
              );

          if (action === "feedback") {
            const feedbackDraft = aiFeedbackDrafts.get(`${chatIdCb}:${activeOriginKey}`);
            if (!feedbackDraft || feedbackDraft.thumbImages.length === 0) {
              await answerCallbackQuery(
                env.BOT_TOKEN,
                { callbackQueryId: cq.id, text: "تصویر نمونه برای اصلاح در دسترس نیست؛ دوباره روی استیکر /ai را اجرا کن.", showAlert: true },
                fetchImpl
              );
              return c.json({ ok: true, handled: "ai_feedback_unavailable" });
            }
            if (isGroupCb && gSettings?.aiAdminsOnly !== false && !(await isGroupAdmin(env, chatIdCb, fromId))) {
              await answerCallbackQuery(
                env.BOT_TOKEN,
                { callbackQueryId: cq.id, text: "اصلاح تحلیل AI در این گروه فقط برای ادمین‌ها فعال است.", showAlert: true },
                fetchImpl
              );
              return c.json({ ok: true, handled: "ai_feedback_forbidden" });
            }
            if (pendingAiFeedback.size > 100) pendingAiFeedback.clear();
            pendingAiFeedback.set(`${chatIdCb}:${fromId}`, {
              originKey: activeOriginKey,
              updatedAt: feedbackDraft.updatedAt,
              expiresAt: Date.now() + 10 * 60_000,
            });
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "✍️ منتظر توضیح شما هستم" }, fetchImpl);
            await sendMessage(
              env.BOT_TOKEN,
              chatIdCb,
              "✍️ <b>بازخورد اصلاح تحلیل AI</b>\n\nدقیق بنویس AI کدام بخش استیکر را اشتباه تشخیص داده و نقش یا رنگ درستش چیست. مثلاً: «قسمت زرد نوک است، نه بدنه».\n\nاین پیام را Reply کن و توضیحت را بفرست. برای لغو: <code>/cancel</code>.",
              { force_reply: true, input_field_placeholder: "توضیح اصلاح تحلیل را بنویس…" },
              fetchImpl,
              { replyToMessageId: msgIdCb, messageThreadId: threadIdCb }
            );
            return c.json({ ok: true, handled: "ai_feedback_prompted" });
          }

          if (action === "clr") {
            // Pack analyses are shared by every chat, so only bot admins may delete them.
            if (!cbIsAdmin) {
              await safeAnswerCallback(cq.id, {
                text: "⛔️ حذف تحلیل فقط برای ادمین ربات باز است",
                showAlert: true,
              });
              return c.json({ ok: true, handled: "ai_clear_forbidden" });
            }
            const known = await resolveProfileForOrigin(activeOrigin);
            const setName = known?.setName || activeOrigin.setName || "";
            if (known) {
              await packStore.deleteProfile(env, known.id, fetchImpl);
            }
            const removed = clearVisionCacheForPack(setName, activeOriginKey);
            aiFeedbackDrafts.delete(`${chatIdCb}:${activeOriginKey}`);
            for (const [pendingKey, pending] of pendingAiFeedback.entries()) {
              if (pendingKey.startsWith(`${chatIdCb}:`) && pending.originKey === activeOriginKey) {
                pendingAiFeedback.delete(pendingKey);
              }
            }
            markPackForgotten(activeOrigin.setName);
            activeOrigin.profileSetName = undefined;
            await safeAnswerCallback(cq.id, { text: "تحلیل حذف شد ✓" });
            await sendMessage(
              env.BOT_TOKEN,
              chatIdCb,
              `🧩 <b>${escapeHtml(setName || "پک استیکر")}</b>\nتحلیل قبلی حذف شد. برای تحلیل دوباره روی استیکر ریپلای کن و /ai بزن.`,
              undefined,
              fetchImpl,
              { messageThreadId: threadIdCb }
            );
            return c.json({ ok: true, handled: "ai_clear_analysis", removed });
          }

          if (action === "menu") {
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
            const _kp = await resolveProfileForOrigin(activeOrigin);
            const knownProf = isPackForgotten(_kp?.setName, activeOriginKey) || isPackForgotten(activeOrigin.setName) ? null : _kp;
            if (knownProf) {
              const screen = buildAiKnownPackPickerScreen({
                profile: knownProf,
                originKey: activeOriginKey,
                studioUrl,
                isGroup: isGroupCb,
              });
              await sendMessage(env.BOT_TOKEN, chatIdCb, screen.text, screen.replyMarkup, fetchImpl, {
                replyToMessageId: cq.message?.reply_to_message?.message_id || msgIdCb,
                messageThreadId: threadIdCb,
              });
              return c.json({ ok: true, handled: "ai_menu_known", set_name: knownProf.setName });
            }
            const aiAdminsOnly = gSettings ? gSettings.aiAdminsOnly !== false : false;
            const canAnalyze = !isGroupCb || !aiAdminsOnly || (await isGroupAdmin(env, chatIdCb, fromId));
            const screen = buildAiUnknownPackScreen({
              packTitle: activeOrigin.setName || activeOrigin.fileName.replace(/\.tgs$/i, ""),
              setName: activeOrigin.setName,
              originKey: activeOriginKey,
              canAnalyze,
              aiAdminsOnly,
              studioUrl,
              isGroup: isGroupCb,
            });
            await sendMessage(env.BOT_TOKEN, chatIdCb, screen.text, screen.replyMarkup, fetchImpl, {
              replyToMessageId: cq.message?.reply_to_message?.message_id || msgIdCb,
              messageThreadId: threadIdCb,
            });
            return c.json({ ok: true, handled: "ai_menu_unknown" });
          }

          if (action === "learn") {
            const aiAdminsOnly = gSettings ? gSettings.aiAdminsOnly !== false : false;
            if (isGroupCb && aiAdminsOnly) {
              const okAdm = await isGroupAdmin(env, chatIdCb, fromId);
              if (!okAdm) {
                await answerCallbackQuery(
                  env.BOT_TOKEN,
                  {
                    callbackQueryId: cq.id,
                    text: "🛡 تحلیل پک جدید با AI در این گروه فعلاً فقط برای ادمین‌ها باز است (از /gsettings قابل تغییر است)",
                    showAlert: true,
                  },
                  fetchImpl
                );
                return c.json({ ok: true, handled: "ai_learn_forbidden" });
              }
            }

            const learnKey = `${chatIdCb}:${activeOrigin.setName || activeOrigin.fileId}`;
            if (learningInFlight.has(learnKey)) {
              await safeAnswerCallback(cq.id, { text: "⏳ تحلیل این پک همین الان در حال انجام است" });
              return c.json({ ok: true, handled: "ai_learn_busy" });
            }
            learningInFlight.add(learnKey);
            try {
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: "🧠 در حال تحلیل آناتومی و ساخت ۱۲ تم اختصاصی..." },
              fetchImpl
            );
            if (msgIdCb) {
              await editMessageText(
                env.BOT_TOKEN,
                {
                  chatId: chatIdCb,
                  messageId: msgIdCb,
                  text: "⏳ <b>در حال تحلیل آناتومی کرکتر با AI...</b>\n<i>ساخت ۱۲ تم استاندارد هم‌رنگ با بقیه کرکترها</i>",
                },
                fetchImpl
              ).catch(() => {});
            }

            // The profile file is public: do not record which group member asked.
            const learnedBy = "group";
            const { profile: analyzedProf, visionNote, thumbImages } = await analyzePackForAdmin({
              setName: activeOrigin.setName,
              singleFileId: activeOrigin.setName ? undefined : activeOrigin.fileId,
              singleFileName: activeOrigin.fileName,
              singleThumbFileId: activeOrigin.thumbFileId,
              learnedBy,
            });
            let savedProf = analyzedProf;
            let saveNote: string | undefined;
            try {
              savedProf = (await packStore.upsertProfile(env, analyzedProf, fetchImpl)).profile;
            } catch {
              saveNote = "ذخیره دائمی تحلیل انجام نشد؛ ممکن است بعداً دوباره تحلیل لازم باشد.";
            }
            unmarkPackForgotten(activeOrigin.setName, activeOriginKey);
            unmarkPackForgotten(savedProf.setName);
            activeOrigin.profileSetName = savedProf.setName;
            if (aiFeedbackDrafts.size > 80) aiFeedbackDrafts.clear();
            aiFeedbackDrafts.set(`${chatIdCb}:${activeOriginKey}`, {
              profile: savedProf,
              thumbImages,
              origin: { ...activeOrigin },
              updatedAt: Date.now(),
            });

            const specialized = generateSpecializedTemplatesForPack(savedProf, learnedBy);
            if (env.GITHUB_TOKEN) {
              await upsertGlobalTemplatesBatch(
                env,
                specialized,
                `feat(ai): learn "${savedProf.setName}" & generate ${specialized.length} canonical themes`,
                fetchImpl
              ).catch(() => {});
            }

            if (extraArg) {
              await executeInstantRecolor({
                chatId: chatIdCb,
                threadId: threadIdCb,
                replyToMessageId: cq.message?.reply_to_message?.message_id || msgIdCb,
                targetFileId: activeOrigin.fileId,
                targetFileName: activeOrigin.fileName,
                emoji: activeOrigin.emoji || "✨",
                mode: "recipe",
                query: extraArg,
                isGroup: isGroupCb,
                botUsername,
                setName: savedProf.setName,
                origin: activeOrigin,
                originKey: activeOriginKey,
              });
            }

            const knownScreen = buildAiKnownPackPickerScreen({
              profile: savedProf,
              originKey: activeOriginKey,
              studioUrl,
              isGroup: isGroupCb,
              justLearned: true,
              visionNote: [visionNote, saveNote].filter(Boolean).join(" · ") || undefined,
            });
            await sendOrEdit(chatIdCb, msgIdCb, knownScreen, threadIdCb);
            return c.json({
              ok: true,
              handled: "ai_learned_and_generated",
              set_name: savedProf.setName,
              generated_count: specialized.length,
              applied_slug: extraArg || null,
            });
            } catch (err) {
              const reason = err instanceof Error ? err.message : "خطای ناشناخته";
              if (msgIdCb) {
                await editMessageText(
                  env.BOT_TOKEN,
                  {
                    chatId: chatIdCb,
                    messageId: msgIdCb,
                    text: `⚠️ تحلیل پک ناموفق بود: <code>${escapeHtml(reason.slice(0, 200))}</code>`,
                    replyMarkup: {
                      inline_keyboard: [[btnSuccess("🔁 تلاش دوباره", { callback_data: data.slice(0, 64) })]],
                    },
                  },
                  fetchImpl
                ).catch(() => {});
              }
              return c.json({ ok: false, handled: "ai_learn_failed", error: reason });
            } finally {
              learningInFlight.delete(learnKey);
            }
          }

          if (action === "tpl" || action === "rnd") {
            if (isGroupCb && gSettings) {
              const effectiveCdMs = gSettings.updatedAt > 0 ? gSettings.cooldownSec * 1000 : groupCooldownMs;
              const remSec = checkGroupUserCooldown(chatIdCb, fromId, effectiveCdMs);
              if (remSec > 0) {
                await answerCallbackQuery(
                  env.BOT_TOKEN,
                  { callbackQueryId: cq.id, text: `⏳ لطفاً ${remSec} ثانیه دیگر دوباره بزن` },
                  fetchImpl
                );
                return c.json({ ok: true, handled: "group_cooldown", retry_after: remSec });
              }
              if (msgIdCb && !acquireMessageLock(chatIdCb, msgIdCb)) {
                await answerCallbackQuery(
                  env.BOT_TOKEN,
                  { callbackQueryId: cq.id, text: "⏳ در حال پردازش درخواست قبلی..." },
                  fetchImpl
                );
                return c.json({ ok: true, handled: "group_msg_locked" });
              }
            }

            const recMeta = action === "tpl" ? PACK_SPECIALIZED_RECIPES.find((r) => r.slug === extraArg) : null;
            await answerCallbackQuery(
              env.BOT_TOKEN,
              {
                callbackQueryId: cq.id,
                text: recMeta ? `🎨 در حال اعمال تم ${recMeta.shortLabel}...` : "🎲 در حال ساخت رنگ تصادفی هماهنگ...",
              },
              fetchImpl
            );

            const replyId = cq.message?.reply_to_message?.message_id || msgIdCb;
            const result = await executeInstantRecolor({
              chatId: chatIdCb,
              threadId: threadIdCb,
              replyToMessageId: replyId,
              targetFileId: activeOrigin.fileId,
              targetFileName: activeOrigin.fileName,
              emoji: activeOrigin.emoji || "✨",
              mode: action === "rnd" ? "random" : "recipe",
              query: action === "rnd" ? undefined : extraArg,
              isGroup: isGroupCb,
              botUsername,
              setName: activeOrigin.profileSetName || activeOrigin.setName,
              origin: activeOrigin,
              originKey: activeOriginKey,
            });
            if (!result.ok) throw new Error(result.reason);
            return c.json({
              ok: true,
              handled: action === "rnd" ? "ai_random_recolor" : "ai_template_recolor",
              label: result.label,
              bytes: result.bytes,
            });
          }
        }

        if (data.startsWith("ws:")) {
          const parts = data.split(":"); const action = parts[1] || "";
          if (action === "compare") {
            const original = stickerOriginsByKey.get(parts[2] || "") || resolveStickerOrigin(chatIdCb, cq.message?.reply_to_message)?.origin;
            const resultFileId = cq.message?.sticker?.file_id;
            if (!original || !resultFileId) { await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "نسخه اصلی یا خروجی برای مقایسه پیدا نشد.", showAlert: true }, fetchImpl); return c.json({ ok: true, handled: "compare_missing" }); }
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "مقایسه آماده شد ✓" }, fetchImpl);
            await sendMessage(env.BOT_TOKEN, chatIdCb, "🔍 <b>BEFORE — نسخه اصلی</b>", undefined, fetchImpl, { messageThreadId: threadIdCb });
            await sendStickerByFileId(env.BOT_TOKEN, { chatId: chatIdCb, fileId: original.fileId, emoji: original.emoji || "✨", messageThreadId: threadIdCb }, fetchImpl);
            await sendMessage(env.BOT_TOKEN, chatIdCb, "✨ <b>AFTER — نسخه رنگ‌آمیزی‌شده</b>", undefined, fetchImpl, { messageThreadId: threadIdCb });
            await sendStickerByFileId(env.BOT_TOKEN, { chatId: chatIdCb, fileId: resultFileId, emoji: cq.message?.sticker?.emoji || "✨", messageThreadId: threadIdCb }, fetchImpl);
            return c.json({ ok: true, handled: "before_after_compare" });
          }
          if (action === "open" || action === "profile") {
            if (isGroupCb) { await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "این بخش شخصی است؛ در پیوی /studio یا /profile را بفرست.", showAlert: true }, fetchImpl); return c.json({ ok: true, handled: "workspace_private_only" }); }
            const workspace = await userStore.getWorkspace(env, fromId, fetchImpl);
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
            const screen = action === "open" ? buildUserStudioScreen(workspace, Boolean(extractTgsFileFromMessage(cq.message?.reply_to_message)), Boolean(env.GITHUB_TOKEN)) : buildUserProfileScreen(workspace, Boolean(env.GITHUB_TOKEN));
            await sendOrEdit(chatIdCb, msgIdCb, screen, threadIdCb);
            return c.json({ ok: true, handled: action === "open" ? "workspace_opened" : "profile_opened" });
          }
          if (action === "save") {
            const hexes = parts.slice(2, 6);
            if (hexes.length !== 4 || hexes.some((h) => !/^[0-9A-F]{6}$/.test(h))) { await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "پالت نامعتبر است.", showAlert: true }, fetchImpl); return c.json({ ok: true, handled: "workspace_bad_palette" }); }
            const palette: WorkspacePalette = { name: "تم شخصی " + hexes[0], body: "#" + hexes[0], outline: "#" + hexes[1], accent: "#" + hexes[2], light: "#" + hexes[3] };
            const saved = await userStore.savePalette(env, fromId, palette, fetchImpl);
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: saved.persisted ? "تم در My Studio ذخیره شد ✓" : "تم موقتاً ذخیره شد؛ همگام‌سازی سرور فعال نیست." }, fetchImpl);
            return c.json({ ok: true, handled: "workspace_palette_saved", persisted: saved.persisted, palette_id: saved.saved.id });
          }
          if (action === "del") {
            if (isGroupCb) { await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "حذف تم شخصی را در پیوی انجام بده.", showAlert: true }, fetchImpl); return c.json({ ok: true, handled: "workspace_delete_private_only" }); }
            const removed = await userStore.deletePalette(env, fromId, parts[2] || "", fetchImpl);
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: removed.removed ? "تم حذف شد ✓" : "تم پیدا نشد." }, fetchImpl);
            const screen = buildUserStudioScreen(removed.workspace, Boolean(extractTgsFileFromMessage(cq.message?.reply_to_message)), removed.persisted);
            await sendOrEdit(chatIdCb, msgIdCb, screen, threadIdCb);
            return c.json({ ok: true, handled: "workspace_palette_deleted", removed: removed.removed });
          }
          if (action === "apply" || action === "applyid") {
            let palette: WorkspacePalette | null = null;
            if (action === "apply") { const hexes = parts.slice(2, 6); if (hexes.length === 4 && hexes.every((h) => /^[0-9A-F]{6}$/.test(h))) palette = { name: "تم سفارشی AI", body: "#" + hexes[0], outline: "#" + hexes[1], accent: "#" + hexes[2], light: "#" + hexes[3] }; }
            else { const workspace = await userStore.getWorkspace(env, fromId, fetchImpl); const saved = workspace.savedPalettes.find((p) => p.id === parts[2]); if (saved) palette = saved.palette; }
            const source = resolveStickerOrigin(chatIdCb, cq.message?.reply_to_message) || resolveStickerOrigin(chatIdCb, cq.message);
            if (!palette || !source) { await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "برای اعمال تم، دستور را در پاسخ به یک استیکر متحرک اجرا کن.", showAlert: true }, fetchImpl); return c.json({ ok: true, handled: "workspace_apply_missing_source" }); }
            if (isGroupCb) {
              const settings = await groupStore.getSettings(env, chatIdCb, cq.message?.chat?.title, fetchImpl);
              if (!settings.enabled || (settings.adminsOnly && !(await isGroupAdmin(env, chatIdCb, fromId)))) { await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "دسترسی رنگ‌آمیزی در این گروه محدود است.", showAlert: true }, fetchImpl); return c.json({ ok: true, handled: "workspace_apply_forbidden" }); }
              const wait = checkGroupUserCooldown(chatIdCb, fromId, settings.cooldownSec * 1000);
              if (wait > 0) { await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "لطفاً " + wait + " ثانیه صبر کن." }, fetchImpl); return c.json({ ok: true, handled: "group_cooldown" }); }
            }
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "در حال اعمال تم..." }, fetchImpl);
            const botUsername = isGroupCb ? await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(() => env.BOT_USERNAME || "") : env.BOT_USERNAME || "";
            const result = await executeInstantRecolor({ chatId: chatIdCb, threadId: threadIdCb, replyToMessageId: cq.message?.reply_to_message?.message_id || msgIdCb, targetFileId: source.origin.fileId, targetFileName: source.origin.fileName, emoji: source.origin.emoji || "✨", mode: "rainbow", fx: { palette: palette as VibePalette }, isGroup: isGroupCb, botUsername, setName: source.origin.profileSetName || source.origin.setName, origin: source.origin, originKey: source.originKey });
            if (!result.ok) { await sendMessage(env.BOT_TOKEN, chatIdCb, "⚠️ اعمال این پالت روی استیکر ممکن نشد.", undefined, fetchImpl, { messageThreadId: threadIdCb }); return c.json({ ok: false, handled: "workspace_apply_failed" }); }
            await userStore.recordActivity(env, fromId, "applied", palette.name, fetchImpl);
            return c.json({ ok: true, handled: "workspace_palette_applied", label: result.label });
          }
        }
        const gameCb = await handleGameCallback({ ...extrasContext(env, new URL(c.req.url).origin), fetchImpl }, cq);
        if (gameCb) return c.json(gameCb);

        const extraCb = await handleExtrasCallback({ ...extrasContext(env, new URL(c.req.url).origin), fetchImpl }, cq);
        if (extraCb) return c.json(extraCb);

        if (data.startsWith("fx:") || data.startsWith("fxr:")) {
          if (isGroupCb) {
            const gSettings = await groupStore.getSettings(env, chatIdCb, cq.message?.chat?.title, fetchImpl);
            if (!gSettings.enabled) {
              await safeAnswerCallback(cq.id, { text: "⛔️ ربات توسط ادمین در این گروه غیرفعال شده است", showAlert: true });
              return c.json({ ok: true, handled: "group_disabled" });
            }
            if (gSettings.adminsOnly && !(await isGroupAdmin(env, chatIdCb, fromId))) {
              await safeAnswerCallback(cq.id, { text: "🛡 استفاده از ربات در این گروه فقط برای ادمین‌ها باز است", showAlert: true });
              return c.json({ ok: true, handled: "group_admins_only" });
            }
          }
          const [kind, key, presetId] = data.split(":");
          const source = resolveStickerOrigin(chatIdCb, cq.message?.reply_to_message) || resolveStickerOrigin(chatIdCb, cq.message);
          const origin = stickerOriginsByKey.get(key) || source?.origin;
          if (!origin) {
            await safeAnswerCallback(cq.id, { text: "استیکر اصلی پیدا نشد؛ دوباره بفرستش.", showAlert: true });
            return c.json({ ok: true, handled: "fx_no_source" });
          }
          if (kind === "fx") {
            await safeAnswerCallback(cq.id);
            await sendMessage(env.BOT_TOKEN, chatIdCb, FX_MENU_TEXT, fxMenuKeyboard(key), fetchImpl, {
              replyToMessageId: msgIdCb,
              messageThreadId: threadIdCb,
            });
            return c.json({ ok: true, handled: "fx_menu" });
          }
          const preset = FX_PRESETS.find((p) => p.id === presetId);
          if (!preset) {
            await safeAnswerCallback(cq.id, { text: "افکت نامعتبر است.", showAlert: true });
            return c.json({ ok: true, handled: "fx_unknown" });
          }
          if (Date.now() - (fxCooldown.get(chatIdCb) || 0) < 4000) {
            await safeAnswerCallback(cq.id, { text: "⏳ چند ثانیه صبر کن" });
            return c.json({ ok: true, handled: "fx_cooldown" });
          }
          if (fxCooldown.size > 500) fxCooldown.clear();
          fxCooldown.set(chatIdCb, Date.now());
          await safeAnswerCallback(cq.id, { text: `${preset.label} در حال ساخت…` });
          const done = await executeInstantRecolor({
            chatId: chatIdCb,
            threadId: threadIdCb,
            targetFileId: origin.fileId,
            targetFileName: origin.fileName,
            emoji: origin.emoji || "✨",
            mode: "rainbow",
            fx: preset.style,
            isGroup: isGroupCb,
            botUsername: await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(() => ""),
            setName: origin.profileSetName || origin.setName,
            origin,
            originKey: key,
          });
          if (!done.ok) {
            await sendMessage(env.BOT_TOKEN, chatIdCb, "⚠️ این افکت روی این استیکر ممکن نشد.", undefined, fetchImpl, {
              messageThreadId: threadIdCb,
            });
          }
          return c.json({ ok: true, handled: "fx_applied" });
        }

        if (data.startsWith("rep:")) {
          const origin =
            stickerOriginsByKey.get(data.slice(4)) ||
            resolveStickerOrigin(chatIdCb, cq.message?.reply_to_message)?.origin;
          const admins = Array.from(parseAdminIds(env.ADMIN_IDS));
          const reportKey = `${chatIdCb}:${msgIdCb}`;
          const refuse = async (text: string, handled: string) => {
            await safeAnswerCallback(cq.id, { text, showAlert: true });
            return c.json({ ok: true, handled });
          };
          if (!origin) return refuse("استیکر اصلی پیدا نشد؛ دوباره رنگش کن و گزارش بده.", "report_no_source");
          if (!admins.length) return refuse("ادمین ربات هنوز تنظیم نشده است.", "report_no_admin");
          if (reportedStickers.has(reportKey)) return refuse("این استیکر قبلاً گزارش شده است.", "report_duplicate");
          if (reportedStickers.size > 500) reportedStickers.clear();
          reportedStickers.add(reportKey);

          const download = async (fileId: string): Promise<Uint8Array> => {
            const meta = await getFileMeta(env.BOT_TOKEN, fileId, fetchImpl);
            if (!meta.file_path) throw new Error("missing file_path");
            const res = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
            if (!res.ok) throw new Error("download failed");
            return new Uint8Array(await res.arrayBuffer());
          };
          const profile = await resolveProfileForOrigin(origin).catch(() => null);
          const colors = await download(origin.fileId)
            .then(decompressTgsToLottie)
            .then(listStickerColors)
            .catch(() => [] as string[]);
          const lines = colors.slice(0, 30).map((hex) => {
            const part = profile?.parts.find((p) => p.hex.toUpperCase() === hex.toUpperCase());
            return `<code>${hex}</code> ${part ? `${part.role} ${escapeHtml(part.label || "")}` : "ثبت‌نشده"}`;
          });
          const report = [
            "🚩 <b>گزارش رنگ اشتباه</b>",
            `پک: <code>${escapeHtml(origin.setName || origin.profileSetName || "-")}</code> ${escapeHtml(origin.emoji || "")}`,
            "رنگ‌های استیکر اصلی:",
            ...lines,
          ].join("\n");
          const resultId = cq.message?.sticker?.file_id;
          const resultBytes = resultId ? await download(resultId).catch(() => null) : null;
          let delivered = 0;
          for (const adminId of admins) {
            try {
              if (resultBytes) await sendSticker(env.BOT_TOKEN, { chatId: adminId, bytes: resultBytes }, fetchImpl);
              await sendMessage(env.BOT_TOKEN, adminId, report, undefined, fetchImpl);
              delivered++;
            } catch {
              // An admin who never started the bot cannot be messaged.
            }
          }
          if (!delivered) {
            reportedStickers.delete(reportKey);
            return refuse("ارسال گزارش ممکن نشد.", "report_failed");
          }
          await safeAnswerCallback(cq.id, { text: "گزارش برای سازنده‌ی ربات ارسال شد ✓" });
          return c.json({ ok: true, handled: "color_report" });
        }

        if (data.startsWith("rc:")) {
          let presetKey = data.slice(3).trim();
          let originFromCb: StickerOriginRecord | undefined;
          let originKeyFromCb: string | undefined;

          if (presetKey.startsWith("orig:")) {
            const segs = presetKey.split(":");
            originKeyFromCb = segs[1] || "";
            presetKey = segs.slice(2).join(":") || "random";
            originFromCb = originKeyFromCb ? stickerOriginsByKey.get(originKeyFromCb) : undefined;
          }

          const replyResolved = resolveStickerOrigin(chatIdCb, cq.message?.reply_to_message);
          const selfResolved = resolveStickerOrigin(chatIdCb, cq.message);
          const fallbackResolved = replyResolved || selfResolved;
          const activeOrigin = originFromCb || fallbackResolved?.origin;
          const activeOriginKey = originFromCb ? originKeyFromCb : fallbackResolved?.originKey;
          const sourceMsg = replyResolved ? cq.message?.reply_to_message : cq.message;

          if (!activeOrigin) {
            await answerCallbackQuery(
              env.BOT_TOKEN,
              {
                callbackQueryId: cq.id,
                text: "استیکر اصلی پیدا نشد — لطفاً استیکر متحرک را دوباره بفرست",
                showAlert: true,
              },
              fetchImpl
            );
            return c.json({ ok: true, handled: "rc_missing_source" });
          }

          if (isGroupCb) {
            const gSettings = await groupStore.getSettings(env, chatIdCb, cq.message?.chat?.title, fetchImpl);
            if (!gSettings.enabled) {
              await answerCallbackQuery(
                env.BOT_TOKEN,
                { callbackQueryId: cq.id, text: "⛔️ ربات توسط ادمین در این گروه غیرفعال شده است", showAlert: true },
                fetchImpl
              );
              return c.json({ ok: true, handled: "group_disabled" });
            }
            if (gSettings.adminsOnly) {
              const okAdm = await isGroupAdmin(env, chatIdCb, fromId);
              if (!okAdm) {
                await answerCallbackQuery(
                  env.BOT_TOKEN,
                  { callbackQueryId: cq.id, text: "🛡 استفاده از ربات در این گروه فقط برای ادمین‌ها باز است", showAlert: true },
                  fetchImpl
                );
                return c.json({ ok: true, handled: "group_admins_only" });
              }
            }
            const effectiveCdMs = gSettings.updatedAt > 0 ? gSettings.cooldownSec * 1000 : groupCooldownMs;
            const remSec = checkGroupUserCooldown(chatIdCb, fromId, effectiveCdMs);
            if (remSec > 0) {
              await answerCallbackQuery(
                env.BOT_TOKEN,
                { callbackQueryId: cq.id, text: `⏳ لطفاً ${remSec} ثانیه دیگر دوباره بزن` },
                fetchImpl
              );
              return c.json({ ok: true, handled: "group_cooldown", retry_after: remSec });
            }
            if (msgIdCb && !acquireMessageLock(chatIdCb, msgIdCb)) {
              await answerCallbackQuery(
                env.BOT_TOKEN,
                { callbackQueryId: cq.id, text: "⏳ در حال پردازش درخواست قبلی روی این استیکر..." },
                fetchImpl
              );
              return c.json({ ok: true, handled: "group_msg_locked" });
            }
          }

          await answerCallbackQuery(
            env.BOT_TOKEN,
            { callbackQueryId: cq.id, text: "⚡ در حال رنگ‌آمیزی فوری استیکر..." },
            fetchImpl
          );

          const botUsername = isGroupCb
            ? await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(() => env.BOT_USERNAME || "")
            : env.BOT_USERNAME || "";
          const replyId = replyResolved ? cq.message?.reply_to_message?.message_id : cq.message?.message_id;
          const emoji = activeOrigin.emoji || sourceMsg?.sticker?.emoji || "✨";

          const result = await executeInstantRecolor({
            chatId: chatIdCb,
            threadId: threadIdCb,
            replyToMessageId: replyId,
            targetFileId: activeOrigin.fileId,
            targetFileName: activeOrigin.fileName,
            emoji,
            fx: presetKey === "disco" ? { disco: true } : undefined,
            mode: presetKey === "rainbow" || presetKey === "disco" ? "rainbow" : presetKey === "random" ? "random" : presetKey.startsWith("tpl:") ? "tpl_index" : "preset",
            query: presetKey.startsWith("tpl:") ? presetKey.slice(4) : presetKey,
            isGroup: isGroupCb,
            botUsername,
            setName: activeOrigin.profileSetName || activeOrigin.setName,
            origin: activeOrigin,
            originKey: activeOriginKey,
          });
          if (!result.ok) {
            throw new Error(result.reason);
          }
          return c.json({ ok: true, handled: "instant_recolor", preset: presetKey, label: result.label, bytes: result.bytes });
        }

        // ---- Admin Pack Anatomy Learning Callbacks (lrn:*) ----
        if (data.startsWith("lrn:")) {
          if (!cbIsAdmin) {
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: "فقط ادمین دسترسی دارد", showAlert: true },
              fetchImpl
            );
            return c.json({ ok: true, handled: "callback_forbidden" });
          }

          if (data.startsWith("lrn:list:")) {
            const page = Math.max(0, Number(data.slice(9)) || 0);
            const { catalog } = await packStore.readCatalog(env, fetchImpl, true);
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
            await sendOrEdit(chatIdCb, msgIdCb, buildAdminLearnedPacksScreen(catalog.profiles, page), threadIdCb);
            return c.json({ ok: true, handled: "learn_list", count: catalog.profiles.length });
          }

          if (data.startsWith("lrn:go:")) {
            const setName = data.slice(7).trim();
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: `🧠 در حال تحلیل چنداستیکری پک ${setName}...` },
              fetchImpl
            );
            await sendChatAction(env.BOT_TOKEN, chatIdCb, "typing", fetchImpl, threadIdCb);
            const learnedBy = cq.from?.username ? `@${cq.from.username}` : String(fromId);
            const { profile, sampleLottie, thumbImages, visionNote } = await analyzePackForAdmin({ setName, learnedBy });
            if (learnDrafts.size > 60) learnDrafts.clear();
            learnDrafts.set(String(chatIdCb), { profile, sampleLottie, thumbImages, manualMode: false, visionNote, updatedAt: Date.now() });
            await sendOrEdit(
              chatIdCb,
              msgIdCb,
              buildPackLearnEditorScreen(profile, { manualMode: false, hasVisionKey: hasConfiguredVisionProvider(env), visionNote }),
              threadIdCb
            );
            return c.json({ ok: true, handled: "learn_editor_opened", set_name: profile.setName, parts: profile.parts.length });
          }

          if (data.startsWith("lrn:del:")) {
            const profId = data.slice(8).trim();
            if (profId.toLowerCase() === "pack_utyaduck") {
              await answerCallbackQuery(
                env.BOT_TOKEN,
                { callbackQueryId: cq.id, text: "پک پیش‌فرض UtyaDuck قابل حذف نیست", showAlert: true },
                fetchImpl
              );
              return c.json({ ok: true, handled: "learn_delete_protected", id: profId });
            }
            const { removed, catalog } = await packStore.deleteProfile(env, profId, fetchImpl);
            if (removed) {
              clearVisionCacheForPack(removed.setName);
            }
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: removed ? `پروفایل «${removed.setName}» حذف شد ✓` : "پروفایل پیدا نشد" },
              fetchImpl
            );
            await sendOrEdit(chatIdCb, msgIdCb, buildAdminLearnedPacksScreen(catalog.profiles, 0), threadIdCb);
            return c.json({ ok: true, handled: "learn_deleted", id: profId });
          }

          const draft = learnDrafts.get(String(chatIdCb));
          if (!draft) {
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: "نشست تحلیل منقضی شد — دوباره دستور /learn را بفرست", showAlert: true },
              fetchImpl
            );
            return c.json({ ok: true, handled: "learn_draft_expired" });
          }

          if (data.startsWith("lrn:cyc:")) {
            const idx = Number(data.slice(8));
            if (idx >= 0 && idx < draft.profile.parts.length) {
              const curRole = draft.profile.parts[idx].role;
              const nextRole = ANATOMY_ROLE_CYCLE[(ANATOMY_ROLE_CYCLE.indexOf(curRole) + 1) % ANATOMY_ROLE_CYCLE.length];
              draft.profile.parts[idx].role = nextRole;
              draft.updatedAt = Date.now();
              const meta = ANATOMY_ROLE_META[nextRole];
              await answerCallbackQuery(
                env.BOT_TOKEN,
                { callbackQueryId: cq.id, text: `${draft.profile.parts[idx].hex} ➔ ${meta.emoji} ${meta.label}` },
                fetchImpl
              );
              await sendOrEdit(chatIdCb, msgIdCb, buildPackLearnEditorScreen(draft.profile, { manualMode: draft.manualMode, hasVisionKey: hasConfiguredVisionProvider(env), visionNote: draft.visionNote }), threadIdCb);
              return c.json({ ok: true, handled: "learn_role_cycled", idx, role: nextRole });
            }
          }

          if (data === "lrn:props") {
            draft.profile.preserveProps = !draft.profile.preserveProps;
            draft.updatedAt = Date.now();
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: draft.profile.preserveProps ? "حفظ اشیا فرعی روشن شد 🛡" : "حفظ اشیا فرعی خاموش شد" },
              fetchImpl
            );
            await sendOrEdit(chatIdCb, msgIdCb, buildPackLearnEditorScreen(draft.profile, { manualMode: draft.manualMode, hasVisionKey: hasConfiguredVisionProvider(env), visionNote: draft.visionNote }), threadIdCb);
            return c.json({ ok: true, handled: "learn_props_toggled", preserveProps: draft.profile.preserveProps });
          }

          if (data === "lrn:manual") {
            draft.manualMode = !draft.manualMode;
            draft.updatedAt = Date.now();
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: draft.manualMode ? "حالت ویرایش دستی رنگ‌ها باز شد 🛠" : "بازگشت به نمای ساده ✓" },
              fetchImpl
            );
            await sendOrEdit(
              chatIdCb,
              msgIdCb,
              buildPackLearnEditorScreen(draft.profile, {
                manualMode: draft.manualMode,
                hasVisionKey: hasConfiguredVisionProvider(env),
                visionNote: draft.visionNote,
              }),
              threadIdCb
            );
            return c.json({ ok: true, handled: "learn_manual_toggled", manualMode: draft.manualMode });
          }

          if (data === "lrn:vision") {
            if (!hasConfiguredVisionProvider(env)) {
              await answerCallbackQuery(
                env.BOT_TOKEN,
                {
                  callbackQueryId: cq.id,
                  text: "کلید GEMINI_API_KEY در تنظیمات Vercel ثبت نشده است",
                  showAlert: true,
                },
                fetchImpl
              );
              return c.json({ ok: true, handled: "learn_vision_missing_key" });
            }
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: "👁 هوش مصنوعی در حال دیدن تصویر استیکر و تشخیص اجزا..." },
              fetchImpl
            );
            await sendChatAction(env.BOT_TOKEN, chatIdCb, "typing", fetchImpl, threadIdCb);
            const vRes = await analyzePackWithVision({
              env,
              profile: draft.profile,
              images: draft.thumbImages,
              isIsolatedColorMap: false,
              fetchImpl,
            });
            if (vRes.ok) {
              draft.profile = vRes.profile;
              draft.visionNote = undefined;
            } else {
              draft.visionNote = vRes.error || "خطا در تحلیل بینایی";
            }
            draft.updatedAt = Date.now();
            await sendOrEdit(
              chatIdCb,
              msgIdCb,
              buildPackLearnEditorScreen(draft.profile, {
                manualMode: draft.manualMode,
                hasVisionKey: hasConfiguredVisionProvider(env),
                visionNote: draft.visionNote,
              }),
              threadIdCb
            );
            return c.json({ ok: true, handled: "learn_vision_done", visionOk: vRes.ok });
          }

          if (data.startsWith("lrn:test:")) {
            const presetKey = data.slice(9).trim();
            const redBlueRec = PACK_SPECIALIZED_RECIPES[0];
            const redBlueTpl: GlobalTemplate = {
              id: "test_red_blue",
              name: "قرمز • آبی",
              group: "Test",
              description: "تست دوگانه قرمز و آبی",
              mode: "palette",
              defaultTolerance: 3,
              previewColors: {
                body: redBlueRec.body,
                stroke: redBlueRec.stroke,
                highlight: redBlueRec.highlight,
                beak: redBlueRec.accent,
                beakStroke: redBlueRec.accentStroke,
                beakHighlight: redBlueRec.accentHighlight,
                mouth: "#2B1014",
              },
              mappings: [],
              palette: [],
              isGlobal: true,
              createdAt: 0,
            };
            const preset = QUICK_RECOLOR_PRESETS.find((p) => p.key === presetKey) || QUICK_RECOLOR_PRESETS[0];
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: `🧪 در حال ساخت پیش‌نمایش زنده (${preset.label})...` },
              fetchImpl
            );
            await sendChatAction(env.BOT_TOKEN, chatIdCb, "choose_sticker", fetchImpl, threadIdCb);

            let testLottie = draft.sampleLottie;
            if (!testLottie && draft.profile.sampleFileId) {
              const meta = await getFileMeta(env.BOT_TOKEN, draft.profile.sampleFileId, fetchImpl);
              if (meta.file_path) {
                const res = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
                if (res.ok) testLottie = await decompressTgsToLottie(new Uint8Array(await res.arrayBuffer()));
              }
            }
            if (!testLottie) throw new Error("فایل نمونه برای تست در دسترس نیست");

            const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
              catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
            }));
            const liveTpl =
              presetKey === "red_blue"
                ? redBlueTpl
                : catalog.templates.find((t) => preset.matchIds.includes(t.id)) || preset.fallback;

            // Force anatomy-profile recolor using the admin's CURRENT edited roles!
            const recolored = recolorLottieWithTemplate(
              testLottie,
              { ...liveTpl, mode: "palette" },
              draft.profile
            );
            const outBytes = await compressLottieToTgs(recolored.lottie);
            await sendSticker(
              env.BOT_TOKEN,
              {
                chatId: chatIdCb,
                bytes: outBytes,
                emoji: draft.profile.icon || "🧪",
                messageThreadId: threadIdCb,
              },
              fetchImpl
            );
            return c.json({ ok: true, handled: "learn_test_sent", preset: presetKey, mutations: recolored.mutations });
          }

          if (data === "lrn:save") {
            // Recompute fingerprint from current non-protected + core parts before saving
            const coreFp = draft.profile.parts
              .filter((p) => p.role === "body" || p.role === "stroke" || p.role === "accent" || p.role === "highlight")
              .slice(0, 4)
              .map((p) => p.hex);
            draft.profile.fingerprint = coreFp.length >= 2 ? coreFp : draft.profile.parts.slice(0, 3).map((p) => p.hex);
            const { profile: saved, persisted } = await packStore.upsertProfile(env, draft.profile, fetchImpl);
            unmarkPackForgotten(saved.setName);
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: `پک «${saved.setName}» در مغز ربات ذخیره شد 🧠✓` },
              fetchImpl
            );
            await sendOrEdit(
              chatIdCb,
              msgIdCb,
              {
                text: [
                  `✅ <b>آناتومی پک «${escapeHtml(saved.title)}» با موفقیت ذخیره شد!</b>`,
                  "",
                  `📦 شناسه پک: <code>${escapeHtml(saved.setName)}</code>`,
                  `🧩 اجزای ثبت‌شده: <b>${saved.parts.length}</b> رنگ (<b>${saved.parts.filter((p) => p.role === "protected").length}</b> مورد قفل‌شده 🔒)`,
                  `💾 همگام‌سازی گیت‌هاب و وب‌اپ: <b>${persisted ? "متصل و همگام ✓" : "ذخیره موقت (نیاز به GITHUB_TOKEN)"}</b>`,
                  "",
                  "از الان به بعد هر کاربری در پی‌وی، گروه یا وب‌اپ این پک را رنگ کند، دقیقاً با همین آناتومی طبیعی رنگ می‌شود.",
                ].join("\n"),
                replyMarkup: {
                  inline_keyboard: [
                    [btnPrimary("✨ ساخت ۱۲ قالب تخصصی همین پک", { callback_data: "lrn:gen" })],
                    [
                      btnSuccess("🧠 پک‌های یادگرفته‌شده", { callback_data: "lrn:list:0" }),
                      btnGlass("↩️ پنل ادمین", { callback_data: "nav:admin" }),
                    ],
                  ],
                },
              },
              threadIdCb
            );
            return c.json({ ok: true, handled: "learn_saved", id: saved.id, persisted });
          }

          if (data === "lrn:gen") {
            const coreFp = draft.profile.parts
              .filter((p) => p.role === "body" || p.role === "stroke" || p.role === "accent" || p.role === "highlight")
              .slice(0, 4)
              .map((p) => p.hex);
            draft.profile.fingerprint = coreFp.length >= 2 ? coreFp : draft.profile.parts.slice(0, 3).map((p) => p.hex);
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: "✨ در حال ذخیره آناتومی و ساخت ۱۲ قالب تخصصی..." },
              fetchImpl
            );
            const { profile: savedProf } = await packStore.upsertProfile(env, draft.profile, fetchImpl);
            unmarkPackForgotten(savedProf.setName);
            const addedBy = cq.from?.username ? `@${cq.from.username}` : String(fromId);
            const specialized = generateSpecializedTemplatesForPack(savedProf, addedBy);
            const { saved: savedTpls } = await upsertGlobalTemplatesBatch(
              env,
              specialized,
              `feat(templates): generate ${specialized.length} pack-exclusive templates for "${savedProf.setName}"`,
              fetchImpl
            );
            const accentName = savedProf.accentLabel || "جزئیات فرعی";
            const hasAcc = savedProf.parts.some((p) => p.role === "accent");
            const packLaunchUrl = buildMiniAppLink(miniAppBase, apiOrigin, savedProf.setName);
            await sendOrEdit(
              chatIdCb,
              msgIdCb,
              {
                text: [
                  `✨ <b>${savedTpls.length} قالب تخصصی برای «${escapeHtml(savedProf.title)}» ساخته و منتشر شد!</b>`,
                  "",
                  `📦 مخصوص پک: <code>${escapeHtml(savedProf.setName)}</code>`,
                  hasAcc
                    ? `🎨 طراحی دوگانه فعال: مثلاً در نسخه <b>قرمز • آبی</b>، <b>${escapeHtml(accentName)}</b> خودکار آبی فیروزه‌ای و در <b>آبسیدین</b> طلایی می‌شود.`
                    : `🎨 طراحی اختصاصی بر اساس آناتومی بدنه، دورخط، سایه و هایلایت (چشم‌ها و جزئیات ثابت 🔒 محافظت شدند).`,
                  "",
                  "از الان هر کاربری این پک را باز کند، <b>فقط قالب‌های اختصاصی همین پک</b> را می‌بیند.",
                ].join("\n"),
                replyMarkup: {
                  inline_keyboard: [
                    [btnPrimary("🎨 تست پک در استودیو", { web_app: { url: packLaunchUrl } })],
                    [
                      btnSuccess("🧠 پک‌های یادگرفته‌شده", { callback_data: "lrn:list:0" }),
                      btnGlass("↩️ پنل ادمین", { callback_data: "nav:admin" }),
                    ],
                  ],
                },
              },
              threadIdCb
            );
            return c.json({
              ok: true,
              handled: "learn_generated_pack_templates",
              set_name: savedProf.setName,
              generated_count: savedTpls.length,
            });
          }
        }

        if (data === "nav:admin" || data.startsWith("adm:")) {
          if (!cbIsAdmin) {
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: "فقط ادمین دسترسی دارد", showAlert: true },
              fetchImpl
            );
            return c.json({ ok: true, handled: "callback_forbidden" });
          }

          if (data === "nav:admin") {
            const [{ catalog }, { catalog: profCat }] = await Promise.all([
              readGlobalCatalog(env, fetchImpl).catch(() => ({
                catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
              })),
              packStore.readCatalog(env, fetchImpl, false),
            ]);
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
            await sendOrEdit(
              chatIdCb,
              msgIdCb,
              buildAdminHomeScreen({
                templateCount: catalog.templates.length,
                profileCount: profCat.profiles.length,
                hasGithubToken: Boolean(env.GITHUB_TOKEN),
                launchUrl,
                botVersion,
              })
            );
            return c.json({ ok: true, handled: "admin_panel" });
          }

          if (data === "adm:health") {
            const [{ catalog }, whInfo] = await Promise.all([
              readGlobalCatalog(env, fetchImpl).catch(() => ({
                catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
              })),
              getTelegramWebhookInfo(env.BOT_TOKEN, fetchImpl).catch(() => ({
                url: "",
                pending_update_count: 0,
                last_error_message: undefined,
              })),
            ]);
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "وضعیت سلامت بررسی شد ✓" }, fetchImpl);
            await sendOrEdit(chatIdCb, msgIdCb, {
              text: [
                "🩺 <b>گزارش سلامت سیستم</b>",
                "",
                `• نسخه ربات: <code>v${botVersion}</code>`,
                `• قالب‌های جهانی: <b>${catalog.templates.length}</b>`,
                `• گیت‌هاب Sync: <b>${env.GITHUB_TOKEN ? "فعال ✓" : "غیرفعال ⚠"}</b>`,
                `• وب‌هوک فعال: <code>${escapeHtml(whInfo.url || "ثبت‌نشده")}</code>`,
                `• صف پیام معلق: <b>${whInfo.pending_update_count ?? 0}</b>`,
                ...(whInfo.last_error_message ? [`• آخرین خطا: <code>${escapeHtml(whInfo.last_error_message)}</code>`] : []),
              ].join("\n"),
              replyMarkup: {
                inline_keyboard: [
                  [btnGlass("↻ بررسی مجدد", { callback_data: "adm:health" }), btnGlass("↩️ پنل ادمین", { callback_data: "nav:admin" })],
                ],
              },
            });
            return c.json({ ok: true, handled: "admin_health" });
          }

          if (data === "adm:list" || data.startsWith("adm:list:")) {
            const page = data.startsWith("adm:list:") ? Math.max(0, Number(data.slice(9)) || 0) : 0;
            const { catalog } = await readGlobalCatalog(env, fetchImpl);
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
            await sendOrEdit(chatIdCb, msgIdCb, buildAdminListScreen(catalog.templates, page));
            return c.json({ ok: true, handled: catalog.templates.length ? "admin_list" : "admin_list_empty" });
          }

          if (data.startsWith("adm:ask:")) {
            const parts = data.split(":");
            const ref = parts[2] || "";
            const backPage = Math.max(0, Number(parts[3] || 0) || 0);
            const { catalog } = await readGlobalCatalog(env, fetchImpl, true);
            const byId = ref ? catalog.templates.find((t) => t.id === ref) : undefined;
            const absIdx = /^\d+$/.test(ref) ? Number(ref) : -1;
            const target = byId || (absIdx >= 0 && absIdx < catalog.templates.length ? catalog.templates[absIdx] : null);
            if (!target) {
              await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text: "این قالب دیگر وجود ندارد", showAlert: true }, fetchImpl);
              return c.json({ ok: true, handled: "admin_ask_missing" });
            }
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
            await sendOrEdit(chatIdCb, msgIdCb, buildAdminConfirmDeleteScreen(target, backPage));
            return c.json({ ok: true, handled: "admin_ask_delete", id: target.id });
          }

          if (data.startsWith("adm:del:")) {
            const idToDel = data.slice(8).trim();
            const { removed } = await deleteGlobalTemplate(env, idToDel, fetchImpl);
            await answerCallbackQuery(
              env.BOT_TOKEN,
              { callbackQueryId: cq.id, text: removed ? `«${removed.name}» حذف شد ✓` : "این قالب قبلاً حذف شده" },
              fetchImpl
            );
            if (removed) {
              await sendOrEdit(chatIdCb, msgIdCb, {
                text: `🗑 قالب جهانی <b>${escapeHtml(removed.name)}</b> با موفقیت برای همه حذف شد.`,
                replyMarkup: {
                  inline_keyboard: [[btnGlass("📋 بازگشت به لیست قالب‌ها", { callback_data: "adm:list:0" })]],
                },
              });
            }
            return c.json({ ok: true, handled: "admin_deleted", id: idToDel });
          }
        }

        await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
        return c.json({ ok: true, handled: "callback_noop" });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : "خطا در پردازش دکمه";
        const answeredInCatch = await safeAnswerCallback(
          cq.id,
          { text: errMsg.slice(0, 180), showAlert: true }
        );
        // When the callback was already answered earlier (e.g. lrn:gen / lrn:vision / ai:tpl),
        // also report the failure as a chat message so private & group users never see silent failures.
        if ((isGroupCb || !answeredInCatch) && chatIdCb) {
          const textOut = isGroupCb
            ? "⚠️ انجام این کار ناموفق بود، دوباره امتحان کن."
            : `⚠️ انجام این کار ناموفق بود: <code>${escapeHtml(errMsg.slice(0, 200))}</code>`;
          await sendMessage(env.BOT_TOKEN, chatIdCb, textOut, undefined, fetchImpl, {
            messageThreadId: threadIdCb,
          }).catch(() => undefined);
        }
        return c.json({ ok: false, error: err instanceof Error ? err.message : "Callback error" }, 200);
      }
    }

    // ---- 4. Incoming Messages (Zero-Spam Group Mode vs Rich Private Mode) ----
    const msg = update.message;
    if (!msg || !msg.chat?.id) {
      return c.json({ ok: true, ignored: true });
    }

    const chatId = msg.chat.id;
    const threadId = msg.message_thread_id;
    if (!options.legacyTools) await redirectRetired({ ...extrasContext(env, new URL(c.req.url).origin), fetchImpl }, msg);
    const challengeMsg = await handleChallengeMessage(challengeContext(env, new URL(c.req.url).origin, fetchImpl), msg);
    if (challengeMsg) return c.json(challengeMsg);
    const analysisMsg = await handleAnalysisMessage(analysisContext(), msg);
    if (analysisMsg) return c.json(analysisMsg);
    const inGroup = isGroupChat(msg.chat);

    try {
      const text = (msg.text || msg.caption || "").trim();
      const senderId = msg.from?.id || chatId;
      const senderIsAdmin = isAdminUser(env, senderId);
      const launchUrl = buildMiniAppLink(miniAppBase, apiOrigin);
      const duckUrl = buildMiniAppLink(miniAppBase, apiOrigin, "UtyaDuck");

      const feedbackKey = `${chatId}:${senderId}`;
      const pendingFeedback = pendingAiFeedback.get(feedbackKey);
      const isFeedbackReply = Boolean(
        msg.reply_to_message?.from?.is_bot &&
        (msg.reply_to_message.text || "").includes("بازخورد اصلاح تحلیل AI")
      );
      if (pendingFeedback && (text === "/cancel" || text.toLowerCase() === "لغو")) {
        pendingAiFeedback.delete(feedbackKey);
        await sendMessage(env.BOT_TOKEN, chatId, "درخواست اصلاح تحلیل لغو شد.", undefined, fetchImpl, {
          replyToMessageId: msg.message_id,
          messageThreadId: threadId,
        });
        return c.json({ ok: true, handled: "ai_feedback_cancelled" });
      }
      if (pendingFeedback && isFeedbackReply && text && !msg.sticker && !msg.document) {
        pendingAiFeedback.delete(feedbackKey);
        if (Date.now() > pendingFeedback.expiresAt) {
          await sendMessage(env.BOT_TOKEN, chatId, "مهلت این درخواست تمام شده؛ دوباره دکمه اصلاح تحلیل را بزن.", undefined, fetchImpl, {
            replyToMessageId: msg.message_id,
            messageThreadId: threadId,
          });
          return c.json({ ok: true, handled: "ai_feedback_expired" });
        }
        const feedbackDraft = aiFeedbackDrafts.get(`${chatId}:${pendingFeedback.originKey}`);
        if (!feedbackDraft || feedbackDraft.updatedAt !== pendingFeedback.updatedAt) {
          await sendMessage(env.BOT_TOKEN, chatId, "این تحلیل دیگر به‌روز نیست؛ دوباره روی استیکر /ai را اجرا کن و بازخوردت را بفرست.", undefined, fetchImpl, {
            replyToMessageId: msg.message_id,
            messageThreadId: threadId,
          });
          return c.json({ ok: true, handled: "ai_feedback_stale" });
        }
        if (inGroup) {
          const currentGroupSettings = await groupStore.getSettings(env, chatId, msg.chat.title, fetchImpl);
          const isCurrentGroupAdmin = msg.sender_chat?.id === chatId || (await isGroupAdmin(env, chatId, senderId));
          if ((currentGroupSettings.adminsOnly || currentGroupSettings.aiAdminsOnly !== false) && !isCurrentGroupAdmin) {
            await sendMessage(env.BOT_TOKEN, chatId, "⛔️ دسترسی اصلاح تحلیل AI در این گروه فقط برای ادمین‌ها فعال است.", undefined, fetchImpl, {
              replyToMessageId: msg.message_id,
              messageThreadId: threadId,
            });
            return c.json({ ok: true, handled: "ai_feedback_reply_forbidden" });
          }
        }
        await sendChatAction(env.BOT_TOKEN, chatId, "typing", fetchImpl, threadId);
        const feedbackText = text.slice(0, 1600);
        const revised = await analyzePackWithVision({
          env,
          profile: feedbackDraft.profile,
          images: feedbackDraft.thumbImages,
          isIsolatedColorMap: false,
          correctionText: feedbackText,
          fetchImpl,
        });
        if (!revised.ok) {
          await sendMessage(env.BOT_TOKEN, chatId, `⚠️ اصلاح AI انجام نشد: <i>${escapeHtml(revised.error || "خطای سرویس بینایی")}</i>\n\nمی‌توانی دوباره دکمه اصلاح تحلیل را بزنی و تلاش کنی.`, undefined, fetchImpl, {
            replyToMessageId: msg.message_id,
            messageThreadId: threadId,
          });
          return c.json({ ok: false, handled: "ai_feedback_failed", reason: revised.reason });
        }
        let correctedProfile = revised.profile;
        let feedbackSaveNote: string | undefined;
        try {
          correctedProfile = (await packStore.upsertProfile(env, correctedProfile, fetchImpl)).profile;
        } catch {
          feedbackSaveNote = "ذخیره دائمی تحلیل انجام نشد؛ نتیجه فعلاً در همین نشست نمایش داده می‌شود.";
        }
        unmarkPackForgotten(correctedProfile.setName, pendingFeedback.originKey);
        feedbackDraft.profile = correctedProfile;
        feedbackDraft.updatedAt = Date.now();
        feedbackDraft.origin.profileSetName = correctedProfile.setName;
        const correctedTemplates = generateSpecializedTemplatesForPack(correctedProfile, "group");
        if (env.GITHUB_TOKEN) {
          try {
            await upsertGlobalTemplatesBatch(
              env,
              correctedTemplates,
              `fix(ai): apply user feedback to ${correctedProfile.setName}`,
              fetchImpl
            );
          } catch {
            feedbackSaveNote = [feedbackSaveNote, "همگام‌سازی تم‌های اختصاصی انجام نشد."].filter(Boolean).join(" ");
          }
        }
        const feedbackBotUsername = inGroup
          ? await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(() => env.BOT_USERNAME || "")
          : env.BOT_USERNAME || "";
        const feedbackStudioUrl = inGroup
          ? buildGroupStudioUrl(feedbackBotUsername, env, feedbackDraft.origin.setName ? `pack_${feedbackDraft.origin.setName}` : "studio")
          : buildMiniAppLink(miniAppBase, apiOrigin, feedbackDraft.origin.setName || { fileId: feedbackDraft.origin.fileId, fileName: feedbackDraft.origin.fileName });
        const feedbackScreen = buildAiKnownPackPickerScreen({
          profile: correctedProfile,
          originKey: pendingFeedback.originKey,
          studioUrl: feedbackStudioUrl,
          isGroup: inGroup,
          justLearned: true,
          visionNote: ["اصلاح AI بر اساس توضیح شما اعمال شد.", feedbackSaveNote].filter(Boolean).join(" "),
        });
        await sendMessage(env.BOT_TOKEN, chatId, feedbackScreen.text, feedbackScreen.replyMarkup, fetchImpl, {
          replyToMessageId: msg.message_id,
          messageThreadId: threadId,
        });
        return c.json({ ok: true, handled: "ai_feedback_applied", set_name: correctedProfile.setName, generated_count: correctedTemplates.length });
      }

      const game = await handleGameMessage({ ...extrasContext(env, new URL(c.req.url).origin), fetchImpl }, msg);
      if (game) return c.json(game);

      const extra = await handleExtrasMessage({ ...extrasContext(env, new URL(c.req.url).origin), fetchImpl }, msg);
      if (extra) return c.json(extra);

      // ==== Extras (/rainbow, /vibe), same behaviour in private and group chats ====
      const fx = /^\/(rainbow|disco|pulse|fx)(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/i.exec(text.trim());
      if (fx) {
        const fxName = fx[1].toLowerCase();
        const botName = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(() => "");
        if (fx[2] && botName && fx[2].toLowerCase() !== botName.replace(/^@/, "").toLowerCase()) {
          return c.json({ ok: true, ignored: "group_other_bot" });
        }
        const say = async (message: string, handled: string) => {
          await sendMessage(env.BOT_TOKEN, chatId, message, undefined, fetchImpl, {
            replyToMessageId: msg.message_id,
            messageThreadId: threadId,
          });
          return c.json({ ok: true, handled });
        };
        if (inGroup) {
          const settings = await groupStore.getSettings(env, chatId, msg.chat.title, fetchImpl);
          if (!settings.enabled) return c.json({ ok: true, ignored: "group_disabled" });
          if (settings.adminsOnly && msg.sender_chat?.id !== chatId && !(await isGroupAdmin(env, chatId, senderId))) {
            return c.json({ ok: true, ignored: "group_admins_only" });
          }
        }
        const target = extractTgsFileFromMessage(msg.reply_to_message) ? msg.reply_to_message! : null;
        const resolved = resolveStickerOrigin(chatId, target);
        if (!resolved || !target) {
          return say("🎇 روی یک استیکر متحرک ریپلای کن و <code>/fx</code> بفرست.", "fx_usage");
        }
        if (fxName === "fx") {
          await sendMessage(env.BOT_TOKEN, chatId, FX_MENU_TEXT, fxMenuKeyboard(resolved.originKey), fetchImpl, {
            replyToMessageId: target.message_id,
            messageThreadId: threadId,
          });
          return c.json({ ok: true, handled: "fx_menu" });
        }
        const lastRun = fxCooldown.get(chatId) || 0;
        if (Date.now() - lastRun < 6000) return c.json({ ok: true, handled: "fx_cooldown" });
        if (fxCooldown.size > 500) fxCooldown.clear();
        fxCooldown.set(chatId, Date.now());

        const done = await executeInstantRecolor({
          chatId,
          threadId,
          replyToMessageId: target.message_id,
          targetFileId: resolved.origin.fileId,
          targetFileName: resolved.origin.fileName,
          emoji: resolved.origin.emoji || "✨",
          mode: "rainbow",
          fx: { disco: fxName === "disco", pulse: fxName === "pulse" },
          isGroup: inGroup,
          botUsername: botName,
          setName: resolved.origin.profileSetName || resolved.origin.setName,
          origin: resolved.origin,
          originKey: resolved.originKey,
        });
        if (!done.ok) {
          return say(
            done.reason === "too_large" ? "⚠️ این استیکر برای افکت متحرک زیادی سنگینه." : "⚠️ رنگ‌آمیزی این استیکر ممکن نشد.",
            "fx_failed"
          );
        }
        return c.json({ ok: true, handled: `fx_${fxName}` });
      }

      // ==== A. GROUP & SUPERGROUP ZERO-SPAM HANDLER ====
      if (inGroup) {
        const botUsername =
          env.BOT_USERNAME ||
          (/^\/|@/.test(text)
            ? await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(() => "")
            : "");
        const parsed = parseSlashCommand(text, botUsername);
        const mentionedBot =
          Boolean(botUsername) &&
          new RegExp(`@${botUsername.replace(/^@/, "")}\\b`, "i").test(text);

        if (!parsed && !mentionedBot) {
          return c.json({ ok: true, ignored: "group_silent" });
        }
        if (parsed?.addressedToOtherBot) {
          return c.json({ ok: true, ignored: "group_other_bot" });
        }

        const cmd = parsed?.cmd || "help";
        const arg = parsed?.arg || "";
        if (cmd === "edit") {
          if (!msg.reply_to_message?.sticker?.is_animated) {
            await sendMessage(env.BOT_TOKEN, chatId, "برای ویرایش، روی یک استیکر متحرک TGS ریپلای کن و بنویس: <code>/edit فقط موهاشو آبی کن</code>.", undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
            return c.json({ ok: true, handled: "semantic_edit_usage" });
          }
          if (!arg) {
            await sendMessage(env.BOT_TOKEN, chatId, "توضیح تغییر را بعد از دستور بنویس؛ مثلاً <code>/edit فقط موهاشو آبی کن</code>.", undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
            return c.json({ ok: true, handled: "semantic_edit_missing_instruction" });
          }
          const semanticSettings = await groupStore.getSettings(env, chatId, msg.chat.title, fetchImpl);
          if (!semanticSettings.enabled) {
            await sendMessage(env.BOT_TOKEN, chatId, "ویرایش هوشمند در تنظیمات این گروه غیرفعال است.", undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
            return c.json({ ok: true, ignored: "group_disabled" });
          }
          if (semanticSettings.adminsOnly && msg.sender_chat?.id !== chatId && !(await isGroupAdmin(env, chatId, senderId))) {
            await sendMessage(env.BOT_TOKEN, chatId, "این قابلیت در تنظیمات گروه فقط برای ادمین‌ها فعال است.", undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
            return c.json({ ok: true, ignored: "semantic_ai_admins_only" });
          }
          await sendMessage(env.BOT_TOKEN, chatId, "✅ درخواست ویرایش دریافت شد؛ متوجه شدم، دارم استیکر رو بررسی می‌کنم…", undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
          const result = await handleSemanticStickerEdit({ chatId, threadId, msg, instruction: arg });
          return c.json(result);
        }

        if (cmd === "save" || cmd === "delete" || cmd === "mypack" || cmd === "packcount") {
          const handled = await handlePersonalStickerCommand(env, cmd, msg, chatId, threadId, senderId);
          return c.json({ ok: true, handled });
        }
        const resolvedBot = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(
          () => env.BOT_USERNAME || ""
        );
        const groupStudioUrl = buildGroupStudioUrl(resolvedBot, env, "studio");
        const groupDuckUrl = buildGroupStudioUrl(resolvedBot, env, "pack_UtyaDuck");
        const gSettings = await groupStore.getSettings(env, chatId, msg.chat.title, fetchImpl);
        const isAnonymousAdmin = msg.sender_chat?.id === chatId;
        const senderIsGroupAdmin = async (): Promise<boolean> =>
          isAnonymousAdmin || (await isGroupAdmin(env, chatId, senderId));
        const effectiveCdMs = gSettings.updatedAt > 0 ? gSettings.cooldownSec * 1000 : groupCooldownMs;

        // ---- Group Admin Commands (/gsettings, /settheme, /addtogroup) ----
        if (cmd === "gsettings" || cmd === "settings") {
          const allowed = await senderIsGroupAdmin();
          if (!allowed) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "⛔️ فقط ادمین‌های گروه به پنل تنظیمات (<code>/gsettings</code>) دسترسی دارند.",
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "gsettings_forbidden" });
          }
          const screen = buildGroupSettingsScreen(gSettings, groupStudioUrl);
          await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl, {
            replyToMessageId: msg.message_id,
            messageThreadId: threadId,
          });
          return c.json({ ok: true, handled: "gsettings_panel" });
        }

        if (cmd === "settheme") {
          const allowed = await senderIsGroupAdmin();
          if (!allowed) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "⛔️ فقط ادمین‌های گروه می‌توانند تم اختصاصی گروه را تنظیم کنند.",
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "settheme_forbidden" });
          }
          if (!arg) {
            const curLabel = gSettings.defaultTheme ? `<b>${escapeHtml(gSettings.defaultTheme.label)}</b>` : "تنظیم‌نشده";
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              `🎨 تم فعلی گروه: ${curLabel}\n\nبرای تنظیم: <code>/settheme آبسیدین</code> یا <code>/settheme #C2E755</code>\nبرای حذف: <code>/settheme off</code>`,
              {
                inline_keyboard: [
                  [
                    btnGlass("⚙️ تنظیمات گروه", { callback_data: "gs:open" }),
                    btnGlass("✖️ بستن", { callback_data: "nav:close" }),
                  ],
                ],
              },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "settheme_status" });
          }

          if (/^(off|none|clear|خاموش|حذف|پاک)$/i.test(arg)) {
            await groupStore.updateSettings(
              env,
              chatId,
              (cur) => ({ ...cur, title: msg.chat.title || cur.title, defaultTheme: null, updatedBy: senderId }),
              "chore(groups): update group settings",
              fetchImpl
            );
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "✅ تم اختصاصی گروه حذف شد. از این به بعد دستور <code>/c</code> منوی انتخاب رنگ را باز می‌کند.",
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "settheme_cleared" });
          }

          const isHex = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(arg);
          let nextTheme: { mode: "template" | "hex"; query: string; label: string };
          if (isHex) {
            const normHex = normalizeHex(arg);
            nextTheme = { mode: "hex", query: normHex, label: `کد رنگ ${normHex}` };
          } else {
            const canonical = findCanonicalRecipeMatch(arg);
            if (canonical) {
              nextTheme = { mode: "template", query: canonical.shortLabel, label: canonical.shortLabel };
            } else {
              const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
                catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
              }));
              const matched = findBestTemplateMatch(catalog.templates, arg);
              if (!matched) {
                await sendMessage(
                  env.BOT_TOKEN,
                  chatId,
                  `تمی با نام «<b>${escapeHtml(arg)}</b>» پیدا نشد.\nمثال: <code>/settheme سایبرپانک</code>، <code>/settheme کروم</code> یا <code>/settheme #C2E755</code>`,
                  { inline_keyboard: [[btnGlass("🗂️ گالری تم‌ها", { callback_data: "nav:ducks:all:0" }), btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
                  fetchImpl,
                  { replyToMessageId: msg.message_id, messageThreadId: threadId }
                );
                return c.json({ ok: true, handled: "settheme_not_found" });
              }
              const pureLabel = stripThemeCharacterPrefix(matched.name, matched.shortLabel);
              nextTheme = { mode: "template", query: pureLabel, label: pureLabel };
            }
          }

          await groupStore.updateSettings(
            env,
            chatId,
            (cur) => ({ ...cur, title: msg.chat.title || cur.title, defaultTheme: nextTheme, updatedBy: senderId }),
            "chore(groups): update group settings",
            fetchImpl
          );
          await sendMessage(
            env.BOT_TOKEN,
            chatId,
            `🎨 <b>تم اختصاصی گروه تنظیم شد:</b> ${escapeHtml(nextTheme.label)}\n\nاز الان هر عضوی روی یک استیکر متحرک فقط <code>/c</code> ریپلای کند، خودکار به رنگ گروه درمی‌آید ✓`,
            { inline_keyboard: [[btnGlass("⚙️ تنظیمات گروه", { callback_data: "gs:open" }), btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
            fetchImpl,
            { replyToMessageId: msg.message_id, messageThreadId: threadId }
          );
          return c.json({ ok: true, handled: "settheme_updated", theme: nextTheme });
        }

        if (cmd === "addtogroup") {
          const allowed = await senderIsGroupAdmin();
          if (!allowed) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "⛔️ فقط ادمین‌های گروه می‌توانند استیکر به پک مشترک گروه اضافه کنند.",
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "addtogroup_forbidden" });
          }

          const targetMsg = extractTgsFileFromMessage(msg.reply_to_message)
            ? msg.reply_to_message!
            : extractTgsFileFromMessage(msg)
              ? msg
              : null;
          const targetTgs = targetMsg ? extractTgsFileFromMessage(targetMsg) : null;
          if (!targetTgs || !targetMsg) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "📦 برای افزودن به پک مشترک گروه، روی یک <b>استیکر متحرک (.tgs)</b> (مثلاً استیکری که با <code>/c</code> رنگ شده) ریپلای کن و بنویس <code>/addtogroup</code> (اختیاری: ایموجی مثل <code>/addtogroup 🔥</code>).",
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "addtogroup_no_sticker" });
          }

          if (!gSettings.groupPack && isAnonymousAdmin) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "👤 برای ساخت پک گروه باید با حساب خودت (نه ادمین ناشناس) دستور را بفرستی.",
              undefined,
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "addtogroup_anonymous" });
          }

          await sendChatAction(env.BOT_TOKEN, chatId, "upload_document", fetchImpl, threadId);
          const meta = await getFileMeta(env.BOT_TOKEN, targetTgs.fileId, fetchImpl);
          if (!meta.file_path) throw new Error("فایل استیکر از تلگرام دریافت نشد");
          const upstream = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
          if (!upstream.ok) throw new Error(`خطای دانلود فایل (${upstream.status})`);
          const bytes = new Uint8Array(await upstream.arrayBuffer());
          const valid = isValidTgsGzip(bytes);
          if (!valid.ok) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              `⚠️ این استیکر استاندارد پک تلگرام نیست: <code>${escapeHtml(valid.reason || "invalid")}</code>`,
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "addtogroup_invalid_tgs" });
          }

          const emoji = sanitizeEmoji(arg || targetMsg.sticker?.emoji || "✨");
          const existingPack = gSettings.groupPack;
          let updatedPack = existingPack;
          let createdNow = false;

          try {
          if (!existingPack) {
            const packTitle = `${(msg.chat.title || "پک گروه").trim().slice(0, 46)} • TGS Studio`.slice(0, 64);
            const setName = buildUniqueSetName(senderId, msg.chat.title || `g${Math.abs(chatId)}`, resolvedBot);
            await createNewStickerSet(
              env.BOT_TOKEN,
              {
                userId: senderId,
                name: setName,
                title: packTitle,
                stickerType: "regular",
                items: [{ bytes, fileName: targetTgs.fileName, emoji }],
              },
              fetchImpl
            );
            createdNow = true;
            updatedPack = {
              name: setName,
              title: packTitle,
              count: 1,
              ownerUserId: senderId,
              url: `${TME_BASE}/addstickers/${setName}`,
              updatedAt: Date.now(),
            };
          } else {
            await addStickerToSet(
              env.BOT_TOKEN,
              {
                userId: existingPack.ownerUserId,
                name: existingPack.name,
                item: { bytes, fileName: targetTgs.fileName, emoji },
              },
              fetchImpl
            );
            updatedPack = {
              ...existingPack,
              count: existingPack.count + 1,
              updatedAt: Date.now(),
            };
          }
          } catch (err) {
            const raw = err instanceof Error ? err.message : "";
            let hint = `خطای تلگرام: <code>${escapeHtml(raw.slice(0, 160))}</code>`;
            if (/PEER_ID_INVALID|user not found|bot was blocked/i.test(raw)) {
              hint = "صاحب پک باید اول در پیوی ربات دکمه Start را بزند، بعد دوباره <code>/addtogroup</code> بفرست.";
            } else if (/STICKERS_TOO_MUCH/i.test(raw)) {
              hint = "پک گروه پر شده است.";
            } else if (/STICKERSET_INVALID/i.test(raw) && existingPack) {
              await groupStore.updateSettings(
                env,
                chatId,
                (cur) => ({ ...cur, groupPack: null, updatedBy: senderId }),
                "chore(groups): update group settings",
                fetchImpl
              );
              hint = "پک قبلی گروه حذف شده بود؛ دوباره <code>/addtogroup</code> بفرست تا پک جدید ساخته شود.";
            }
            await sendMessage(env.BOT_TOKEN, chatId, `⚠️ ${hint}`, undefined, fetchImpl, {
              replyToMessageId: msg.message_id,
              messageThreadId: threadId,
            });
            return c.json({ ok: true, handled: "addtogroup_failed" });
          }

          await groupStore.updateSettings(
            env,
            chatId,
            (cur) => ({ ...cur, title: msg.chat.title || cur.title, groupPack: updatedPack, updatedBy: senderId }),
            "chore(groups): update group settings",
            fetchImpl
          );

          await sendMessage(
            env.BOT_TOKEN,
            chatId,
            createdNow
              ? `🎉 <b>پک مشترک گروه ساخته شد!</b>\n\n📦 <b>${escapeHtml(updatedPack.title)}</b>\nاستیکر #1 (${escapeHtml(emoji)}) ثبت شد ✓`
              : `✅ استیکر جدید (${escapeHtml(emoji)}) به <b>پک مشترک گروه</b> اضافه شد!\nتعداد کل: <b>${updatedPack.count}</b> استیکر`,
            {
              inline_keyboard: [
                [btnSuccess(`➕ افزودن پک گروه (${updatedPack.count})`, { url: updatedPack.url })],
                [btnGlass("✖️ بستن", { callback_data: "nav:close" })],
              ],
            },
            fetchImpl,
            { replyToMessageId: msg.message_id, messageThreadId: threadId }
          );
          return c.json({
            ok: true,
            handled: createdNow ? "group_pack_created" : "group_pack_appended",
            set_name: updatedPack.name,
            count: updatedPack.count,
          });
        }

        // ---- Respect Group Enabled & Admins-Only Guards for Member Commands ----
        if (!gSettings.enabled) {
          return c.json({ ok: true, ignored: "group_disabled" });
        }
        if (gSettings.adminsOnly) {
          const allowed = await senderIsGroupAdmin();
          if (!allowed) {
            return c.json({ ok: true, ignored: "group_admins_only" });
          }
        }

        if (cmd === "grouppack" || cmd === "gpack") {
          if (!gSettings.groupPack) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "📦 این گروه هنوز پک استیکر مشترک ندارد.\nادمین‌های گروه می‌توانند روی هر استیکر متحرک رنگ‌شده ریپلای کنند و <code>/addtogroup</code> بفرستند تا پک اختصاصی گروه ساخته شود.",
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "grouppack_empty" });
          }
          const packStudioUrl = buildGroupStudioUrl(resolvedBot, env, `pack_${gSettings.groupPack.name}`);
          const card = buildGroupPackCard(gSettings.groupPack, packStudioUrl);
          await sendMessage(env.BOT_TOKEN, chatId, card.text, card.replyMarkup, fetchImpl, {
            replyToMessageId: msg.message_id,
            messageThreadId: threadId,
          });
          return c.json({ ok: true, handled: "grouppack_shown", set_name: gSettings.groupPack.name });
        }

        if (cmd === "vibe" || cmd === "generate" || cmd === "assistant") {
          const result = await handlePaletteCommand({ chatId, threadId, msg, arg, senderId, isGroup: true, botUsername: resolvedBot, senderIsAnonymousAdmin: isAnonymousAdmin });
          return c.json(result);
        }
        if (cmd === "studio" || cmd === "mystudio" || cmd === "profile") {
          await sendMessage(env.BOT_TOKEN, chatId, "🗂️ فضای شخصی و آمار فقط در پیوی ربات نمایش داده می‌شود.", { inline_keyboard: [[btnPrimary("↗️ باز کردن پیوی ربات", { url: TME_BASE + "/" + resolvedBot + "?start=" + (cmd === "profile" ? "profile" : "studio") })]] }, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
          return c.json({ ok: true, handled: "workspace_dm_link" });
        }
        if (cmd === "ai" || cmd === "theme" || cmd === "تم") {
          const aiRes = await handleAiCommand({
            chatId,
            threadId,
            msg,
            arg,
            senderId,
            isGroup: true,
            botUsername: resolvedBot,
            effectiveCdMs,
            aiAdminsOnly: gSettings.aiAdminsOnly !== false,
            senderIsAnonymousAdmin: isAnonymousAdmin,
          });
          return c.json(aiRes);
        }

        if (cmd === "c" || cmd === "color") {
          const targetMsg = extractTgsFileFromMessage(msg.reply_to_message)
            ? msg.reply_to_message!
            : extractTgsFileFromMessage(msg)
              ? msg
              : null;
          const resolvedOrigin = resolveStickerOrigin(chatId, targetMsg);

          if (!resolvedOrigin || !targetMsg) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "🎨 روی یک <b>استیکر متحرک (.tgs)</b> ریپلای کن و بنویس:\n<code>/c سایبرپانک</code>، <code>/c #FF2E63</code> یا <code>/ai</code>",
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "group_c_no_sticker" });
          }

          const { origin, originKey } = resolvedOrigin;

          if (!arg && gSettings.defaultTheme) {
            if (checkGroupUserCooldown(chatId, senderId, effectiveCdMs) > 0) {
              return c.json({ ok: true, handled: "group_cooldown" });
            }
            const resTheme = await executeInstantRecolor({
              chatId,
              threadId,
              replyToMessageId: targetMsg.message_id,
              targetFileId: origin.fileId,
              targetFileName: origin.fileName,
              emoji: origin.emoji || "✨",
              mode: gSettings.defaultTheme.mode,
              query: gSettings.defaultTheme.query,
              isGroup: true,
              botUsername: resolvedBot,
              setName: origin.profileSetName || origin.setName,
              origin,
              originKey,
            });
            if (!resTheme.ok) {
              await sendMessage(
                env.BOT_TOKEN,
                chatId,
                "⚠️ تم پیش‌فرض گروه دیگر در دسترس نیست. یکی از این تم‌ها را انتخاب کن:",
                buildGroupQuickPickerKeyboard(groupStudioUrl, originKey),
                fetchImpl,
                { replyToMessageId: targetMsg.message_id, messageThreadId: threadId }
              );
              return c.json({ ok: true, handled: "group_default_theme_missing" });
            }
            return c.json({ ok: true, handled: "group_default_theme_recolor", label: resTheme.label });
          }

          if (!arg || arg === "?" || arg === "منو") {
            const setUrl = origin.setName
              ? buildGroupStudioUrl(resolvedBot, env, `pack_${origin.setName}`)
              : groupStudioUrl;
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "🎨 یکی از تم‌های فوری زیر را برای این استیکر انتخاب کن (همیشه از روی نسخه اصلی):",
              buildGroupQuickPickerKeyboard(setUrl, originKey),
              fetchImpl,
              { replyToMessageId: targetMsg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "group_c_picker" });
          }

          if (checkGroupUserCooldown(chatId, senderId, effectiveCdMs) > 0) {
            return c.json({ ok: true, handled: "group_cooldown" });
          }

          const isHexArg = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(arg);
          const result = await executeInstantRecolor({
            chatId,
            threadId,
            replyToMessageId: targetMsg.message_id,
            targetFileId: origin.fileId,
            targetFileName: origin.fileName,
            emoji: origin.emoji || "✨",
            mode: isHexArg ? "hex" : "template",
            query: arg,
            isGroup: true,
            botUsername: resolvedBot,
            setName: origin.profileSetName || origin.setName,
            origin,
            originKey,
          });
          if (!result.ok) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              `تمی با نام «<b>${escapeHtml(arg)}</b>» پیدا نشد.\nاز نام تم (مثل <code>/ai سایبرپانک</code>، <code>/ai کروم</code>) یا کد هگز (<code>/c #FF2E63</code>) استفاده کن:`,
              {
                inline_keyboard: [
                  [
                    btnGlass("🎨 نمایش ۱۲ تم", { callback_data: `ai:menu:${originKey}`.slice(0, 64) }),
                    btnGlass("✖️ بستن", { callback_data: "nav:close" }),
                  ],
                ],
              },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "group_c_not_found", query: arg });
          }
          return c.json({ ok: true, handled: "group_instant_recolor", label: result.label, bytes: result.bytes });
        }

        if (cmd === "r" || cmd === "random") {
          const targetMsg = extractTgsFileFromMessage(msg.reply_to_message)
            ? msg.reply_to_message!
            : extractTgsFileFromMessage(msg)
              ? msg
              : null;
          const resolvedOrigin = resolveStickerOrigin(chatId, targetMsg);

          if (!resolvedOrigin || !targetMsg) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "🎲 برای رنگ‌آمیزی تصادفی هماهنگ، روی یک <b>استیکر متحرک (.tgs)</b> ریپلای کن و بنویس <code>/r</code>",
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "group_r_no_sticker" });
          }

          if (checkGroupUserCooldown(chatId, senderId, effectiveCdMs) > 0) {
            return c.json({ ok: true, handled: "group_cooldown" });
          }

          const { origin, originKey } = resolvedOrigin;
          const result = await executeInstantRecolor({
            chatId,
            threadId,
            replyToMessageId: targetMsg.message_id,
            targetFileId: origin.fileId,
            targetFileName: origin.fileName,
            emoji: origin.emoji || "✨",
            mode: "random",
            isGroup: true,
            botUsername: resolvedBot,
            setName: origin.profileSetName || origin.setName,
            origin,
            originKey,
          });
          return c.json({ ok: true, handled: "group_random_recolor", label: result.ok ? result.label : "" });
        }

        if (cmd === "pack") {
          let packName: string | null = arg ? extractPackNameFromText(arg) : null;
          if (!packName && msg.reply_to_message?.sticker?.set_name) {
            packName = msg.reply_to_message.sticker.set_name;
          }
          if (!packName) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "📦 روی یک استیکر متحرک ریپلای کن و بنویس <code>/pack</code> یا اسم پک را بده (مثلاً <code>/pack UtyaDuck</code>).",
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "group_pack_missing" });
          }
          const pack = await getStickerSet(env.BOT_TOKEN, packName, fetchImpl);
          const animatedCount = (pack.stickers || []).filter((s) => s.is_animated).length;
          if (animatedCount === 0) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              `پک <b>${escapeHtml(pack.title)}</b> استیکر متحرک (.tgs) ندارد.`,
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "group_pack_empty" });
          }
          const kindLabel = pack.sticker_type === "custom_emoji" ? "ایموجی متحرک" : "استیکر متحرک";
          const packDeepUrl = buildGroupStudioUrl(resolvedBot, env, `pack_${pack.name}`);
          await sendMessage(
            env.BOT_TOKEN,
            chatId,
            `📦 <b>${escapeHtml(pack.title)}</b>\nتعداد: <b>${animatedCount}</b> ${kindLabel} (.tgs)`,
            {
              inline_keyboard: [
                [
                  btnPrimary(`🎨 رنگ‌آمیزی کل پک (${animatedCount})`, { url: packDeepUrl }),
                  btnGlass("✖️ بستن", { callback_data: "nav:close" }),
                ],
              ],
            },
            fetchImpl,
            { replyToMessageId: msg.message_id, messageThreadId: threadId }
          );
          return c.json({ ok: true, handled: "group_pack", set_name: pack.name, animated_count: animatedCount });
        }

        if (cmd === "duck" || cmd === "templates" || cmd === "tpls") {
          const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
            catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
          }));
          const screen = buildDuckGalleryScreen({
            allTemplates: catalog.templates,
            cat: "all",
            page: 0,
            duckUrl: groupDuckUrl,
            isGroup: true,
          });
          await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl, {
            replyToMessageId: msg.message_id,
            messageThreadId: threadId,
          });
          return c.json({ ok: true, handled: "group_duck_gallery", count: catalog.templates.length });
        }

        if (cmd === "help" || cmd === "start" || mentionedBot) {
          const screen = buildGroupHelpScreen(groupStudioUrl);
          await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl, {
            replyToMessageId: msg.message_id,
            messageThreadId: threadId,
          });
          return c.json({ ok: true, handled: "group_help" });
        }

        return c.json({ ok: true, ignored: "group_silent" });
      }

      // ==== B. PRIVATE CHAT HANDLER ====
      const privCmd = parseSlashCommand(text, env.BOT_USERNAME || "");
      if (privCmd?.cmd === "edit") {
        if (!msg.reply_to_message?.sticker?.is_animated) {
          await sendMessage(env.BOT_TOKEN, chatId, "برای ویرایش، روی یک استیکر متحرک TGS ریپلای کن و بنویس: <code>/edit فقط موهاشو آبی کن</code>.", undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
          return c.json({ ok: true, handled: "semantic_edit_usage" });
        }
        if (!privCmd.arg) {
          await sendMessage(env.BOT_TOKEN, chatId, "توضیح تغییر را بعد از دستور بنویس؛ مثلاً <code>/edit فقط موهاشو آبی کن</code>.", undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
          return c.json({ ok: true, handled: "semantic_edit_missing_instruction" });
        }
        await sendMessage(env.BOT_TOKEN, chatId, "✅ درخواست ویرایش دریافت شد؛ متوجه شدم، دارم استیکر رو بررسی می‌کنم…", undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
        const result = await handleSemanticStickerEdit({ chatId, threadId, msg, instruction: privCmd.arg });
        return c.json(result);
      }
      if (privCmd && (privCmd.cmd === "save" || privCmd.cmd === "delete" || privCmd.cmd === "mypack" || privCmd.cmd === "packcount")) {
        const handled = await handlePersonalStickerCommand(env, privCmd.cmd, msg, chatId, threadId, senderId);
        return c.json({ ok: true, handled });
      }
      if (privCmd && (privCmd.cmd === "vibe" || privCmd.cmd === "generate" || privCmd.cmd === "assistant")) {
        const result = await handlePaletteCommand({ chatId, msg, arg: privCmd.arg, senderId, isGroup: false, botUsername: env.BOT_USERNAME || "" });
        return c.json(result);
      }
      if (privCmd && (privCmd.cmd === "studio" || privCmd.cmd === "mystudio")) {
        const workspace = await userStore.getWorkspace(env, senderId, fetchImpl);
        const source = extractTgsFileFromMessage(msg.reply_to_message);
        const screen = buildUserStudioScreen(workspace, Boolean(source), Boolean(env.GITHUB_TOKEN));
        await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl, { replyToMessageId: source ? msg.reply_to_message!.message_id : msg.message_id });
        return c.json({ ok: true, handled: "workspace_opened" });
      }
      if (privCmd && privCmd.cmd === "profile") {
        const workspace = await userStore.getWorkspace(env, senderId, fetchImpl);
        const screen = buildUserProfileScreen(workspace, Boolean(env.GITHUB_TOKEN));
        await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl, { replyToMessageId: msg.message_id });
        return c.json({ ok: true, handled: "profile_opened" });
      }
      if (privCmd && (privCmd.cmd === "ai" || privCmd.cmd === "theme" || privCmd.cmd === "تم")) {
        const aiRes = await handleAiCommand({
          chatId,
          msg,
          arg: privCmd.arg,
          senderId,
          isGroup: false,
          botUsername: env.BOT_USERNAME || "",
          effectiveCdMs: 0,
          aiAdminsOnly: false,
        });
        return c.json(aiRes);
      }

      if (privCmd && (privCmd.cmd === "c" || privCmd.cmd === "color" || privCmd.cmd === "r" || privCmd.cmd === "random")) {
        const targetMsg = extractTgsFileFromMessage(msg.reply_to_message)
          ? msg.reply_to_message!
          : extractTgsFileFromMessage(msg)
            ? msg
            : null;
        const resolvedOrigin = resolveStickerOrigin(chatId, targetMsg);
        if (resolvedOrigin && targetMsg) {
          const { origin, originKey } = resolvedOrigin;
          const isRand = privCmd.cmd === "r" || privCmd.cmd === "random" || !privCmd.arg;
          const isHexArg = !isRand && /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(privCmd.arg);
          const result = await executeInstantRecolor({
            chatId,
            replyToMessageId: targetMsg.message_id,
            targetFileId: origin.fileId,
            targetFileName: origin.fileName,
            emoji: origin.emoji || "✨",
            mode: isRand ? "random" : isHexArg ? "hex" : "template",
            query: privCmd.arg,
            isGroup: false,
            setName: origin.profileSetName || origin.setName,
            origin,
            originKey,
          });
          if (!result.ok) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              `قالبی با نام «<b>${escapeHtml(privCmd.arg)}</b>» پیدا نشد. از <code>/duck</code> لیست همه قالب‌ها را ببین یا کد هگز مثل <code>/c #FF2E63</code> بفرست.`,
              undefined,
              fetchImpl
            );
            return c.json({ ok: true, handled: "private_c_not_found" });
          }
          return c.json({ ok: true, handled: "private_instant_recolor", label: result.label, bytes: result.bytes });
        }
      }

      // A colour command without a sticker used to fall through to the generic welcome text.
      if (privCmd && ["c", "color", "r", "random"].includes(privCmd.cmd) && !extractPackNameFromText(privCmd.arg)) {
        await sendMessage(
          env.BOT_TOKEN,
          chatId,
          "🎨 اول یک <b>استیکر متحرک</b> بفرست، بعد روی آن ریپلای کن:\n<code>/r</code> رنگ تصادفی\n<code>/c #FF2E63</code> رنگ دلخواه\n<code>/c سایبرپانک</code> قالب آماده",
          undefined,
          fetchImpl,
          { replyToMessageId: msg.message_id }
        );
        return c.json({ ok: true, handled: "private_c_usage" });
      }

      if (/^\/myid(\s|@|$)/i.test(text)) {
        await sendMessage(
          env.BOT_TOKEN,
          chatId,
          `🆔 شناسه عددی تلگرام تو:\n<code>${senderId}</code>\n\n${senderIsAdmin ? "👑 وضعیت: <b>ادمین فعال ✓</b>" : "برای فعال شدن حالت ادمین، این عدد را در Vercel در متغیر <code>ADMIN_IDS</code> ثبت کن."}`,
          { inline_keyboard: [[btnGlass("↩️ منوی اصلی", { callback_data: "nav:home" })]] },
          fetchImpl
        );
        return c.json({ ok: true, handled: "myid", user_id: senderId, is_admin: senderIsAdmin });
      }

      if (/^\/admin(\s|@|$)/i.test(text)) {
        if (!senderIsAdmin) {
          await sendMessage(
            env.BOT_TOKEN,
            chatId,
            `⛔️ دسترسی ادمین برای شناسه <code>${senderId}</code> فعال نیست.\nاگر مالک ربات هستی، این عدد رو در متغیر <code>ADMIN_IDS</code> روی Vercel بذار.`,
            undefined,
            fetchImpl
          );
          return c.json({ ok: true, handled: "admin_denied" });
        }
        const [{ catalog }, { catalog: profCat }] = await Promise.all([
          readGlobalCatalog(env, fetchImpl).catch(() => ({
            catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
          })),
          packStore.readCatalog(env, fetchImpl, false),
        ]);
        const screen = buildAdminHomeScreen({
          templateCount: catalog.templates.length,
          profileCount: profCat.profiles.length,
          hasGithubToken: Boolean(env.GITHUB_TOKEN),
          launchUrl,
          botVersion,
        });
        await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl);
        return c.json({ ok: true, handled: "admin_panel" });
      }

      if (/^\/admin_stats(\s|@|$)/i.test(text)) {
        if (inGroup || !isBotAdminUser(env, senderId)) {
          await sendMessage(env.BOT_TOKEN, chatId, "⛔️ داشبورد آمار فقط برای ادمین در پی‌وی فعال است.", undefined, fetchImpl);
          return c.json({ ok: true, handled: "admin_stats_denied" });
        }
        const [gameData, jobs, profRes, webhookStatus] = await Promise.all([
          updateGame(env, fetchImpl, (d) => d, false).catch(() => ({ serial: 0, players: {} })),
          publishJobStore.listJobs(env, fetchImpl).catch(() => []),
          packStore.readCatalog(env, fetchImpl, false).catch(() => ({ catalog: { profiles: [] } })),
          readWebhookStatus(env, fetchImpl),
        ]);
        const report = buildAdminAnalyticsReport({
          env,
          gameData,
          jobs,
          learnedPacksCount: profRes.catalog.profiles.filter((profile) => profile.visionAnalyzed).length,
          knownPacksCount: profRes.catalog.profiles.length,
          webhookActive: webhookStatus.active,
          webhookStatusKnown: webhookStatus.known,
          cronConfigured: Boolean(env.PUBLISH_CRON_SECRET || env.WEBHOOK_SECRET),
        });
        const html = formatAdminSectionHtml(report, "overview");
        await sendMessage(env.BOT_TOKEN, chatId, html, buildAdminAnalyticsKeyboard(), fetchImpl);
        return c.json({ ok: true, handled: "admin_stats" });
      }

      if (senderIsAdmin && /^\/packs(\s|@|$)/i.test(text)) {
        const { catalog: profCat } = await packStore.readCatalog(env, fetchImpl, true);
        const screen = buildAdminLearnedPacksScreen(profCat.profiles, 0);
        await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl);
        return c.json({ ok: true, handled: "admin_packs_list", count: profCat.profiles.length });
      }

      if (senderIsAdmin && /^\/(learn|analyze)(\s|@|$)/i.test(text)) {
        const arg = text.replace(/^\/(learn|analyze)(?:@[A-Za-z0-9_]+)?\s*/i, "").trim();
        let targetSet = arg ? extractPackNameFromText(arg) : null;
        if (!targetSet && msg.reply_to_message?.sticker?.set_name) {
          targetSet = msg.reply_to_message.sticker.set_name;
        }
        const replyTgs = extractTgsFileFromMessage(msg.reply_to_message) || extractTgsFileFromMessage(msg);
        if (!targetSet && !replyTgs) {
          await sendMessage(
            env.BOT_TOKEN,
            chatId,
            "🧠 <b>حالت آموزش آناتومی پک</b>\n\nیکی از این دو کار را بکن:\n1️⃣ لینک یا نام پک را بفرست: <code>/learn UtyaDuck</code>\n2️⃣ روی یک استیکر متحرک (.tgs) <b>Reply</b> کن و بنویس <code>/learn</code>",
            { inline_keyboard: [[btnGlass("🧠 لیست پک‌های یادگرفته‌شده", { callback_data: "lrn:list:0" })]] },
            fetchImpl
          );
          return c.json({ ok: true, handled: "learn_usage" });
        }
        await sendChatAction(env.BOT_TOKEN, chatId, "typing", fetchImpl);
        const learnedBy = msg.from?.username ? `@${msg.from.username}` : String(senderId);
        const srcSticker = msg.reply_to_message?.sticker || msg.sticker;
        const singleThumbFileId = srcSticker?.thumbnail?.file_id || srcSticker?.thumb?.file_id;
        const { profile, sampleLottie, thumbImages, visionNote } = await analyzePackForAdmin({
          setName: targetSet || undefined,
          singleFileId: targetSet ? undefined : replyTgs?.fileId,
          singleFileName: replyTgs?.fileName,
          singleThumbFileId,
          learnedBy,
        });
        if (learnDrafts.size > 60) learnDrafts.clear();
        learnDrafts.set(String(chatId), { profile, sampleLottie, thumbImages, manualMode: false, visionNote, updatedAt: Date.now() });
        const screen = buildPackLearnEditorScreen(profile, {
          manualMode: false,
          hasVisionKey: hasConfiguredVisionProvider(env),
          visionNote,
        });
        await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl, {
          replyToMessageId: msg.message_id,
        });
        return c.json({ ok: true, handled: "learn_analyzed", set_name: profile.setName, parts: profile.parts.length });
      }


      if (/^\/(duck|tpls|templates)(\s|@|$)/i.test(text)) {
        const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
          catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
        }));
        const screen = buildDuckGalleryScreen({
          allTemplates: catalog.templates,
          cat: "all",
          page: 0,
          duckUrl,
        });
        await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl);
        return c.json({ ok: true, handled: "duck_gallery", count: catalog.templates.length });
      }

      if (senderIsAdmin && /^\/deltpl(?:@[A-Za-z0-9_]+)?\s+(.+)$/i.test(text)) {
        const delId = text.replace(/^\/deltpl(?:@[A-Za-z0-9_]+)?\s+/i, "").trim();
        const { removed } = await deleteGlobalTemplate(env, delId, fetchImpl);
        await sendMessage(
          env.BOT_TOKEN,
          chatId,
          removed ? `🗑 قالب جهانی <b>${escapeHtml(removed.name)}</b> با موفقیت حذف شد.` : "قالبی با این شناسه پیدا نشد.",
          undefined,
          fetchImpl
        );
        return c.json({ ok: true, handled: "admin_deleted", id: delId });
      }

      if (senderIsAdmin) {
        const adminIntent = parseAdminTemplateIntent(text);
        const targetTgs = extractTgsFileFromMessage(msg) || extractTgsFileFromMessage(msg.reply_to_message);
        if (adminIntent && targetTgs) {
          const meta = await getFileMeta(env.BOT_TOKEN, targetTgs.fileId, fetchImpl);
          if (!meta.file_path) throw new Error("فایل استیکر از تلگرام دریافت نشد");
          const upstream = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
          if (!upstream.ok) throw new Error(`خطای دانلود فایل از تلگرام (HTTP ${upstream.status})`);
          const bytes = new Uint8Array(await upstream.arrayBuffer());
          const lottie = await decompressTgsToLottie(bytes);
          const addedBy = msg.from?.username ? `@${msg.from.username}` : String(senderId);
          const tpl =
            adminIntent.kind === "duck"
              ? buildDuckTemplateFromLottie(lottie, { variantName: adminIntent.name, addedBy })
              : buildPaletteTemplateFromLottie(lottie, { name: adminIntent.name, group: adminIntent.group, addedBy });
          const { template: saved } = await upsertGlobalTemplate(env, tpl, fetchImpl);
          const testUrl = buildMiniAppLink(miniAppBase, apiOrigin, adminIntent.kind === "duck" ? "UtyaDuck" : undefined);
          await sendMessage(
            env.BOT_TOKEN,
            chatId,
            formatTemplateSummaryHtml(saved),
            {
              inline_keyboard: [
                [btnPrimary("🎨 تست فوری در استودیو", { web_app: { url: testUrl } })],
                [btnDanger(`🗑 حذف «${saved.name}»`, { callback_data: `adm:del:${saved.id}`.slice(0, 64) })],
              ],
            },
            fetchImpl
          );
          return c.json({ ok: true, handled: "admin_template_added", template_id: saved.id, kind: adminIntent.kind });
        }
        if (adminIntent && !targetTgs) {
          await sendMessage(
            env.BOT_TOKEN,
            chatId,
            "👑 برای استخراج خودکار رنگ‌ها، روی یک <b>استیکر متحرک (.tgs)</b> یا فایل <code>.tgs</code> <b>Reply</b> کن و همین پیام رو بفرست.",
            undefined,
            fetchImpl
          );
          return c.json({ ok: true, handled: "admin_missing_sticker" });
        }
      }

      // Natural-language semantic TGS edit: reply to an animated sticker and describe one change.
      if (text && !text.startsWith("/") && msg.reply_to_message?.sticker?.is_animated) {
        if (inGroup) {
          const semanticSettings = await groupStore.getSettings(env, chatId, msg.chat.title, fetchImpl);
          if (!semanticSettings.enabled) return c.json({ ok: true, ignored: "group_disabled" });
          if (semanticSettings.adminsOnly &&
              msg.sender_chat?.id !== chatId && !(await isGroupAdmin(env, chatId, senderId))) {
            return c.json({ ok: true, ignored: "semantic_ai_admins_only" });
          }
        }
        const result = await handleSemanticStickerEdit({ chatId, threadId, msg, instruction: text });
        return c.json(result);
      }

      const startDeepMatch = text.match(/^\/start(?:@[A-Za-z0-9_]+)?\s+pack_([A-Za-z][A-Za-z0-9_]{2,63})$/i);
      const workspaceStart = /^\/start(?:@[A-Za-z0-9_]+)?\s+(studio|profile)$/i.exec(text);
      if (workspaceStart) {
        const workspace = await userStore.getWorkspace(env, senderId, fetchImpl);
        const screen = workspaceStart[1].toLowerCase() === "profile" ? buildUserProfileScreen(workspace, Boolean(env.GITHUB_TOKEN)) : buildUserStudioScreen(workspace, false, Boolean(env.GITHUB_TOKEN));
        await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl);
        return c.json({ ok: true, handled: "workspace_deep_link" });
      }
      if (/^\/help(\s|@|$)/i.test(text)) {
        const screen = buildHelpScreen(launchUrl);
        await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl);
        return c.json({ ok: true, handled: "help" });
      }

      if (/^\/start(\s|@|$)/i.test(text) && !startDeepMatch) {
        const [{ catalog }, { catalog: profCat }] = await Promise.all([
          readGlobalCatalog(env, fetchImpl).catch(() => ({
            catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
          })),
          packStore.readCatalog(env, fetchImpl, false),
        ]);
        const screen = buildHomeScreen({
          launchUrl,
          duckUrl,
          templateCount: catalog.templates.length,
          profileCount: profCat.profiles.length,
          isAdmin: senderIsAdmin,
        });
        await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl);
        return c.json({ ok: true, handled: "start" });
      }

      let detectedSetName: string | null = startDeepMatch ? startDeepMatch[1] : null;
      let singleFileId: string | null = null;
      let singleFileName = "sticker.tgs";
      const hasDirectTgsMessage = Boolean(extractTgsFileFromMessage(msg));

      if (msg.sticker) {
        if (!msg.sticker.is_animated) {
          await sendMessage(
            env.BOT_TOKEN,
            chatId,
            "این استیکر از نوع <b>متحرک وکتوری (.tgs)</b> نیست (تصویری یا ویدیویی است). لطفاً یک استیکر انیمیشنی تلگرام یا لینک پک متحرک بفرست.",
            { inline_keyboard: [[btnPrimary("🎨 باز کردن استودیو", { web_app: { url: launchUrl } })]] },
            fetchImpl,
            { replyToMessageId: msg.message_id }
          );
          return c.json({ ok: true, handled: "non_animated_sticker" });
        }
        if (msg.sticker.set_name) {
          detectedSetName = msg.sticker.set_name;
        } else if (msg.sticker.file_id) {
          singleFileId = msg.sticker.file_id;
          singleFileName = "sticker.tgs";
        }
      }

      if (!detectedSetName && !singleFileId && msg.document) {
        const docName = (msg.document.file_name || "").trim();
        const isTgsDoc =
          docName.toLowerCase().endsWith(".tgs") ||
          msg.document.mime_type === "application/x-tgsticker";
        if (isTgsDoc && msg.document.file_id) {
          singleFileId = msg.document.file_id;
          singleFileName = docName || "sticker.tgs";
        }
      }

      if (singleFileId && !detectedSetName) {
        const fileUrl = buildMiniAppLink(miniAppBase, apiOrigin, {
          fileId: singleFileId,
          fileName: singleFileName,
        });
        const singleOriginKey = resolveStickerOrigin(chatId, msg)?.originKey;
        await sendMessage(
          env.BOT_TOKEN,
          chatId,
          [
            `🎨 <b>فایل متحرک دریافت شد:</b> <code>${escapeHtml(singleFileName)}</code>`,
            "",
            "چی کارش کنم؟",
          ].join("\n") + sourceLink(singleFileId),
          buildStickerActionKeyboard({
            primaryLabel: "🎨 باز کردن این استیکر در استودیو",
            primaryUrl: fileUrl,
            hasInstantRecolor: true,
            originKey: singleOriginKey,
          }),
          fetchImpl,
          { replyToMessageId: msg.message_id }
        );
        return c.json({ ok: true, handled: "single_tgs_file", file_id: singleFileId });
      }

      const allEntities = [
        ...(Array.isArray(msg.entities) ? msg.entities : []),
        ...(Array.isArray(msg.caption_entities) ? msg.caption_entities : []),
      ];
      if (!detectedSetName && allEntities.length > 0) {
        const emojiIds = allEntities
          .filter((e) => e.type === "custom_emoji" && e.custom_emoji_id)
          .map((e) => e.custom_emoji_id as string);
        if (emojiIds.length > 0) {
          const stickers = await getCustomEmojiStickers(env.BOT_TOKEN, emojiIds, fetchImpl);
          const animated = stickers.find((s) => s.is_animated && s.set_name);
          if (animated?.set_name) {
            detectedSetName = animated.set_name;
          }
        }
      }

      if (!detectedSetName && text) {
        detectedSetName = extractPackNameFromText(text);
      }

      if (!detectedSetName) {
        await sendMessage(
          env.BOT_TOKEN,
          chatId,
          "برای شروع یک <b>استیکر متحرک</b> یا <b>لینک پک</b> بفرست، یا از منوی زیر وارد شو:",
          {
            inline_keyboard: [
              [btnPrimary("🎨 باز کردن TGS Color Studio", { web_app: { url: launchUrl } })],
              [
                btnGlass("🗂️ گالری قالب‌ها", { callback_data: "nav:ducks:all:0" }),
                btnGlass("🏠 منوی اصلی", { callback_data: "nav:home" }),
              ],
            ],
          },
          fetchImpl
        );
        return c.json({ ok: true, handled: "fallback" });
      }

      const pack = await getStickerSet(env.BOT_TOKEN, detectedSetName, fetchImpl);
      const animatedCount = (pack.stickers || []).filter((s) => s.is_animated).length;
      if (animatedCount === 0) {
        await sendMessage(
          env.BOT_TOKEN,
          chatId,
          `پک <b>${escapeHtml(pack.title)}</b> هیچ استیکر متحرک (.tgs) ندارد.`,
          undefined,
          fetchImpl
        );
        return c.json({ ok: true, handled: "empty_animated_pack" });
      }

      const packUrl = buildMiniAppLink(miniAppBase, apiOrigin, pack.name);
      const kindLabel = pack.sticker_type === "custom_emoji" ? "ایموجی کاستوم متحرک" : "استیکر متحرک";
      const packNameLow = pack.name.trim().toLowerCase();
      const pvOriginResolved = hasDirectTgsMessage ? resolveStickerOrigin(chatId, msg) : null;
      const pvOriginKey = pvOriginResolved?.originKey;
      const rawKnownProf = await packStore.findProfile(env, { setName: pack.name }, fetchImpl).catch(() => null);
      const knownProf = isPackForgotten(pack.name, pvOriginKey) ? null : rawKnownProf;
      let packQuickButtons: Array<{ label: string; callbackData: string }> = [];
      if (hasDirectTgsMessage) {
        const { catalog: tplCat } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
          catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
        }));
        const packTpls = tplCat.templates
          .map((t, idx) => ({ t, idx }))
          .filter(({ t }) => (resolveTemplatePack(t) || "").toLowerCase() === packNameLow);
        if (packTpls.length > 0) {
          packQuickButtons = packTpls.slice(0, 5).map(({ t, idx }) => {
            const pure = stripThemeCharacterPrefix(t.name, t.shortLabel);
            const rec = findCanonicalRecipeMatch(pure);
            const em = rec ? THEME_EMOJI_BY_SLUG[rec.slug] || "🎨" : "🎨";
            return {
              label: `${em} ${pure.slice(0, 14)}`,
              callbackData: `rc:tpl:${new TextEncoder().encode(t.id).length <= 57 ? t.id : idx}`,
            };
          });
        } else if (knownProf && pvOriginKey) {
          packQuickButtons = PACK_SPECIALIZED_RECIPES.slice(0, 5).map((rec) => ({
            label: `${THEME_EMOJI_BY_SLUG[rec.slug] || "🎨"} ${rec.shortLabel.slice(0, 14)}`,
            callbackData: `ai:tpl:${pvOriginKey}:${rec.slug}`.slice(0, 64),
          }));
        }
      }

      await sendMessage(
        env.BOT_TOKEN,
        chatId,
        [
          `📦 <b>${escapeHtml(pack.title)}</b>`,
          `تعداد: <b>${animatedCount}</b> ${kindLabel} (.tgs)`,
          ...(knownProf || packQuickButtons.length > 0
            ? ["🧠 <b>شناخته‌شده در مغز AI</b> · ۱۲ تم اختصاصی آماده است"]
            : hasDirectTgsMessage
              ? ["🧩 <i>این پک هنوز تحلیل نشده — دکمه «تحلیل با AI» را بزن تا ۱۲ تم اختصاصی‌اش ساخته شود.</i>"]
              : []),
          "",
          hasDirectTgsMessage
            ? "چی کارش کنم؟"
            : "برای رنگ کردن، پک را در استودیو باز کن:",
        ].join("\n") + (hasDirectTgsMessage && msg.sticker ? sourceLink(msg.sticker.file_id, msg.sticker.set_name) : ""),
        buildStickerActionKeyboard({
          primaryLabel: `🎨 رنگ‌آمیزی کل پک (${animatedCount})`,
          primaryUrl: packUrl,
          hasInstantRecolor: hasDirectTgsMessage,
          originKey: pvOriginKey,
          packQuickButtons,
          showAiLearnKey: !knownProf && packQuickButtons.length === 0 ? pvOriginKey : undefined,
          adminLearnSetName: senderIsAdmin ? pack.name : undefined,
        }),
        fetchImpl,
        hasDirectTgsMessage ? { replyToMessageId: msg.message_id } : undefined
      );
      return c.json({ ok: true, handled: "pack", set_name: pack.name, animated_count: animatedCount });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown webhook error";
      try {
        await sendMessage(
          env.BOT_TOKEN,
          chatId,
          `⚠️ انجام درخواست ناموفق بود: <code>${escapeHtml(message.slice(0, 200))}</code>`,
          undefined,
          fetchImpl,
          { replyToMessageId: msg.message_id, messageThreadId: threadId }
        );
      } catch {
        // Ignore secondary reply failures
      }
      return c.json({ ok: false, error: message }, 200);
    }
  });

  app.use("/api/public/*", async (c, next) => {
    const clientIp = (c.req.header("cf-connecting-ip") || c.req.header("x-forwarded-for") || "anon").split(",")[0].trim();
    const retryAfter = checkApiRateLimit(`pub:${clientIp}`);
    if (retryAfter > 0) {
      c.header("Retry-After", String(retryAfter));
      return c.json({ ok: false, error: "Too many requests" }, 429);
    }
    return next();
  });

  app.get("/api/public/templates", async (c) => {
    const env = getEnv(c);
    try {
      const { catalog } = await readGlobalCatalog(env, fetchImpl);
      c.header("Cache-Control", "public, max-age=30");
      return c.json({ ok: true, ...catalog });
    } catch (err) {
      return c.json(
        { ok: true, version: 1, updatedAt: Date.now(), templates: [], warning: err instanceof Error ? err.message : "Read fallback" },
        200
      );
    }
  });

  app.get("/api/public/profiles", async (c) => {
    const env = getEnv(c);
    try {
      const { catalog } = await packStore.readCatalog(env, fetchImpl, false);
      c.header("Cache-Control", "public, max-age=30");
      return c.json({ ok: true, ...catalog });
    } catch (err) {
      return c.json(
        { ok: true, version: 1, updatedAt: Date.now(), profiles: [], warning: err instanceof Error ? err.message : "Read fallback" },
        200
      );
    }
  });

  const isCronTickPath = (path: string, method: string): boolean =>
    (method === "GET" || method === "POST") && (path === "/api/publish-jobs/tick" || path === "/api/cron/publish-tick" || path === "/api/recolor/tick");

  app.use("/api/*", async (c, next) => {
    if (isCronTickPath(c.req.path, c.req.method)) {
      return next();
    }
    if (
      c.req.path === "/api/public/templates" ||
      c.req.path === "/api/public/profiles"
    ) {
      return next();
    }
    const env = getEnv(c);
    if (!env.BOT_TOKEN) {
      return c.json({ ok: false, error: "BOT_TOKEN is not configured" }, 500);
    }
    const initDataRaw = extractInitDataFromHeader(c.req.header("Authorization"));
    const configuredMaxAge = Number(env.INIT_DATA_MAX_AGE_SEC || "3600");
    const maxAgeSec = Number.isFinite(configuredMaxAge) && configuredMaxAge > 0
      ? Math.min(3600, Math.max(60, configuredMaxAge))
      : 3600;
    const verified = await verifyTelegramInitData(initDataRaw, env.BOT_TOKEN, { maxAgeSec });
    if (!verified) {
      return c.json({ ok: false, error: "Unauthorized: invalid or expired Telegram initData" }, 401);
    }
    const retryAfter = checkApiRateLimit(`uid:${verified.user.id}`);
    if (retryAfter > 0) {
      c.header("Retry-After", String(retryAfter));
      return c.json({ ok: false, error: "Too many requests" }, 429);
    }
    c.set("auth", verified);
    await next();
  });

  app.get("/api/pack/:name", async (c) => {
    const env = getEnv(c);
    const name = (c.req.param("name") || "").trim();
    if (!/^[A-Za-z][A-Za-z0-9_]{2,63}$/.test(name)) {
      return c.json({ ok: false, error: "Invalid sticker pack name" }, 400);
    }

    try {
      const pack = await getStickerSet(env.BOT_TOKEN, name, fetchImpl);
      const animated = (pack.stickers || [])
        .filter((s) => s.is_animated)
        .map((s) => ({
          file_id: s.file_id,
          file_unique_id: s.file_unique_id,
          emoji: s.emoji || "✨",
          emoji_list: [s.emoji || "✨"],
          is_animated: true,
        }));

      return c.json({
        ok: true,
        name: pack.name,
        title: pack.title,
        sticker_type: pack.sticker_type || "regular",
        total_count: pack.stickers?.length || 0,
        animated_count: animated.length,
        stickers: animated,
      });
    } catch (err) {
      const status: ContentfulStatusCode = err instanceof TelegramApiError && err.status >= 400 && err.status < 500 ? 404 : 502;
      return c.json({ ok: false, error: err instanceof Error ? err.message : "Failed to fetch pack" }, status);
    }
  });

  app.get("/api/file/:file_id", async (c) => {
    const env = getEnv(c);
    const fileId = (c.req.param("file_id") || "").trim();
    if (!/^[A-Za-z0-9_-]{12,180}$/.test(fileId)) {
      return c.json({ ok: false, error: "Invalid file_id" }, 400);
    }

    try {
      const meta = await getFileMeta(env.BOT_TOKEN, fileId, fetchImpl);
      if (!meta.file_path) {
        return c.json({ ok: false, error: "Telegram did not return a downloadable file_path" }, 404);
      }
      if (meta.file_path.includes("..")) {
        return c.json({ ok: false, error: "Unsafe file path" }, 400);
      }

      const upstream = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
      if (!upstream.ok || !upstream.body) {
        return c.json({ ok: false, error: `Upstream file fetch failed (${upstream.status})` }, 502);
      }

      const headers = new Headers();
      headers.set("Content-Type", "application/x-tgsticker");
      headers.set("Cache-Control", "private, max-age=600");
      headers.set("X-Content-Type-Options", "nosniff");
      const contentLen = upstream.headers.get("content-length");
      if (contentLen) headers.set("Content-Length", contentLen);

      const origin = resolveCorsOrigin(c.req.header("Origin"), env.ALLOWED_ORIGINS || "*");
      headers.set("Access-Control-Allow-Origin", origin);
      if (origin !== "*") headers.set("Vary", "Origin");

      return new Response(upstream.body, { status: 200, headers });
    } catch (err) {
      const status: ContentfulStatusCode = err instanceof TelegramApiError && err.status === 400 ? 404 : 502;
      return c.json({ ok: false, error: err instanceof Error ? err.message : "File proxy error" }, status);
    }
  });


  app.get("/api/me/avatar", async (c) => {
    const env = getEnv(c);
    const auth = c.get("auth");
    const userId = auth.user.id;
    try {
      const photos = await getUserProfilePhotos(env.BOT_TOKEN, userId, 1, fetchImpl);
      const firstSet = photos?.photos?.[0];
      if (!firstSet || firstSet.length === 0) {
        return c.body(null, 204);
      }
      // Pick best crisp medium photo (prefer ~160-320px for fast avatar loading)
      const sorted = [...firstSet].sort((a, b) => (a.width || 0) - (b.width || 0));
      const chosen = sorted.find((p) => (p.width || 0) >= 160) || sorted[sorted.length - 1];
      const meta = await getFileMeta(env.BOT_TOKEN, chosen.file_id, fetchImpl);
      if (!meta.file_path) {
        return c.body(null, 204);
      }
      const upstream = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
      if (!upstream.ok) {
        return c.body(null, 204);
      }
      const bytes = await upstream.arrayBuffer();
      const ct = upstream.headers.get("content-type") || "image/jpeg";
      return new Response(bytes, {
        status: 200,
        headers: {
          "Content-Type": ct,
          "Cache-Control": "private, max-age=3600",
          "X-Content-Type-Options": "nosniff",
          "Access-Control-Allow-Origin": resolveCorsOrigin(c.req.header("Origin"), env.ALLOWED_ORIGINS || DEFAULT_ORIGIN),
          Vary: "Origin",
        },
      });
    } catch {
      return c.body(null, 204);
    }
  });

  app.post("/api/publish", async (c) => {
    const env = getEnv(c);
    const auth = c.get("auth");
    const userId = auth.user.id;

    let fd: FormData;
    try {
      const body = await readRequestBodyLimited(c.req.raw, MAX_PUBLISH_REQUEST_BYTES);
      if (!body) return c.json({ ok: false, error: "Upload exceeds the 4 MB request limit" }, 413);
      fd = await new Response(toArrayBuffer(body), { headers: { "Content-Type": c.req.header("Content-Type") || "" } }).formData();
    } catch {
      return c.json({ ok: false, error: "Expected multipart/form-data payload" }, 400);
    }

    const titleRaw = String(fd.get("title") || "TGS Studio Pack").trim();
    const title = titleRaw.slice(0, 64) || "TGS Studio Pack";
    const stickerTypeRaw = String(fd.get("sticker_type") || "regular").trim();
    const stickerType: "regular" | "custom_emoji" =
      stickerTypeRaw === "custom_emoji" ? "custom_emoji" : "regular";
    const existingSetName = String(fd.get("set_name") || "").trim();
    const shouldNotify = String(fd.get("notify") || "") === "1";
    const reqDelayRaw = Number(fd.get("chunk_delay_ms") || 0);
    const effectivePaceMs =
      Number.isFinite(reqDelayRaw) && reqDelayRaw >= 100
        ? Math.min(3500, Math.round(reqDelayRaw))
        : floodPaceMs;

    const rawFiles = fd.getAll("files");
    const rawEmojis = fd.getAll("emojis").map((v) => String(v || "✨"));
    const maxAllowed = existingSetName ? MAX_FILES_PER_APPEND : MAX_FILES_PER_CREATE;
    if (rawFiles.length > maxAllowed) {
      return c.json({ ok: false, error: `Too many files: max ${maxAllowed} per request` }, 400);
    }

    const items: UploadStickerItem[] = [];
    let totalFileBytes = 0;
    for (let i = 0; i < rawFiles.length; i++) {
      const entry = rawFiles[i];
      if (typeof entry === "string" || !entry || typeof (entry as Blob).arrayBuffer !== "function") {
        continue;
      }
      const blob = entry as File;
      if (blob.size > 64 * 1024) {
        return c.json({ ok: false, error: `File #${i + 1} exceeds Telegram's 64 KB TGS limit` }, 400);
      }
      totalFileBytes += blob.size;
      if (totalFileBytes > MAX_PUBLISH_REQUEST_BYTES) {
        return c.json({ ok: false, error: "Combined sticker files exceed the upload limit" }, 413);
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const check = isValidTgsGzip(bytes);
      if (!check.ok) {
        return c.json(
          { ok: false, error: `File #${i + 1} (${blob.name || "sticker.tgs"}): ${check.reason}` },
          400
        );
      }
      items.push({
        bytes,
        fileName: blob.name || `sticker_${i + 1}.tgs`,
        emoji: rawEmojis[i] || "✨",
      });
    }

    if (items.length === 0) {
      return c.json({ ok: false, error: "At least one valid .tgs file is required in 'files'" }, 400);
    }
    if (items.length > maxAllowed) {
      return c.json(
        { ok: false, error: `Too many files in one chunk (max ${maxAllowed} per request)` },
        400
      );
    }

    let activeSetName = existingSetName;
    let addedSoFar = 0;
    let partial = false;
    const itemResults: Array<{ index: number; fileName: string; ok: boolean; error?: string; retry_after?: number }> = [];
    const publishStartedAt = Date.now();
    try {
      const botUsername = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl);
      let created = false;

      if (!activeSetName) {
        activeSetName = buildUniqueSetName(userId, title, botUsername);
        await createNewStickerSet(
          env.BOT_TOKEN,
          { userId, name: activeSetName, title, stickerType, items },
          fetchImpl
        );
        created = true;
        addedSoFar = items.length;
        for (let i = 0; i < items.length; i++) {
          itemResults.push({ index: i, fileName: items[i].fileName, ok: true });
        }
      } else {
        if (!isOwnedSetName(activeSetName, userId, botUsername)) {
          return c.json({ ok: false, error: "Forbidden: set_name is not owned by this user and bot" }, 403);
        }
        for (let i = 0; i < items.length; i++) {
          if (i > 0 && Date.now() - publishStartedAt >= PUBLISH_APPEND_BUDGET_MS) {
            partial = true;
            break;
          }
          if (i > 0) await paceFloodControl(effectivePaceMs);
          await addStickerToSet(env.BOT_TOKEN, { userId, name: activeSetName, item: items[i] }, fetchImpl);
          addedSoFar++;
          itemResults.push({ index: i, fileName: items[i].fileName, ok: true });
        }
      }

      const packUrl =
        stickerType === "custom_emoji"
          ? `${TME_BASE}/addemoji/${activeSetName}`
          : `${TME_BASE}/addstickers/${activeSetName}`;

      if (shouldNotify && !partial) {
        try {
          await sendMessage(
            env.BOT_TOKEN,
            userId,
            `🎉 <b>پک جدیدت آماده شد!</b>\n\n📦 <b>${escapeHtml(title)}</b>\n🔗 ${packUrl}`,
            {
              inline_keyboard: [[{ text: "➕ افزودن پک به تلگرام", url: packUrl }]],
            },
            fetchImpl
          );
        } catch {
          // Non-fatal if user hasn't started DM with the bot
        }
      }

      return c.json({
        ok: true,
        created,
        partial,
        set_name: activeSetName,
        url: packUrl,
        added: addedSoFar,
        remaining_in_chunk: Math.max(0, items.length - addedSoFar),
        item_results: itemResults,
        adaptive_delay_ms: effectivePaceMs,
      });
    } catch (err) {
      const isTgErr = err instanceof TelegramApiError;
      const status: ContentfulStatusCode = isTgErr && err.status >= 400 && err.status < 500 ? (err.status as ContentfulStatusCode) : 502;
      if (isTgErr && err.retryAfter) {
        c.header("Retry-After", String(err.retryAfter));
      }
      return c.json(
        {
          ok: false,
          error: err instanceof Error ? err.message : "Publish failed",
          retry_after: isTgErr ? err.retryAfter ?? null : null,
          set_name: activeSetName && (existingSetName || addedSoFar > 0) ? activeSetName : null,
          added_before_error: addedSoFar,
          item_results: [
            ...itemResults,
            ...(addedSoFar < items.length
              ? [{
                  index: addedSoFar,
                  fileName: items[addedSoFar]?.fileName || `sticker_${addedSoFar + 1}.tgs`,
                  ok: false,
                  error: err instanceof Error ? err.message : "Publish failed",
                  retry_after: isTgErr ? err.retryAfter ?? undefined : undefined,
                }]
              : []),
          ],
          adaptive_delay_ms: isTgErr && err.retryAfter ? Math.min(2000, Math.max(effectivePaceMs + 350, 900)) : effectivePaceMs,
        },
        status
      );
    }
  });


  app.post("/api/send-sticker", async (c) => {
    const env = getEnv(c);
    const auth = c.get("auth");
    const userId = auth.user.id;

    let fd: FormData;
    try {
      const body = await readRequestBodyLimited(c.req.raw, MAX_SINGLE_TGS_REQUEST_BYTES);
      if (!body) return c.json({ ok: false, error: "Upload exceeds the 96 KB request limit" }, 413);
      fd = await new Response(toArrayBuffer(body), { headers: { "Content-Type": c.req.header("Content-Type") || "" } }).formData();
    } catch {
      return c.json({ ok: false, error: "Expected multipart/form-data payload" }, 400);
    }

    const entry = fd.get("file");
    if (!entry || typeof entry === "string" || typeof (entry as Blob).arrayBuffer !== "function") {
      return c.json({ ok: false, error: "A valid .tgs file in 'file' is required" }, 400);
    }
    const blob = entry as File;
    if (blob.size > 64 * 1024) return c.json({ ok: false, error: "File exceeds Telegram's 64 KB TGS limit" }, 400);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const check = isValidTgsGzip(bytes);
    if (!check.ok) {
      return c.json({ ok: false, error: check.reason }, 400);
    }
    const fileName = String(fd.get("filename") || blob.name || "recolored.tgs").trim();

    try {
      await sendTgsDocument(
        env.BOT_TOKEN,
        {
          chatId: userId,
          bytes,
          fileName,
          caption: `✨ <b>استیکر رنگ‌آمیزی‌شده آماده است!</b>\n<code>${escapeHtml(fileName)}</code>`,
        },
        fetchImpl
      );
      return c.json({ ok: true, sent: true, filename: fileName });
    } catch (err) {
      const status: ContentfulStatusCode =
        err instanceof TelegramApiError && err.status >= 400 && err.status < 500
          ? (err.status as ContentfulStatusCode)
          : 502;
      return c.json({ ok: false, error: err instanceof Error ? err.message : "Failed to send sticker" }, status);
    }
  });

  const verifyCronSecret = (c: Context<{ Bindings: AppEnv; Variables: AppVariables }>, env: AppEnv): boolean => {
    const expected = (env.PUBLISH_CRON_SECRET || env.WEBHOOK_SECRET || "").trim();
    if (!expected) return false;
    const authorization = (c.req.header("Authorization") || "").trim();
    const bearer = /^Bearer\s+(.+)$/i.exec(authorization)?.[1] || "";
    const provided = (c.req.header("X-Cron-Secret") || bearer || c.req.query("secret") || "").trim();
    return timingSafeEqualStr(provided, expected);
  };

  app.post("/api/publish-jobs", async (c) => {
    const env = getEnv(c);
    const auth = c.get("auth");
    const userId = auth.user.id;
    const idempotencyKey = (c.req.header("Idempotency-Key") || "").trim().slice(0, 80) || undefined;

    let body: {
      title?: string;
      stickerType?: "regular" | "custom_emoji";
      items?: Array<{
        sourceFileId?: string;
        emoji?: string;
        recolor?: PublishJobItem["recolor"];
      }>;
    };
    try {
      const raw = await readRequestBodyLimited(c.req.raw, MAX_PUBLISH_JOBS_REQUEST_BYTES);
      if (!raw) return c.json({ ok: false, error: "Publish job request exceeds the 1 MB limit" }, 413);
      body = JSON.parse(new TextDecoder().decode(raw)) as typeof body;
    } catch {
      return c.json({ ok: false, error: "Invalid JSON payload" }, 400);
    }

    const title = String(body.title || "TGS Studio Pack").trim().slice(0, 64) || "TGS Studio Pack";
    const stickerType: "regular" | "custom_emoji" =
      body.stickerType === "custom_emoji" ? "custom_emoji" : "regular";
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 120) {
      return c.json({ ok: false, error: "items must contain between 1 and 120 entries" }, 400);
    }

    const items: PublishJobItem[] = [];
    for (let i = 0; i < rawItems.length; i++) {
      const raw = rawItems[i];
      const sourceFileId = String(raw?.sourceFileId || "").trim();
      if (!/^[A-Za-z0-9_-]{12,180}$/.test(sourceFileId)) {
        return c.json({ ok: false, error: `Invalid sourceFileId at index ${i}` }, 400);
      }
      items.push({
        index: i,
        sourceFileId,
        emoji: sanitizeEmoji(raw?.emoji),
        recolor: {
          mode: raw?.recolor?.mode || "random",
          query: raw?.recolor?.query ? String(raw.recolor.query).slice(0, 64) : undefined,
          profileSetName: raw?.recolor?.profileSetName
            ? String(raw.recolor.profileSetName).slice(0, 64)
            : undefined,
          fx: raw?.recolor?.fx,
        },
        status: "pending",
        attempts: 0,
      });
    }

    const botUsername = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(
      () => env.BOT_USERNAME || "bot"
    );
    const now = Date.now();
    const jobId = `job_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const setName = buildUniqueSetName(userId, title, botUsername);

    const job: PublishJob = {
      id: jobId,
      userId,
      chatId: userId,
      idempotencyKey,
      title,
      stickerType,
      setName,
      createdOnTelegram: false,
      status: "queued",
      cursor: 0,
      total: items.length,
      items,
      nextRunAt: now,
      floodCount: 0,
      attemptCount: 0,
      maxAttempts: 6,
      createdAt: now,
      updatedAt: now,
    };

    let enqueue: Awaited<ReturnType<typeof publishJobStore.enqueueJob>>;
    try {
      enqueue = await publishJobStore.enqueueJob(env, job, fetchImpl);
    } catch {
      return c.json({ ok: false, error: "Publish queue storage is temporarily unavailable; the job was not accepted" }, 503);
    }
    if (!enqueue.persisted) {
      return c.json({ ok: false, error: "Publish queue storage is not configured; the job was not accepted" }, 503);
    }
    const savedJob = enqueue.job;

    return c.json(
      {
        ok: true,
        persisted: true,
        deduplicated: enqueue.deduplicated,
        jobId: savedJob.id,
        status: savedJob.status,
        setName: savedJob.setName,
        total: savedJob.total,
        cursor: savedJob.cursor,
        nextRunAt: savedJob.nextRunAt,
        pollUrl: `/api/publish-jobs/${savedJob.id}`,
      },
      enqueue.deduplicated ? 200 : 202
    );
  });

  app.get("/api/publish-jobs/:id{job_[a-z0-9_]+}", async (c) => {
    const env = getEnv(c);
    const auth = c.get("auth");
    const jobId = (c.req.param("id") || "").trim();
    if (!jobId) {
      return c.json({ ok: false, error: "Missing job id" }, 400);
    }

    const job = await publishJobStore.getJob(env, jobId, fetchImpl);
    if (!job) {
      return c.json({ ok: false, error: "Publish job not found" }, 404);
    }
    if (job.userId !== auth.user.id && !isAdminUser(env, auth.user.id)) {
      return c.json({ ok: false, error: "Forbidden" }, 403);
    }

    return c.json({
      ok: true,
      job: {
        id: job.id,
        status: job.status,
        title: job.title,
        stickerType: job.stickerType,
        setName: job.setName,
        createdOnTelegram: job.createdOnTelegram,
        cursor: job.cursor,
        total: job.total,
        nextRunAt: job.nextRunAt,
        floodCount: job.floodCount,
        attemptCount: job.attemptCount,
        packUrl: job.packUrl || null,
        lastError: job.lastError || null,
        updatedAt: job.updatedAt,
      },
    });
  });

  const handlePublishJobsTick = async (c: Context<{ Bindings: AppEnv; Variables: AppVariables }>) => {
    const env = getEnv(c);
    if (!verifyCronSecret(c, env)) {
      return c.json({ ok: false, error: "Forbidden: invalid cron secret" }, 403);
    }
    void kickPackTick(env, new URL(c.req.url).origin).catch(() => undefined);

    const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
      catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
    }));

    const summary = await runPublishQueueWorker(
      env,
      publishJobStore,
      async (lottie, item, setName) => {
        const profile = await packStore
          .findProfile(env, { setName: item.recolor.profileSetName || setName }, fetchImpl)
          .catch(() => null);
        if (item.recolor.mode === "hex" && item.recolor.query) {
          return recolorLottieWithHex(lottie, item.recolor.query, profile).lottie;
        }
        if (item.recolor.mode === "rainbow") {
          return makeRainbowLottie(lottie, profile?.parts, item.recolor.fx || {}).lottie;
        }
        const matched = item.recolor.query ? findBestTemplateMatch(catalog.templates, item.recolor.query) : null;
        if (matched) {
          return recolorLottieWithTemplate(lottie, matched, profile).lottie;
        }
        return recolorLottieRandom(lottie, undefined, profile).lottie;
      },
      { fetchImpl, maxJobsPerTick: 2, appendBatchSize: 10, preparationConcurrency: 6, stepBudgetMs: 22_000 }
    );

    return c.json({ ok: true, summary });
  };

  // Vercel Schedules sends GET by default for this configured route.
  app.post("/api/recolor/tick", async (c) => {
    const env = getEnv(c);
    if (!verifyCronSecret(c, env)) {
      return c.json({ ok: false, error: "Forbidden: invalid cron secret" }, 403);
    }
    if (!env.BOT_TOKEN) return c.json({ ok: false }, 503);
    const deps = {
      env,
      fetchImpl,
      partsFor: async (setName?: string) => (setName ? (await packStore.findProfile(env, { setName }, fetchImpl).catch(() => null))?.parts || [] : []),
    };
    const packs = await runPackTick(deps);
    const challenge = await tickChallenges(deps).catch(() => ({ pending: false }));
    return c.json({ ok: true, pending: packs.pending || challenge.pending });
  });

  app.get("/api/publish-jobs/tick", handlePublishJobsTick);
  app.post("/api/publish-jobs/tick", handlePublishJobsTick);


  app.get("/api/admin/status", (c) => {
    const env = getEnv(c);
    const auth = c.get("auth");
    return c.json({
      ok: true,
      user_id: auth.user.id,
      is_admin: isAdminUser(env, auth.user.id),
      storage_configured: Boolean(env.GITHUB_TOKEN),
    });
  });

  app.post("/api/admin/templates", async (c) => {
    const env = getEnv(c);
    const auth = c.get("auth");
    if (!isAdminUser(env, auth.user.id)) {
      return c.json({ ok: false, error: "Forbidden: admin privileges required" }, 403);
    }

    let body: Partial<GlobalTemplate>;
    try {
      const raw = await readRequestBodyLimited(c.req.raw, MAX_ADMIN_TEMPLATE_BYTES);
      if (!raw) return c.json({ ok: false, error: "Template request exceeds the 256 KB limit" }, 413);
      body = JSON.parse(new TextDecoder().decode(raw)) as Partial<GlobalTemplate>;
    } catch {
      return c.json({ ok: false, error: "Invalid JSON body" }, 400);
    }

    const name = String(body.name || "").trim().slice(0, 60);
    const group = String(body.group || "⭐ منتخب ادمین").trim().slice(0, 48);
    if (!name) {
      return c.json({ ok: false, error: "Template name is required" }, 400);
    }

    const mappings = Array.isArray(body.mappings)
      ? body.mappings
          .filter((m) => m && isValidHex(m.source) && isValidHex(m.target))
          .slice(0, 32)
          .map((m, idx) => ({
            id: String(m.id || `m_${idx + 1}`),
            source: normalizeHex(m.source),
            target: normalizeHex(m.target),
            tolerance: Math.max(1, Math.min(35, Number(m.tolerance ?? 3) || 3)),
            enabled: m.enabled !== false,
            label: String(m.label || "").slice(0, 48),
          }))
      : [];
    const palette = Array.isArray(body.palette)
      ? body.palette.filter((h) => isValidHex(h)).slice(0, 12).map((h) => normalizeHex(h))
      : [];

    if (!mappings.length && !palette.length) {
      return c.json({ ok: false, error: "Template must include at least one color mapping or palette color" }, 400);
    }

    const mode = body.mode === "exact" || body.mode === "palette" || body.mode === "hybrid"
      ? body.mode
      : mappings.length > 0
        ? "exact"
        : "palette";

    const id =
      typeof body.id === "string" && /^cpt_global_[A-Za-z0-9_-]{3,60}$/.test(body.id)
        ? body.id
        : `cpt_global_web_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    const tpl: GlobalTemplate = {
      id,
      name,
      shortLabel: body.shortLabel ? String(body.shortLabel).trim().slice(0, 20) : undefined,
      group,
      description: String(body.description || `قالب جهانی ${group}`).trim().slice(0, 180),
      mode,
      defaultTolerance: Math.max(1, Math.min(35, Number(body.defaultTolerance ?? (mode === "exact" ? 3 : 12)))),
      targetPack: typeof body.targetPack === "string" && body.targetPack.trim() ? body.targetPack.trim() : body.previewType === "utya_duck" ? "UtyaDuck" : undefined,
      previewType: body.previewType === "utya_duck" ? "utya_duck" : body.previewType === "pack_custom" ? "pack_custom" : undefined,
      previewColors: body.previewType === "utya_duck" && body.previewColors ? body.previewColors : undefined,
      mappings,
      palette,
      adjustments: body.adjustments ? { hue: Number(body.adjustments.hue ?? 0) || 0, saturation: Number(body.adjustments.saturation ?? body.adjustments.sat ?? 0) || 0, lightness: Number(body.adjustments.lightness ?? body.adjustments.light ?? 0) || 0, contrast: Number(body.adjustments.contrast ?? 0) || 0, grayscale: Boolean(body.adjustments.grayscale), invert: Boolean(body.adjustments.invert) } : { hue: 0, saturation: 0, lightness: 0, contrast: 0, grayscale: false, invert: false },
      isGlobal: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      addedBy: auth.user.username ? `@${auth.user.username}` : String(auth.user.id),
    };

    try {
      const { template, catalog } = await upsertGlobalTemplate(env, tpl, fetchImpl);
      return c.json({ ok: true, template, total: catalog.templates.length });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : "Save failed" }, 502);
    }
  });

  app.delete("/api/admin/templates/:id", async (c) => {
    const env = getEnv(c);
    const auth = c.get("auth");
    if (!isAdminUser(env, auth.user.id)) {
      return c.json({ ok: false, error: "Forbidden: admin privileges required" }, 403);
    }
    const id = (c.req.param("id") || "").trim();
    if (!id) return c.json({ ok: false, error: "Missing template id" }, 400);

    try {
      const { removed, catalog } = await deleteGlobalTemplate(env, id, fetchImpl);
      if (!removed) return c.json({ ok: false, error: "Template not found" }, 404);
      return c.json({ ok: true, deleted_id: id, total: catalog.templates.length });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : "Delete failed" }, 502);
    }
  });


  app.post("/api/admin/vision-analyze", async (c) => {
    const env = getEnv(c);
    const auth = c.get("auth");
    if (!isAdminUser(env, auth.user.id)) {
      return c.json({ ok: false, error: "Forbidden: admin only" }, 403);
    }

    let body: {
      setName?: string;
      title?: string;
      icon?: string;
      imageBase64?: string;
      mimeType?: string;
      isIsolatedColorMap?: boolean;
      autoSaveAndGenerate?: boolean;
      parts?: Array<{ hex: string; fillCount?: number; strokeCount?: number; coverage?: number }>;
    };
    try {
      const raw = await readRequestBodyLimited(c.req.raw, MAX_VISION_REQUEST_BYTES);
      if (!raw) return c.json({ ok: false, error: "Vision request exceeds the 1.6 MB limit" }, 413);
      body = JSON.parse(new TextDecoder().decode(raw)) as typeof body;
    } catch {
      return c.json({ ok: false, error: "Invalid JSON body" }, 400);
    }

    const rawB64 = String(body.imageBase64 || "").replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "").trim();
    if (rawB64.length < 40) {
      return c.json({ ok: false, error: "Missing imageBase64" }, 400);
    }
    const rawParts = Array.isArray(body.parts) ? body.parts.filter((p) => p && isValidHex(p.hex)).slice(0, 12) : [];
    if (rawParts.length === 0) {
      return c.json({ ok: false, error: "Missing sticker HEX parts" }, 400);
    }

    const setName = String(body.setName || "custom_pack").trim().replace(/[^A-Za-z0-9_]/g, "_").slice(0, 64) || "custom_pack";
    const title = String(body.title || setName).trim().slice(0, 48);
    const seedProfile: PackProfile = {
      id: `pack_${setName.toLowerCase()}`,
      setName,
      title,
      icon: String(body.icon || "✨").slice(0, 4),
      sampleCount: 1,
      preserveProps: true,
      fingerprint: rawParts.slice(0, 4).map((p) => normalizeHex(p.hex)),
      parts: rawParts.map((p) => ({
        hex: normalizeHex(p.hex),
        role: "protected",
        coverage: Number(p.coverage ?? 1) || 1,
        fillCount: Number(p.fillCount ?? 1) || 1,
        strokeCount: Number(p.strokeCount ?? 0) || 0,
      })),
      learnedBy: auth.user.username ? `@${auth.user.username}` : String(auth.user.id),
      updatedAt: Date.now(),
    };

    const vRes = await analyzePackWithVision({
      env,
      profile: seedProfile,
      images: [{ mimeType: body.mimeType || "image/png", base64: rawB64 }],
      isIsolatedColorMap: body.isIsolatedColorMap !== false,
      fetchImpl,
    });

    if (!vRes.ok) {
      return c.json({ ok: false, reason: vRes.reason, error: vRes.error || "Vision analysis failed" }, vRes.reason === "missing_key" ? 503 : 502);
    }

    let savedProfile = vRes.profile;
    let generatedCount = 0;
    if (body.autoSaveAndGenerate) {
      try {
        const { profile: saved } = await packStore.upsertProfile(env, vRes.profile, fetchImpl);
        unmarkPackForgotten(saved.setName);
        savedProfile = saved;
        const addedBy = auth.user.username ? `@${auth.user.username}` : String(auth.user.id);
        const specialized = generateSpecializedTemplatesForPack(saved, addedBy);
        const { saved: savedTpls } = await upsertGlobalTemplatesBatch(
          env,
          specialized,
          `feat(vision): auto-learn "${saved.setName}" via Vision Color Map & generate ${specialized.length} specialized templates`,
          fetchImpl
        );
        generatedCount = savedTpls.length;
      } catch (err) {
        return c.json(
          { ok: false, error: err instanceof Error ? err.message : "Failed to save analyzed profile" },
          502
        );
      }
    }

    return c.json({
      ok: true,
      profile: savedProfile,
      generated_count: generatedCount,
      model: vRes.model,
    });
  });

  return app;
}

export const app = createApp();