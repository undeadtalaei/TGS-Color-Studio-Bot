import type { FetchLike } from "./telegram-api.js";
import type { AppEnv, TelegramMessage, TelegramUpdate } from "./types.js";

/** Official Soroush Plus Bot API base URL (Telegram-compatible bot<token>/METHOD_NAME shape). */
export const DEFAULT_SOROUSH_API_BASE = "https://api.splus.ir";

export function resolveSoroushApiBase(env: Pick<AppEnv, "SOROUSH_API_BASE">): string {
  const raw = (env.SOROUSH_API_BASE || DEFAULT_SOROUSH_API_BASE).trim();
  return raw.replace(/\/+$/, "");
}

export function soroushEndpoint(
  env: Pick<AppEnv, "SOROUSH_BOT_TOKEN" | "SOROUSH_API_BASE">,
  method: string
): string {
  const token = (env.SOROUSH_BOT_TOKEN || "").trim();
  const base = resolveSoroushApiBase(env);
  const prefixedToken = /^bot/i.test(token) ? token : `bot${token}`;
  return `${base}/${prefixedToken}/${method.replace(/^\/+/, "")}`;
}

export function verifySoroushWebhookToken(
  provided: string | undefined,
  expected: string | undefined
): boolean {
  const a = (provided || "").trim();
  const b = (expected || "").trim();
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < b.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function extractSoroushText(payload: Record<string, unknown>): string {
  for (const key of ["text", "body", "message"]) {
    const val = payload[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

export function normalizeSoroushUpdate(raw: unknown): TelegramUpdate | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;

  // Support standard Bot API Update shape (message / edited_message / callback_query)
  const nestedMsg = (body.message || body.edited_message) as Record<string, unknown> | undefined;
  if (nestedMsg && typeof nestedMsg === "object") {
    const chat = (nestedMsg.chat || {}) as Record<string, unknown>;
    const from = (nestedMsg.from || {}) as Record<string, unknown>;
    const chatId = Number(chat.id);
    const fromId = Number(from.id ?? chatId);
    if (!Number.isFinite(chatId)) return null;
    const text =
      typeof nestedMsg.text === "string"
        ? nestedMsg.text
        : typeof nestedMsg.caption === "string"
          ? nestedMsg.caption
          : extractSoroushText(body);
    const messageId = Number(nestedMsg.message_id ?? body.update_id ?? Date.now());
    const chatType =
      chat.type === "group" || chat.type === "supergroup" || chatId < 0 ? "supergroup" : "private";
    return {
      update_id: Number(body.update_id ?? messageId),
      message: {
        message_id: Number.isFinite(messageId) ? messageId : Date.now(),
        date: Number(nestedMsg.date ?? Math.floor(Date.now() / 1000)),
        chat: { id: chatId, type: chatType },
        from: {
          id: Number.isFinite(fromId) ? fromId : chatId,
          is_bot: Boolean(from.is_bot),
          first_name: String(from.first_name || "کاربر"),
          last_name: typeof from.last_name === "string" ? from.last_name : undefined,
          username: typeof from.username === "string" ? from.username : undefined,
        },
        text: text || undefined,
      },
    };
  }

  // Fallback for flat/custom webhook payloads
  const fromIdRaw = body.from ?? body.user_id ?? body.sender_id ?? body.sender;
  const chatIdRaw = body.chat_id ?? body.chat ?? fromIdRaw;
  const fromId = Number(fromIdRaw);
  const chatId = Number(chatIdRaw);
  if (!Number.isFinite(fromId) || !Number.isFinite(chatId)) return null;

  const text = extractSoroushText(body);
  const messageIdRaw = Number(body.message_id ?? body.msg_id ?? Date.now());
  const messageId = Number.isFinite(messageIdRaw) ? messageIdRaw : Date.now();
  const chatType =
    body.chat_type === "group" || body.chat_type === "supergroup" || chatId < 0
      ? "supergroup"
      : "private";

  return {
    update_id: Number(body.update_id ?? messageId),
    message: {
      message_id: messageId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: chatId, type: chatType },
      from: {
        id: fromId,
        is_bot: false,
        first_name: String(body.first_name || body.sender_name || "کاربر"),
      },
      text: text || undefined,
    },
  };
}

export async function sendSoroushMessage(
  env: Pick<AppEnv, "SOROUSH_BOT_TOKEN" | "SOROUSH_API_BASE">,
  params: { chatId: number | string; text: string; threadId?: number },
  fetchImpl: FetchLike = fetch
): Promise<{ ok: boolean; status: number; detail?: string }> {
  const token = (env.SOROUSH_BOT_TOKEN || "").trim();
  if (!token) return { ok: false, status: 503, detail: "SOROUSH_BOT_TOKEN is not configured" };

  const url = soroushEndpoint(env, "sendMessage");
  const payload: Record<string, unknown> = {
    chat_id: params.chatId,
    text: params.text,
  };
  if (typeof params.threadId === "number") {
    payload.message_thread_id = params.threadId;
  }

  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  let apiOk = res.ok;
  let detail: string | undefined;
  try {
    const json = (await res.clone().json()) as { ok?: boolean; OK?: boolean; description?: string };
    if (typeof json.ok === "boolean") apiOk = res.ok && json.ok;
    else if (typeof json.OK === "boolean") apiOk = res.ok && json.OK;
    if (typeof json.description === "string") detail = json.description;
  } catch {
    // non-JSON response
  }
  return { ok: apiOk, status: res.status, detail };
}
