export interface BaleUpdate {
  update_id?: number;
  message?: {
    message_id?: number;
    chat?: { id?: number | string; type?: string };
    from?: { id?: number | string; first_name?: string; username?: string };
    text?: string;
    document?: { file_id?: string; file_name?: string; mime_type?: string };
    sticker?: { file_id?: string; is_animated?: boolean };
  };
}

export interface BaleBotConfig {
  token: string;
  baseUrl?: string;
  webhookSecret?: string;
}

export type FetchLike = typeof fetch;

const DEFAULT_BALE_API_BASE = "https://tapi.bale.ai";

export function verifyBaleWebhookSecret(
  providedSecret: string | undefined,
  expectedSecret: string | undefined
): boolean {
  const expected = String(expectedSecret || "").trim();
  if (!expected) return true;
  const provided = String(providedSecret || "").trim();
  if (!provided || provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}

export class BaleBotAdapter {
  private readonly token: string;
  private readonly baseUrl: string;

  constructor(config: BaleBotConfig) {
    this.token = config.token.trim();
    this.baseUrl = (config.baseUrl || DEFAULT_BALE_API_BASE).replace(/\/+$/, "");
  }

  private apiUrl(method: string): string {
    return `${this.baseUrl}/bot${this.token}/${method}`;
  }

  async sendMessage(
    chatId: number | string,
    text: string,
    fetchImpl: FetchLike = fetch
  ): Promise<{ ok: boolean; status: number; raw?: unknown }> {
    const res = await fetchImpl(this.apiUrl("sendMessage"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    const raw = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, raw };
  }

  async getFile(
    fileId: string,
    fetchImpl: FetchLike = fetch
  ): Promise<{ ok: boolean; filePath?: string; raw?: unknown }> {
    const url = `${this.apiUrl("getFile")}?file_id=${encodeURIComponent(fileId)}`;
    const res = await fetchImpl(url);
    const raw = (await res.json().catch(() => null)) as
      | { ok?: boolean; result?: { file_path?: string } }
      | null;
    return {
      ok: res.ok && Boolean(raw?.ok),
      filePath: raw?.result?.file_path,
      raw,
    };
  }

  async downloadFile(filePath: string, fetchImpl: FetchLike = fetch): Promise<Uint8Array> {
    const cleanPath = filePath.replace(/^\/+/, "");
    const url = `${this.baseUrl}/file/bot${this.token}/${cleanPath}`;
    const res = await fetchImpl(url);
    if (!res.ok) {
      throw new Error(`Bale file download failed (HTTP ${res.status})`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }
}

export async function handleBaleUpdate(
  update: BaleUpdate,
  adapter: BaleBotAdapter,
  onStart?: (chatId: number | string, text: string) => Promise<string>,
  fetchImpl: FetchLike = fetch
): Promise<{ handled: boolean; action: "start" | "file" | "ignored" }> {
  const msg = update.message;
  const chatId = msg?.chat?.id;
  if (!msg || chatId === undefined || chatId === null) {
    return { handled: false, action: "ignored" };
  }

  const text = (msg.text || "").trim();
  if (text === "/start" || text.startsWith("/start ")) {
    const reply = onStart
      ? await onStart(chatId, text)
      : "سلام! به استودیو رنگ‌آمیزی استیکر متحرک (.tgs) در بله خوش آمدید. یک فایل .tgs یا استیکر بفرستید.";
    await adapter.sendMessage(chatId, reply, fetchImpl);
    return { handled: true, action: "start" };
  }

  const fileId = msg.document?.file_id || msg.sticker?.file_id;
  if (fileId) {
    await adapter.sendMessage(
      chatId,
      "فایل دریافت شد. نسخهٔ آزمایشی آداپتور بله فعال است و پردازش صف پس‌زمینه در مرحله بعد وصل می‌شود.",
      fetchImpl
    );
    return { handled: true, action: "file" };
  }

  return { handled: false, action: "ignored" };
}
