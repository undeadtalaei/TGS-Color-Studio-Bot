import type { TelegramBotCommand, TelegramChatMember, TelegramInlineKeyboardMarkup, TelegramMessage, TelegramSticker, TelegramStickerSet } from "./types.js";
import { withTimeoutSignal } from "./store-utils.js";

const TG_API_BASE = "https://api.telegram.org";
const TG_API_TIMEOUT_MS = 25_000;
const TG_FILE_TIMEOUT_MS = 20_000;
const IDEMPOTENT_METHODS = new Set([
  "getMe",
  "getStickerSet",
  "getCustomEmojiStickers",
  "getFile",
  "getWebhookInfo",
  "getUserProfilePhotos",
  "getChatMember",
  "setWebhook",
  "setMyCommands",
  "setChatMenuButton",
]);
const botUsernameCache = new Map<string, string>();

export class TelegramApiError extends Error {
  status: number;
  errorCode?: number;
  retryAfter?: number;

  constructor(message: string, status: number, errorCode?: number, retryAfter?: number) {
    super(message);
    this.name = "TelegramApiError";
    this.status = status;
    this.errorCode = errorCode;
    this.retryAfter = retryAfter;
  }
}

export type FetchLike = typeof fetch;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface TelegramCallOptions {
  maxRetryAfterSec?: number;
  timeoutMs?: number;
}

export async function callTelegramApi<T>(
  botToken: string,
  method: string,
  payload?: Record<string, unknown> | FormData,
  fetchImpl: FetchLike = fetch,
  maxRetries = 3,
  callOpts?: TelegramCallOptions
): Promise<T> {
  const url = `${TG_API_BASE}/bot${botToken}/${method}`;
  const timeoutMs = callOpts?.timeoutMs ?? TG_API_TIMEOUT_MS;
  const maxRetryAfterSec = callOpts?.maxRetryAfterSec ?? 12;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const init: RequestInit = { method: "POST", signal: withTimeoutSignal(timeoutMs) };
    if (payload instanceof FormData) {
      init.body = payload;
    } else if (payload) {
      init.headers = { "Content-Type": "application/json" };
      init.body = JSON.stringify(payload);
    }

    let res: Response;
    try {
      res = await fetchImpl(url, init);
    } catch (err) {
      if (IDEMPOTENT_METHODS.has(method) && attempt < Math.min(1, maxRetries)) {
        await sleep(300 * (attempt + 1));
        continue;
      }
      throw err;
    }
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: T;
      description?: string;
      error_code?: number;
      parameters?: { retry_after?: number };
    } | null;

    if (res.ok && json?.ok) {
      return json.result as T;
    }

    const retryAfter =
      json?.parameters?.retry_after ??
      (() => {
        const m = String(json?.description || "").match(/retry after\s+(\d+)/i);
        return m ? Number(m[1]) : undefined;
      })();
    if (
      (res.status === 429 || json?.error_code === 429) &&
      retryAfter &&
      retryAfter <= maxRetryAfterSec &&
      attempt < maxRetries
    ) {
      const waitMs = Math.min(maxRetryAfterSec * 1000 + 250, Math.max(500, retryAfter * 1000 + 250));
      await sleep(waitMs);
      continue;
    }
    if (IDEMPOTENT_METHODS.has(method) && (res.status === 502 || res.status === 503 || res.status === 504) && attempt < Math.min(1, maxRetries)) {
      await sleep(300 * (attempt + 1));
      continue;
    }

    throw new TelegramApiError(
      json?.description || `Telegram API error (${method}: HTTP ${res.status})`,
      res.status || 502,
      json?.error_code,
      retryAfter
    );
  }

  throw new TelegramApiError(`Telegram API flood retry exhausted (${method})`, 429, 429);
}

export async function resolveBotUsername(
  botToken: string,
  configured?: string,
  fetchImpl: FetchLike = fetch
): Promise<string> {
  const cleanConfigured = (configured || "").trim().replace(/^@/, "");
  if (cleanConfigured) return cleanConfigured;

  const cached = botUsernameCache.get(botToken);
  if (cached) return cached;

  const me = await callTelegramApi<{ username?: string }>(botToken, "getMe", undefined, fetchImpl);
  const username = (me?.username || "").trim();
  if (!username) {
    throw new TelegramApiError("Unable to resolve bot username from getMe", 500);
  }
  botUsernameCache.set(botToken, username);
  return username;
}

export async function getStickerSet(
  botToken: string,
  name: string,
  fetchImpl: FetchLike = fetch
): Promise<TelegramStickerSet> {
  return callTelegramApi<TelegramStickerSet>(botToken, "getStickerSet", { name }, fetchImpl);
}

export async function getCustomEmojiStickers(
  botToken: string,
  customEmojiIds: string[],
  fetchImpl: FetchLike = fetch
): Promise<TelegramSticker[]> {
  return callTelegramApi<TelegramSticker[]>(
    botToken,
    "getCustomEmojiStickers",
    { custom_emoji_ids: customEmojiIds.slice(0, 20) },
    fetchImpl
  );
}

export async function getFileMeta(
  botToken: string,
  fileId: string,
  fetchImpl: FetchLike = fetch
): Promise<{ file_id: string; file_path?: string; file_size?: number }> {
  return callTelegramApi<{ file_id: string; file_path?: string; file_size?: number }>(
    botToken,
    "getFile",
    { file_id: fileId },
    fetchImpl
  );
}

export async function fetchTelegramFileStream(
  botToken: string,
  filePath: string,
  fetchImpl: FetchLike = fetch
): Promise<Response> {
  const cleanPath = filePath.replace(/^\/+/, "");
  const url = `${TG_API_BASE}/file/bot${botToken}/${cleanPath}`;
  return fetchImpl(url, { method: "GET", signal: withTimeoutSignal(TG_FILE_TIMEOUT_MS) });
}

export async function sendMessage(
  botToken: string,
  chatId: number,
  text: string,
  replyMarkup?: TelegramInlineKeyboardMarkup | Record<string, unknown>,
  fetchImpl: FetchLike = fetch,
  options?: { replyToMessageId?: number; messageThreadId?: number }
): Promise<TelegramMessage | null> {
  const body: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (replyMarkup) body.reply_markup = replyMarkup;
  if (options?.messageThreadId) body.message_thread_id = options.messageThreadId;
  if (options?.replyToMessageId) {
    body.reply_parameters = { message_id: options.replyToMessageId, allow_sending_without_reply: true };
  }
  const res = await callTelegramApi<TelegramMessage | boolean>(botToken, "sendMessage", body, fetchImpl);
  return res && typeof res === "object" && "message_id" in res ? res : null;
}

export async function editMessageText(
  botToken: string,
  params: {
    chatId: number;
    messageId: number;
    text: string;
    replyMarkup?: TelegramInlineKeyboardMarkup | Record<string, unknown>;
  },
  fetchImpl: FetchLike = fetch
): Promise<boolean> {
  const body: Record<string, unknown> = {
    chat_id: params.chatId,
    message_id: params.messageId,
    text: params.text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (params.replyMarkup) body.reply_markup = params.replyMarkup;
  try {
    await callTelegramApi(botToken, "editMessageText", body, fetchImpl);
    return true;
  } catch (err) {
    // Ignore harmless Telegram "message is not modified" error on repeated clicks
    if (err instanceof TelegramApiError && /message is not modified/i.test(err.message)) {
      return true;
    }
    throw err;
  }
}

export async function sendChatAction(
  botToken: string,
  chatId: number,
  action: "typing" | "choose_sticker" | "upload_document",
  fetchImpl: FetchLike = fetch,
  messageThreadId?: number
): Promise<void> {
  try {
    const body: Record<string, unknown> = { chat_id: chatId, action };
    if (messageThreadId) body.message_thread_id = messageThreadId;
    await callTelegramApi(botToken, "sendChatAction", body, fetchImpl);
  } catch {
    // Non-fatal visual status hint
  }
}

export async function deleteMessage(
  botToken: string,
  chatId: number,
  messageId: number,
  fetchImpl: FetchLike = fetch
): Promise<boolean> {
  try {
    await callTelegramApi<boolean>(
      botToken,
      "deleteMessage",
      { chat_id: chatId, message_id: messageId },
      fetchImpl
    );
    return true;
  } catch {
    return false;
  }
}

export async function sendStickerByFileId(botToken: string, params: { chatId: number; fileId: string; emoji?: string; replyToMessageId?: number; messageThreadId?: number }, fetchImpl: FetchLike = fetch): Promise<TelegramMessage | null> {
  const body: Record<string, unknown> = { chat_id: params.chatId, sticker: params.fileId, emoji: sanitizeEmoji(params.emoji || "✨") };
  if (params.messageThreadId) body.message_thread_id = params.messageThreadId;
  if (params.replyToMessageId) body.reply_parameters = { message_id: params.replyToMessageId, allow_sending_without_reply: true };
  const result = await callTelegramApi<TelegramMessage | boolean>(botToken, "sendSticker", body, fetchImpl);
  return result && typeof result === "object" && "message_id" in result ? result : null;
}

export async function sendSticker(  botToken: string,
  params: {
    chatId: number;
    bytes: Uint8Array;
    emoji?: string;
    replyToMessageId?: number;
    messageThreadId?: number;
    replyMarkup?: TelegramInlineKeyboardMarkup | Record<string, unknown>;
  },
  fetchImpl: FetchLike = fetch
): Promise<TelegramMessage | null> {
  const fd = new FormData();
  fd.append("chat_id", String(params.chatId));
  if (params.messageThreadId) fd.append("message_thread_id", String(params.messageThreadId));
  const blob = new Blob([params.bytes as BlobPart], { type: "application/x-tgsticker" });
  fd.append("sticker", blob, "recolored.tgs");
  if (params.emoji) fd.append("emoji", sanitizeEmoji(params.emoji));
  if (params.replyToMessageId) {
    fd.append(
      "reply_parameters",
      JSON.stringify({ message_id: params.replyToMessageId, allow_sending_without_reply: true })
    );
  }
  if (params.replyMarkup) {
    fd.append("reply_markup", JSON.stringify(params.replyMarkup));
  }
  const res = await callTelegramApi<TelegramMessage | boolean>(botToken, "sendSticker", fd, fetchImpl);
  return res && typeof res === "object" && "message_id" in res ? res : null;
}

export async function setMyCommands(
  botToken: string,
  commands: TelegramBotCommand[],
  scope?: Record<string, unknown>,
  fetchImpl: FetchLike = fetch
): Promise<boolean> {
  const body: Record<string, unknown> = { commands };
  if (scope) body.scope = scope;
  return callTelegramApi<boolean>(botToken, "setMyCommands", body, fetchImpl);
}

export interface UploadStickerItem {
  bytes?: Uint8Array;
  fileId?: string;
  fileName: string;
  emoji: string;
  format?: "static" | "animated" | "video";
}

export async function createNewStickerSet(
  botToken: string,
  params: {
    userId: number;
    name: string;
    title: string;
    stickerType: "regular" | "custom_emoji";
    items: UploadStickerItem[];
  },
  fetchImpl: FetchLike = fetch
): Promise<boolean> {
  const fd = new FormData();
  fd.append("user_id", String(params.userId));
  fd.append("name", params.name);
  fd.append("title", params.title.slice(0, 64));
  fd.append("sticker_type", params.stickerType);

  const stickersMeta = params.items.map((item, idx) => {
    const field = `f${idx}`;
    let stickerRef = item.fileId || "";
    if (!stickerRef && item.bytes) {
      const mime = item.format === "video" ? "video/webm" : item.format === "static" ? "image/webp" : "application/x-tgsticker";
      const blob = new Blob([item.bytes as BlobPart], { type: mime });
      fd.append(field, blob, item.fileName || `sticker_${idx + 1}.${item.format === "video" ? "webm" : item.format === "static" ? "webp" : "tgs"}`);
      stickerRef = `attach://${field}`;
    }
    if (!stickerRef) throw new Error("Sticker upload requires fileId or bytes");
    return { sticker: stickerRef, format: item.format || "animated", emoji_list: [sanitizeEmoji(item.emoji)] };
  });

  fd.append("stickers", JSON.stringify(stickersMeta));
  // Up to 50 stickers can be uploaded in one call; give Telegram ample time and fast-fail long 429s to client.
  return callTelegramApi<boolean>(botToken, "createNewStickerSet", fd, fetchImpl, 1, {
    maxRetryAfterSec: 4,
    timeoutMs: 45_000,
  });
}

export async function addStickerToSet(
  botToken: string,
  params: {
    userId: number;
    name: string;
    item: UploadStickerItem;
  },
  fetchImpl: FetchLike = fetch
): Promise<boolean> {
  const fd = new FormData();
  fd.append("user_id", String(params.userId));
  fd.append("name", params.name);

  let stickerRef = params.item.fileId || "";
  if (!stickerRef && params.item.bytes) {
    const mime = params.item.format === "video" ? "video/webm" : params.item.format === "static" ? "image/webp" : "application/x-tgsticker";
    const blob = new Blob([params.item.bytes as BlobPart], { type: mime });
    fd.append("sticker_file", blob, params.item.fileName || (params.item.format === "video" ? "sticker.webm" : params.item.format === "static" ? "sticker.webp" : "sticker.tgs"));
    stickerRef = "attach://sticker_file";
  }
  if (!stickerRef) throw new Error("Sticker upload requires fileId or bytes");
  fd.append("sticker", JSON.stringify({ sticker: stickerRef, format: params.item.format || "animated", emoji_list: [sanitizeEmoji(params.item.emoji)] }));

  // Fast-fail FloodWait (>4s) so /api/publish returns partial progress + retry_after immediately instead of timing out.
  return callTelegramApi<boolean>(botToken, "addStickerToSet", fd, fetchImpl, 1, {
    maxRetryAfterSec: 4,
    timeoutMs: 18_000,
  });
}

export async function deleteStickerFromSet(
  botToken: string,
  stickerFileId: string,
  fetchImpl: FetchLike = fetch
): Promise<boolean> {
  if (!stickerFileId.trim()) throw new Error("Sticker file_id is required");
  return callTelegramApi<boolean>(botToken, "deleteStickerFromSet", { sticker: stickerFileId }, fetchImpl, 1, { timeoutMs: 18_000 });
}

export function sanitizeEmoji(raw: string | undefined): string {
  const trimmed = (raw || "").trim();
  return trimmed.length > 0 && trimmed.length <= 16 ? trimmed : "✨";
}

export function isValidTgsGzip(bytes: Uint8Array, maxBytes = 64 * 1024): { ok: boolean; reason?: string } {
  if (!bytes || bytes.byteLength < 10) {
    return { ok: false, reason: "Empty or truncated .tgs file" };
  }
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    return { ok: false, reason: "Invalid .tgs header (expected gzip 0x1F 0x8B)" };
  }
  if (bytes.byteLength > maxBytes) {
    return { ok: false, reason: `File exceeds Telegram 64KB limit (${bytes.byteLength} bytes)` };
  }
  return { ok: true };
}

export function buildUniqueSetName(userId: number, title: string, botUsername: string): string {
  const cleanBot = botUsername.trim().replace(/^@/, "");
  const suffix = `_by_${cleanBot}`;
  const prefix = `u${userId}_`;

  const randBytes = new Uint8Array(3);
  crypto.getRandomValues(randBytes);
  const randHex = Array.from(randBytes, (b) => b.toString(16).padStart(2, "0")).join("");

  const rawSlug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const baseSlug = rawSlug || "tgs";

  const maxHeadLen = Math.max(1, 64 - suffix.length);
  const maxSlugLen = Math.max(0, maxHeadLen - prefix.length - randHex.length - 1);
  const slug = maxSlugLen > 0 ? baseSlug.slice(0, maxSlugLen).replace(/_+$/, "") : "";

  let head = (slug ? `${prefix}${slug}_${randHex}` : `${prefix}${randHex}`).replace(/__+/g, "_");
  if (!/^[a-zA-Z]/.test(head)) {
    head = `s_${head}`;
  }
  if (head.length > maxHeadLen) {
    head = head.slice(0, maxHeadLen).replace(/_+$/, "") || "s";
  }
  return `${head}${suffix}`;
}

export function isOwnedSetName(setName: string, userId: number, botUsername: string): boolean {
  const cleanBot = botUsername.trim().replace(/^@/, "").toLowerCase();
  const lower = setName.trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{3,63}$/.test(lower)) return false;
  if (!lower.endsWith(`_by_${cleanBot}`)) return false;
  return lower.startsWith(`u${userId}_`);
}

export function extractPackNameFromText(text: string): string | null {
  const trimmed = (text || "").trim();
  if (!trimmed) return null;

  const linkMatch = trimmed.match(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/(?:addstickers|addemoji)\/([A-Za-z0-9_]{3,64})/i);
  if (linkMatch) return linkMatch[1];

  if (/^[A-Za-z][A-Za-z0-9_]{3,63}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function paceFloodControl(ms = 180): Promise<void> {
  if (ms > 0) await sleep(ms);
}


export async function setTelegramWebhook(
  botToken: string,
  params: { url: string; secretToken?: string },
  fetchImpl: FetchLike = fetch
): Promise<boolean> {
  const body: Record<string, unknown> = {
    url: params.url,
    allowed_updates: ["message", "inline_query", "callback_query", "my_chat_member"],
    drop_pending_updates: true,
  };
  if (params.secretToken) body.secret_token = params.secretToken;
  return callTelegramApi<boolean>(botToken, "setWebhook", body, fetchImpl);
}

export async function setTelegramMenuButton(
  botToken: string,
  params: { text: string; url: string },
  fetchImpl: FetchLike = fetch
): Promise<boolean> {
  return callTelegramApi<boolean>(
    botToken,
    "setChatMenuButton",
    {
      menu_button: {
        type: "web_app",
        text: params.text,
        web_app: { url: params.url },
      },
    },
    fetchImpl
  );
}

export async function getTelegramWebhookInfo(
  botToken: string,
  fetchImpl: FetchLike = fetch
): Promise<{ url?: string; pending_update_count?: number; last_error_message?: string }> {
  return callTelegramApi<{ url?: string; pending_update_count?: number; last_error_message?: string }>(
    botToken,
    "getWebhookInfo",
    {},
    fetchImpl
  );
}


export async function sendTgsDocument(
  botToken: string,
  params: { chatId: number; bytes: Uint8Array; fileName: string; caption?: string },
  fetchImpl: FetchLike = fetch
): Promise<boolean> {
  const fd = new FormData();
  fd.append("chat_id", String(params.chatId));
  const safeName = (params.fileName || "sticker.tgs").replace(/[^A-Za-z0-9._-]/g, "_");
  const finalName = safeName.toLowerCase().endsWith(".tgs") ? safeName : `${safeName}.tgs`;
  const blob = new Blob([params.bytes as BlobPart], { type: "application/x-tgsticker" });
  fd.append("document", blob, finalName);
  if (params.caption) {
    fd.append("caption", params.caption.slice(0, 1024));
    fd.append("parse_mode", "HTML");
  }
  await callTelegramApi(botToken, "sendDocument", fd, fetchImpl);
  return true;
}


export async function answerInlineQuery(
  botToken: string,
  params: {
    inlineQueryId: string;
    results: Array<Record<string, unknown>>;
    cacheTime?: number;
  },
  fetchImpl: FetchLike = fetch
): Promise<boolean> {
  return callTelegramApi<boolean>(
    botToken,
    "answerInlineQuery",
    {
      inline_query_id: params.inlineQueryId,
      results: params.results,
      cache_time: params.cacheTime ?? 30,
      is_personal: false,
    },
    fetchImpl
  );
}

export async function answerCallbackQuery(
  botToken: string,
  params: { callbackQueryId: string; text?: string; showAlert?: boolean },
  fetchImpl: FetchLike = fetch
): Promise<boolean> {
  return callTelegramApi<boolean>(
    botToken,
    "answerCallbackQuery",
    {
      callback_query_id: params.callbackQueryId,
      text: params.text ? params.text.slice(0, 200) : undefined,
      show_alert: Boolean(params.showAlert),
    },
    fetchImpl
  );
}

export interface TelegramPhotoSize {
  file_id: string;
  file_unique_id: string;
  width: number;
  height: number;
  file_size?: number;
}

export interface TelegramUserProfilePhotos {
  total_count: number;
  photos: TelegramPhotoSize[][];
}

export async function getUserProfilePhotos(
  token: string,
  userId: number,
  limit = 1,
  fetchImpl: FetchLike = fetch
): Promise<TelegramUserProfilePhotos> {
  return callTelegramApi<TelegramUserProfilePhotos>(
    token,
    "getUserProfilePhotos",
    { user_id: userId, limit },
    fetchImpl
  );
}

export async function getChatMember(
  botToken: string,
  chatId: number,
  userId: number,
  fetchImpl: FetchLike = fetch
): Promise<TelegramChatMember> {
  return callTelegramApi<TelegramChatMember>(
    botToken,
    "getChatMember",
    { chat_id: chatId, user_id: userId },
    fetchImpl
  );
}
