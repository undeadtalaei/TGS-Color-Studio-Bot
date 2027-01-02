import type { FetchLike } from "./telegram-api.js";
import type { AppEnv, TelegramMessage, TelegramUpdate } from "./types.js";

export const DEFAULT_SOROUSH_API_BASE = "https://sapi.example.invalid";

export function resolveSoroushApiBase(env: Pick<AppEnv, "SOROUSH_API_BASE">): string {
  const raw = (env.SOROUSH_API_BASE || DEFAULT_SOROUSH_API_BASE).trim();
  return raw.replace(/\/+$/, "");
}

export function soroushEndpoint(env: Pick<AppEnv, "SOROUSH_BOT_TOKEN" | "SOROUSH_API_BASE">, method: string): string {
  const token = (env.SOROUSH_BOT_TOKEN || "").trim();
  return `${resolveSoroushApiBase(env)}/${token}/${method.replace(/^\/+/, "")}`;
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

  const msg: TelegramMessage = {
    message_id: messageId,
    date: Math.floor(Date.now() / 1000),
    chat: { id: chatId, type: chatType },
    from: {
      id: fromId,
      is_bot: false,
      first_name: String(body.first_name || body.sender_name || "کاربر"),
    },
    text: text || undefined,
  };

  return {
    update_id: Number(body.update_id ?? messageId),
    message: msg,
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
    payload.thread_id = params.threadId;
  }

  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return { ok: res.ok, status: res.status };
}
