import { Hono } from "hono";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppEnv, GlobalTemplate, TelegramInlineKeyboardMarkup, TelegramMessage, TelegramUpdate, VerifiedInitData } from "./types.js";
import { extractInitDataFromHeader, verifyTelegramInitData } from "./telegram-auth.js";
import {
  buildDuckTemplateFromLottie,
  buildPaletteTemplateFromLottie,
  compressLottieToTgs,
  decompressTgsToLottie,
  isValidHex,
  normalizeHex,
  parseAdminTemplateIntent,
  recolorLottieRandom,
  recolorLottieWithHex,
  recolorLottieWithTemplate,
} from "./tgs-analyzer.js";
import {
  ADMIN_BOT_COMMANDS,
  DEFAULT_BOT_COMMANDS,
  GROUP_BOT_COMMANDS,
  QUICK_RECOLOR_PRESETS,
  buildAdminConfirmDeleteScreen,
  buildAdminHomeScreen,
  buildAdminListScreen,
  buildDuckGalleryScreen,
  buildGroupWelcomeScreen,
  buildHelpScreen,
  buildHomeScreen,
  buildQuickPacksScreen,
  buildRecoloredStickerKeyboard,
  buildStickerActionKeyboard,
  buildTemplateDetailScreen,
  btnDanger,
  btnGlass,
  btnPrimary,
  btnSuccess,
  type GalleryCategory,
} from "./bot-ui.js";
import {
  deleteGlobalTemplate,
  isAdminUser,
  readGlobalCatalog,
  upsertGlobalTemplate,
} from "./global-store.js";
import {
  addStickerToSet,
  answerCallbackQuery,
  answerInlineQuery,
  buildUniqueSetName,
  createNewStickerSet,
  deleteMessage,
  escapeHtml,
  extractPackNameFromText,
  fetchTelegramFileStream,
  getCustomEmojiStickers,
  getFileMeta,
  getUserProfilePhotos,
  getStickerSet,
  isOwnedSetName,
  isValidTgsGzip,
  paceFloodControl,
  resolveBotUsername,
  getTelegramWebhookInfo,
  editMessageText,
  sendChatAction,
  sendMessage,
  sendSticker,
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
const MAX_FILES_PER_REQUEST = 10;

type AppVariables = {
  auth: VerifiedInitData;
};

export interface CreateAppOptions {
  fetchImpl?: FetchLike;
  floodPaceMs?: number;
  groupCooldownMs?: number;
}

function getEnv(c: Context<{ Bindings: AppEnv; Variables: AppVariables }>): AppEnv {
  const bindings = (c.env || {}) as Partial<AppEnv>;
  const procEnv = (typeof process !== "undefined" && process.env ? process.env : {}) as Partial<AppEnv>;
  return {
    BOT_TOKEN: bindings.BOT_TOKEN || procEnv.BOT_TOKEN || "",
    BOT_USERNAME: bindings.BOT_USERNAME || procEnv.BOT_USERNAME || "",
    WEBHOOK_SECRET: bindings.WEBHOOK_SECRET || procEnv.WEBHOOK_SECRET || "",
    MINI_APP_URL: bindings.MINI_APP_URL || procEnv.MINI_APP_URL || DEFAULT_MINI_APP_URL,
    PUBLIC_API_URL: bindings.PUBLIC_API_URL || procEnv.PUBLIC_API_URL || "",
    ALLOWED_ORIGINS: bindings.ALLOWED_ORIGINS || procEnv.ALLOWED_ORIGINS || DEFAULT_ORIGIN,
    INIT_DATA_MAX_AGE_SEC: bindings.INIT_DATA_MAX_AGE_SEC || procEnv.INIT_DATA_MAX_AGE_SEC || "86400",
    ADMIN_IDS: bindings.ADMIN_IDS || procEnv.ADMIN_IDS || "",
    GITHUB_TOKEN: bindings.GITHUB_TOKEN || procEnv.GITHUB_TOKEN || "",
    GITHUB_REPO: bindings.GITHUB_REPO || procEnv.GITHUB_REPO || "undeadtalaei/TGS-Color-Studio",
    GITHUB_BRANCH: bindings.GITHUB_BRANCH || procEnv.GITHUB_BRANCH || "main",
  };
}

function resolveCorsOrigin(requestOrigin: string | undefined, allowedRaw: string): string {
  const list = allowedRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.includes("*")) return "*";
  if (requestOrigin && list.includes(requestOrigin)) return requestOrigin;
  if (requestOrigin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(requestOrigin)) {
    return requestOrigin;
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
  url.searchParams.set("v", "4.13.2");
  return url.toString();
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
  const floodPaceMs = options.floodPaceMs ?? 420;
  const groupCooldownMs = options.groupCooldownMs ?? 6000;
  const groupCooldownMap = new Map<string, number>();

  const app = new Hono<{ Bindings: AppEnv; Variables: AppVariables }>();

  app.use("*", async (c, next) => {
    const env = getEnv(c);
    const origin = resolveCorsOrigin(c.req.header("Origin"), env.ALLOWED_ORIGINS || "*");
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    c.header("Access-Control-Allow-Headers", "Authorization, Content-Type");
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
      version: "2.1.0",
      mini_app_url: env.MINI_APP_URL,
      configured: Boolean(env.BOT_TOKEN),
    });
  });

  app.get("/health", (c) => {
    const env = getEnv(c);
    return c.json({
      ok: true,
      service: "tgs-color-studio-bot",
      configured: Boolean(env.BOT_TOKEN),
      timestamp: new Date().toISOString(),
    });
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
    if (!provided || provided !== env.WEBHOOK_SECRET) {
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
        await setMyCommands(env.BOT_TOKEN, DEFAULT_BOT_COMMANDS, { type: "all_private_chats" }, fetchImpl);
        await setMyCommands(env.BOT_TOKEN, GROUP_BOT_COMMANDS, { type: "all_group_chats" }, fetchImpl);
        const adminIds = (env.ADMIN_IDS || "")
          .split(",")
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isFinite(n) && n > 0);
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

    if (env.WEBHOOK_SECRET) {
      const providedSecret = c.req.header("X-Telegram-Bot-Api-Secret-Token") || "";
      if (providedSecret !== env.WEBHOOK_SECRET) {
        return c.json({ ok: false, error: "Forbidden: invalid webhook secret" }, 403);
      }
    }

    let update: TelegramUpdate;
    try {
      update = (await c.req.json()) as TelegramUpdate;
    } catch {
      return c.json({ ok: false, error: "Invalid JSON update" }, 400);
    }

    const reqOrigin = new URL(c.req.url).origin;
    const apiOrigin = (env.PUBLIC_API_URL || reqOrigin).replace(/\/+$/, "");
    const miniAppBase = env.MINI_APP_URL || DEFAULT_MINI_APP_URL;

    const botVersion = "2.1.0";
    const isGroupChat = (chat?: { type?: string }): boolean =>
      chat?.type === "group" || chat?.type === "supergroup";

    const getBotDeepLink = async (startPayload?: string): Promise<string> => {
      const uname = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl).catch(
        () => (env.BOT_USERNAME || "").replace(/^@/, "")
      );
      if (!uname) return buildMiniAppLink(miniAppBase, apiOrigin);
      return startPayload ? `${TME_BASE}/${uname}?start=${encodeURIComponent(startPayload)}` : `${TME_BASE}/${uname}`;
    };

    const checkGroupCooldown = (chatIdKey: number, userIdKey: number): number => {
      if (groupCooldownMs <= 0) return 0;
      const key = `${chatIdKey}:${userIdKey}`;
      const now = Date.now();
      const until = groupCooldownMap.get(key) || 0;
      if (until > now) return Math.ceil((until - now) / 1000);
      groupCooldownMap.set(key, now + groupCooldownMs);
      if (groupCooldownMap.size > 2000) {
        for (const [k, v] of groupCooldownMap) {
          if (v <= now) groupCooldownMap.delete(k);
        }
      }
      return 0;
    };

    if (update.my_chat_member) {
      const mcm = update.my_chat_member;
      const oldSt = mcm.old_chat_member?.status;
      const newSt = mcm.new_chat_member?.status;
      const joined =
        isGroupChat(mcm.chat) &&
        (oldSt === "left" || oldSt === "kicked") &&
        (newSt === "member" || newSt === "administrator");
      if (joined) {
        try {
          const deepLink = await getBotDeepLink();
          const welcome = buildGroupWelcomeScreen(deepLink);
          await sendMessage(env.BOT_TOKEN, mcm.chat.id, welcome.text, welcome.replyMarkup, fetchImpl);
          return c.json({ ok: true, handled: "group_welcome", chat_id: mcm.chat.id });
        } catch {
          return c.json({ ok: true, handled: "group_welcome_skipped" });
        }
      }
      return c.json({ ok: true, handled: "my_chat_member_ignored" });
    }

    const sendOrEdit = async (
      chatIdTarget: number,
      messageIdTarget: number | undefined,
      screen: { text: string; replyMarkup: TelegramInlineKeyboardMarkup | Record<string, unknown> }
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
        await sendMessage(env.BOT_TOKEN, chatIdTarget, screen.text, screen.replyMarkup, fetchImpl);
      }
    };

    if (update.inline_query?.id) {
      const iq = update.inline_query;
      const q = (iq.query || "").trim();
      try {
        const botUsername = await resolveBotUsername(env.BOT_TOKEN, env.BOT_USERNAME, fetchImpl);
        const results: Array<Record<string, unknown>> = [];
        const parsedPack = q ? extractPackNameFromText(q) : null;
        if (parsedPack) {
          const deepLink = `${TME_BASE}/${botUsername}?start=pack_${encodeURIComponent(parsedPack)}`;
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
          const pc = tpl.previewColors;
          const colorLine = pc
            ? `بدنه: <code>${escapeHtml(pc.body)}</code> • دورخط: <code>${escapeHtml(pc.stroke)}</code>`
            : `${tpl.mappings.length} نگاشت رنگی دقیق`;
          results.push({
            type: "article",
            id: `tpl_${tpl.id}`.slice(0, 64),
            title: `🦆 ${tpl.name}`,
            description: (tpl.description || tpl.group).slice(0, 120),
            input_message_content: {
              message_text: [
                `🎨 <b>قالب آماده: ${escapeHtml(tpl.name)}</b>`,
                `<i>${escapeHtml(tpl.description || tpl.group)}</i>`,
                colorLine,
                "",
                "دکمه پایین را بزن تا پک اردک مستقیم در استودیو باز شود:",
              ].join("\n"),
              parse_mode: "HTML",
            },
            reply_markup: {
              inline_keyboard: [
                [btnPrimary("🎨 اعمال روی پک اردک", { url: `${TME_BASE}/${botUsername}?start=pack_UtyaDuck` })],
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
              [btnSuccess("🦆 شروع سریع با پک اردک", { url: `${TME_BASE}/${botUsername}?start=pack_UtyaDuck` })],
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

    if (update.callback_query?.id) {
      const cq = update.callback_query;
      const data = String(cq.data || "");
      const fromId = cq.from?.id;
      const chatIdCb = cq.message?.chat?.id || fromId;
      const msgIdCb = cq.message?.message_id;
      const threadIdCb = cq.message?.message_thread_id;
      const cbIsGroup = isGroupChat(cq.message?.chat);
      const cbIsAdmin = isAdminUser(env, fromId);
      const launchUrl = buildMiniAppLink(miniAppBase, apiOrigin);
      const duckUrl = buildMiniAppLink(miniAppBase, apiOrigin, "UtyaDuck");

      try {
        if (data === "nav:noop") {
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          return c.json({ ok: true, handled: "nav_noop" });
        }

        if (data === "nav:close") {
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          if (msgIdCb) {
            await deleteMessage(env.BOT_TOKEN, chatIdCb, msgIdCb, fetchImpl);
          }
          return c.json({ ok: true, handled: "nav_close" });
        }

        if (data === "nav:home") {
          const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
            catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
          }));
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          const screen = buildHomeScreen({
            launchUrl,
            duckUrl,
            templateCount: catalog.templates.length,
            isAdmin: cbIsAdmin,
          });
          await sendOrEdit(chatIdCb, msgIdCb, screen);
          return c.json({ ok: true, handled: "nav_home" });
        }

        if (data === "nav:help") {
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          const groupDeepLink = cbIsGroup ? await getBotDeepLink() : undefined;
          await sendOrEdit(chatIdCb, msgIdCb, buildHelpScreen(launchUrl, { isGroup: cbIsGroup, groupDeepLink }));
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
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          const groupDuckLink = cbIsGroup ? await getBotDeepLink("pack_UtyaDuck") : undefined;
          const screen = buildDuckGalleryScreen({
            allTemplates: catalog.templates,
            cat,
            page,
            duckUrl,
            isGroup: cbIsGroup,
            groupDuckLink,
          });
          await sendOrEdit(chatIdCb, msgIdCb, screen);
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
          await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
          const groupDuckLink = cbIsGroup ? await getBotDeepLink("pack_UtyaDuck") : undefined;
          await sendOrEdit(
            chatIdCb,
            msgIdCb,
            buildTemplateDetailScreen({ template: tpl, duckUrl, backCat, backPage, isGroup: cbIsGroup, groupDuckLink })
          );
          return c.json({ ok: true, handled: "nav_tpl", template_id: tpl.id });
        }

        if (data.startsWith("rc:")) {
          if (cbIsGroup) {
            const waitSec = checkGroupCooldown(chatIdCb, fromId);
            if (waitSec > 0) {
              await answerCallbackQuery(
                env.BOT_TOKEN,
                { callbackQueryId: cq.id, text: `⏳ لطفاً ${waitSec} ثانیه صبر کن (ضداسپم گروه)` },
                fetchImpl
              );
              return c.json({ ok: true, handled: "group_cooldown", wait_sec: waitSec });
            }
          }
          const presetKey = data.slice(3).trim();
          const sourceMsg = cq.message?.reply_to_message || cq.message;
          const targetTgs = extractTgsFileFromMessage(sourceMsg);
          if (!targetTgs) {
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

          await answerCallbackQuery(
            env.BOT_TOKEN,
            { callbackQueryId: cq.id, text: "⚡ در حال رنگ‌آمیزی فوری استیکر..." },
            fetchImpl
          );
          await sendChatAction(env.BOT_TOKEN, chatIdCb, "choose_sticker", fetchImpl, threadIdCb);

          const meta = await getFileMeta(env.BOT_TOKEN, targetTgs.fileId, fetchImpl);
          if (!meta.file_path) throw new Error("فایل استیکر از تلگرام دریافت نشد");
          const upstream = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
          if (!upstream.ok) throw new Error(`خطای دانلود فایل (${upstream.status})`);
          const rawBytes = new Uint8Array(await upstream.arrayBuffer());
          const lottie = await decompressTgsToLottie(rawBytes);

          let outLottie: Record<string, unknown>;
          let labelUsed = "تصادفی";

          if (presetKey === "random") {
            const res = recolorLottieRandom(lottie);
            outLottie = res.lottie;
            labelUsed = `تصادفی (${res.hueShift}°)`;
          } else {
            const preset = QUICK_RECOLOR_PRESETS.find((p) => p.key === presetKey);
            if (!preset) {
              throw new Error("قالب رنگ فوری نامعتبر است");
            }
            const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
              catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
            }));
            const liveMatch =
              catalog.templates.find((t) => preset.matchIds.includes(t.id)) ||
              catalog.templates.find((t) =>
                preset.matchKeywords.some((kw) => t.name.includes(kw) || (t.shortLabel || "").includes(kw))
              ) ||
              preset.fallback;
            const res = recolorLottieWithTemplate(lottie, liveMatch);
            outLottie = res.lottie;
            labelUsed = liveMatch.name;
          }

          const outBytes = await compressLottieToTgs(outLottie);
          const studioUrl = buildMiniAppLink(miniAppBase, apiOrigin, {
            fileId: targetTgs.fileId,
            fileName: targetTgs.fileName,
          });
          const replyId = cq.message?.reply_to_message?.message_id || cq.message?.message_id;
          const emoji = sourceMsg?.sticker?.emoji || "✨";

          const groupDeepLink = cbIsGroup
            ? await getBotDeepLink(sourceMsg?.sticker?.set_name ? `pack_${sourceMsg.sticker.set_name}` : undefined)
            : undefined;
          await sendSticker(
            env.BOT_TOKEN,
            {
              chatId: chatIdCb,
              bytes: outBytes,
              emoji,
              replyToMessageId: replyId,
              messageThreadId: threadIdCb,
              replyMarkup: buildRecoloredStickerKeyboard(studioUrl, { isGroup: cbIsGroup, groupDeepLink }),
            },
            fetchImpl
          );
          return c.json({ ok: true, handled: "instant_recolor", preset: presetKey, label: labelUsed, bytes: outBytes.byteLength });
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
            const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
              catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
            }));
            await answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id }, fetchImpl);
            await sendOrEdit(
              chatIdCb,
              msgIdCb,
              buildAdminHomeScreen({
                templateCount: catalog.templates.length,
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
            const absIdx = Number(parts[2] ?? -1);
            const backPage = Math.max(0, Number(parts[3] || 0) || 0);
            const { catalog } = await readGlobalCatalog(env, fetchImpl);
            const target = absIdx >= 0 && absIdx < catalog.templates.length ? catalog.templates[absIdx] : null;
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
        await answerCallbackQuery(
          env.BOT_TOKEN,
          { callbackQueryId: cq.id, text: err instanceof Error ? err.message.slice(0, 180) : "خطا", showAlert: true },
          fetchImpl
        );
        return c.json({ ok: false, error: err instanceof Error ? err.message : "Callback error" }, 200);
      }
    }

    const msg = update.message;
    if (!msg || !msg.chat?.id) {
      return c.json({ ok: true, ignored: true });
    }

    const chatId = msg.chat.id;

    try {
      const text = (msg.text || msg.caption || "").trim();
      const senderId = msg.from?.id || chatId;
      const senderIsAdmin = isAdminUser(env, senderId);
      const inGroup = isGroupChat(msg.chat);
      const threadId = msg.message_thread_id;
      const launchUrl = buildMiniAppLink(miniAppBase, apiOrigin);
      const duckUrl = buildMiniAppLink(miniAppBase, apiOrigin, "UtyaDuck");

      if (inGroup) {
        const cmdColorMatch = text.match(/^\/c(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]+))?$/i);
        const cmdRandomMatch = text.match(/^\/(r|random)(?:@[A-Za-z0-9_]+)?(?:\s|$)/i);
        const cmdPackMatch = text.match(/^\/pack(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]+))?$/i);
        const cmdDuckMatch = text.match(/^\/(duck|tpls|templates)(?:@[A-Za-z0-9_]+)?(?:\s|$)/i);
        const cmdHelpMatch = text.match(/^\/(help|start)(?:@[A-Za-z0-9_]+)?(?:\s|$)/i);

        if (!cmdColorMatch && !cmdRandomMatch && !cmdPackMatch && !cmdDuckMatch && !cmdHelpMatch) {
          return c.json({ ok: true, handled: "ignored_group_message" });
        }

        if (cmdHelpMatch) {
          const deepLink = await getBotDeepLink();
          const screen = buildHelpScreen(launchUrl, { isGroup: true, groupDeepLink: deepLink });
          await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl, {
            replyToMessageId: msg.message_id,
            messageThreadId: threadId,
          });
          return c.json({ ok: true, handled: "group_help" });
        }

        if (cmdDuckMatch) {
          const [{ catalog }, groupDuckLink] = await Promise.all([
            readGlobalCatalog(env, fetchImpl).catch(() => ({
              catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
            })),
            getBotDeepLink("pack_UtyaDuck"),
          ]);
          const screen = buildDuckGalleryScreen({
            allTemplates: catalog.templates,
            cat: "all",
            page: 0,
            duckUrl,
            isGroup: true,
            groupDuckLink,
          });
          await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl, {
            replyToMessageId: msg.message_id,
            messageThreadId: threadId,
          });
          return c.json({ ok: true, handled: "group_duck_gallery", count: catalog.templates.length });
        }

        if (cmdPackMatch) {
          const arg = (cmdPackMatch[1] || "").trim();
          const setName =
            msg.reply_to_message?.sticker?.set_name ||
            (arg ? extractPackNameFromText(arg) : null);
          if (!setName) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              "📦 برای بررسی و رنگ‌آمیزی یک پک، روی یک <b>استیکر متحرک</b> ریپلای کن و بزن <code>/pack</code> یا بنویس: <code>/pack UtyaDuck</code>",
              { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "group_pack_usage" });
          }
          const pack = await getStickerSet(env.BOT_TOKEN, setName, fetchImpl);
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
          const deepLink = await getBotDeepLink(`pack_${pack.name}`);
          const kindLabel = pack.sticker_type === "custom_emoji" ? "ایموجی کاستوم متحرک" : "استیکر متحرک";
          await sendMessage(
            env.BOT_TOKEN,
            chatId,
            `📦 <b>${escapeHtml(pack.title)}</b>\nتعداد: <b>${animatedCount}</b> ${kindLabel} (.tgs)`,
            {
              inline_keyboard: [
                [btnPrimary(`🎨 رنگ‌آمیزی کل پک (${animatedCount})`, { url: deepLink })],
                [btnGlass("✖️ بستن", { callback_data: "nav:close" })],
              ],
            },
            fetchImpl,
            { replyToMessageId: msg.message_id, messageThreadId: threadId }
          );
          return c.json({ ok: true, handled: "group_pack", set_name: pack.name, animated_count: animatedCount });
        }

        const targetTgs = extractTgsFileFromMessage(msg.reply_to_message) || extractTgsFileFromMessage(msg);
        if (!targetTgs) {
          await sendMessage(
            env.BOT_TOKEN,
            chatId,
            "🎨 برای تغییر رنگ فوری، روی یک <b>استیکر متحرک (.tgs)</b> ریپلای کن و بنویس:\n<code>/c آبسیدین</code> یا <code>/c #FF2E63</code> یا <code>/r</code>",
            { inline_keyboard: [[btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
            fetchImpl,
            { replyToMessageId: msg.message_id, messageThreadId: threadId }
          );
          return c.json({ ok: true, handled: "group_recolor_usage" });
        }

        const waitSec = checkGroupCooldown(chatId, senderId);
        if (waitSec > 0) {
          return c.json({ ok: true, handled: "group_cooldown", wait_sec: waitSec });
        }

        await sendChatAction(env.BOT_TOKEN, chatId, "choose_sticker", fetchImpl, threadId);
        const meta = await getFileMeta(env.BOT_TOKEN, targetTgs.fileId, fetchImpl);
        if (!meta.file_path) throw new Error("فایل استیکر از تلگرام دریافت نشد");
        const upstream = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
        if (!upstream.ok) throw new Error(`خطای دانلود فایل (${upstream.status})`);
        const rawBytes = new Uint8Array(await upstream.arrayBuffer());
        const lottie = await decompressTgsToLottie(rawBytes);

        let outLottie: Record<string, unknown>;
        let modeUsed = "random";
        const queryArg = (cmdColorMatch?.[1] || "").trim();

        if (cmdRandomMatch || !queryArg) {
          const res = recolorLottieRandom(lottie);
          outLottie = res.lottie;
          modeUsed = `random_${res.hueShift}`;
        } else if (isValidHex(queryArg)) {
          const res = recolorLottieWithHex(lottie, queryArg);
          outLottie = res.lottie;
          modeUsed = `hex_${res.targetHex}`;
        } else {
          const qLower = queryArg.toLowerCase();
          const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
            catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
          }));
          const foundTpl =
            catalog.templates.find((t) =>
              `${t.name} ${t.shortLabel || ""} ${t.id}`.toLowerCase().includes(qLower)
            ) ||
            QUICK_RECOLOR_PRESETS.find((p) =>
              p.key === qLower || p.matchKeywords.some((kw) => kw.toLowerCase().includes(qLower) || qLower.includes(kw.toLowerCase()))
            )?.fallback;

          if (!foundTpl) {
            await sendMessage(
              env.BOT_TOKEN,
              chatId,
              `قالبی با نام «<b>${escapeHtml(queryArg)}</b>» پیدا نشد.\nمی‌تونی کد رنگ مثل <code>/c #FF2E63</code> بدی یا با <code>/duck</code> لیست ۵۵ قالب را ببینی.`,
              { inline_keyboard: [[btnGlass("🗂️ گالری قالب‌ها", { callback_data: "nav:ducks:all:0" }), btnGlass("✖️ بستن", { callback_data: "nav:close" })]] },
              fetchImpl,
              { replyToMessageId: msg.message_id, messageThreadId: threadId }
            );
            return c.json({ ok: true, handled: "group_template_not_found", query: queryArg });
          }
          const res = recolorLottieWithTemplate(lottie, foundTpl);
          outLottie = res.lottie;
          modeUsed = `tpl_${foundTpl.id}`;
        }

        const outBytes = await compressLottieToTgs(outLottie);
        const sourceSticker = msg.reply_to_message?.sticker || msg.sticker;
        const groupDeepLink = await getBotDeepLink(
          sourceSticker?.set_name ? `pack_${sourceSticker.set_name}` : undefined
        );
        const replyTargetId = msg.reply_to_message?.message_id || msg.message_id;

        await sendSticker(
          env.BOT_TOKEN,
          {
            chatId,
            bytes: outBytes,
            emoji: sourceSticker?.emoji || "✨",
            replyToMessageId: replyTargetId,
            messageThreadId: threadId,
            replyMarkup: buildRecoloredStickerKeyboard(groupDeepLink, { isGroup: true, groupDeepLink }),
          },
          fetchImpl
        );
        return c.json({ ok: true, handled: "group_instant_recolor", mode: modeUsed, bytes: outBytes.byteLength });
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
        const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
          catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
        }));
        const screen = buildAdminHomeScreen({
          templateCount: catalog.templates.length,
          hasGithubToken: Boolean(env.GITHUB_TOKEN),
          launchUrl,
          botVersion,
        });
        await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl);
        return c.json({ ok: true, handled: "admin_panel" });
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

      const startDeepMatch = text.match(/^\/start(?:@[A-Za-z0-9_]+)?\s+pack_([A-Za-z][A-Za-z0-9_]{2,63})$/i);
      if (/^\/help(\s|@|$)/i.test(text)) {
        const screen = buildHelpScreen(launchUrl);
        await sendMessage(env.BOT_TOKEN, chatId, screen.text, screen.replyMarkup, fetchImpl);
        return c.json({ ok: true, handled: "help" });
      }

      if (/^\/start(\s|@|$)/i.test(text) && !startDeepMatch) {
        const { catalog } = await readGlobalCatalog(env, fetchImpl).catch(() => ({
          catalog: { version: 1, updatedAt: 0, templates: [] as GlobalTemplate[] },
        }));
        const screen = buildHomeScreen({
          launchUrl,
          duckUrl,
          templateCount: catalog.templates.length,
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
        await sendMessage(
          env.BOT_TOKEN,
          chatId,
          [
            `🎨 <b>فایل متحرک دریافت شد:</b> <code>${escapeHtml(singleFileName)}</code>`,
            "",
            "می‌تونی همین‌جا با <b>یک لمس فوری</b> رنگش کنی یا روی بوم استودیو بازش کنی:",
          ].join("\n"),
          buildStickerActionKeyboard({
            primaryLabel: "🎨 باز کردن این استیکر در استودیو",
            primaryUrl: fileUrl,
            hasInstantRecolor: true,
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

      await sendMessage(
        env.BOT_TOKEN,
        chatId,
        [
          `📦 <b>${escapeHtml(pack.title)}</b>`,
          `تعداد: <b>${animatedCount}</b> ${kindLabel} (.tgs)`,
          "",
          hasDirectTgsMessage
            ? "می‌تونی همین استیکر را <b>فوری داخل چت</b> رنگ کنی یا کل پک را یکجا در استودیو بسازی:"
            : "دکمه پایین را بزن تا کل پک مستقیم در استودیو باز شود و رنگ‌آمیزی کنی:",
          ...(senderIsAdmin
            ? ["", "👑 <i>ادمین: برای افزودن رنگ این استیکر به قالب‌های جهانی روی استیکر Reply کن:</i> <code>/addduck سفید</code>"]
            : []),
        ].join("\n"),
        buildStickerActionKeyboard({
          primaryLabel: `🎨 رنگ‌آمیزی کل پک (${animatedCount})`,
          primaryUrl: packUrl,
          hasInstantRecolor: hasDirectTgsMessage,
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
          `خطا در خواندن پک از تلگرام: <code>${escapeHtml(message)}</code>`,
          undefined,
          fetchImpl
        );
      } catch {
        // Ignore secondary reply failures
      }
      return c.json({ ok: false, error: message }, 200);
    }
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

  app.use("/api/*", async (c, next) => {
    if (c.req.path === "/api/public/templates") return next();
    const env = getEnv(c);
    if (!env.BOT_TOKEN) {
      return c.json({ ok: false, error: "BOT_TOKEN is not configured" }, 500);
    }
    const initDataRaw = extractInitDataFromHeader(c.req.header("Authorization"));
    const maxAgeSec = Math.max(60, Number(env.INIT_DATA_MAX_AGE_SEC || "86400") || 86400);
    const verified = await verifyTelegramInitData(initDataRaw, env.BOT_TOKEN, { maxAgeSec });
    if (!verified) {
      return c.json({ ok: false, error: "Unauthorized: invalid or expired Telegram initData" }, 401);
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
      const bytes = await upstream.arrayBuffer();
      const ct = upstream.headers.get("content-type") || "image/jpeg";
      return new Response(bytes, {
        status: 200,
        headers: {
          "Content-Type": ct,
          "Cache-Control": "private, max-age=3600",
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
      fd = await c.req.formData();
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
        ? Math.min(2500, Math.round(reqDelayRaw))
        : floodPaceMs;

    const rawFiles = fd.getAll("files");
    const rawEmojis = fd.getAll("emojis").map((v) => String(v || "✨"));

    const items: UploadStickerItem[] = [];
    for (let i = 0; i < rawFiles.length; i++) {
      const entry = rawFiles[i];
      if (typeof entry === "string" || !entry || typeof (entry as Blob).arrayBuffer !== "function") {
        continue;
      }
      const blob = entry as File;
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
    if (items.length > MAX_FILES_PER_REQUEST) {
      return c.json(
        { ok: false, error: `Too many files in one chunk (max ${MAX_FILES_PER_REQUEST} per request)` },
        400
      );
    }

    let activeSetName = existingSetName;
    let addedSoFar = 0;
    const itemResults: Array<{ index: number; fileName: string; ok: boolean; error?: string; retry_after?: number }> = [];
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

      if (shouldNotify) {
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
        set_name: activeSetName,
        url: packUrl,
        added: addedSoFar,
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
      fd = await c.req.formData();
    } catch {
      return c.json({ ok: false, error: "Expected multipart/form-data payload" }, 400);
    }

    const entry = fd.get("file");
    if (!entry || typeof entry === "string" || typeof (entry as Blob).arrayBuffer !== "function") {
      return c.json({ ok: false, error: "A valid .tgs file in 'file' is required" }, 400);
    }
    const blob = entry as File;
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
      body = (await c.req.json()) as Partial<GlobalTemplate>;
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
      previewType: body.previewType === "utya_duck" ? "utya_duck" : undefined,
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

  return app;
}

export const app = createApp();
