import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  normalizeSoroushUpdate,
  resolveSoroushApiBase,
  sendSoroushMessage,
  soroushEndpoint,
  verifySoroushWebhookToken,
} from "../src/soroush-adapter.js";
import type { AppEnv } from "../src/types.js";
import type { FetchLike } from "../src/telegram-api.js";

describe("Soroush Plus adapter", () => {
  it("uses https://api.splus.ir by default and formats /bot<token>/METHOD_NAME", () => {
    expect(resolveSoroushApiBase({})).toBe("https://api.splus.ir");
    expect(soroushEndpoint({ SOROUSH_BOT_TOKEN: "123:ABC", SOROUSH_API_BASE: "https://splus.local" }, "getMe")).toBe(
      "https://splus.local/bot123:ABC/getMe"
    );
    expect(soroushEndpoint({ SOROUSH_BOT_TOKEN: "bot123:ABC", SOROUSH_API_BASE: "https://splus.local" }, "sendMessage")).toBe(
      "https://splus.local/bot123:ABC/sendMessage"
    );
    expect(verifySoroushWebhookToken("secret-1", "secret-1")).toBe(true);
    expect(verifySoroushWebhookToken("secret-1", "secret-2")).toBe(false);
    expect(verifySoroushWebhookToken("", "secret-1")).toBe(false);
  });

  it("normalizes both Bot API Update objects and flat payloads", () => {
    const nested = normalizeSoroushUpdate({
      update_id: 500,
      message: {
        message_id: 12,
        date: 1700000000,
        chat: { id: 9001, type: "private" },
        from: { id: 9001, first_name: "Ali" },
        text: "/start",
      },
    });
    expect(nested?.message?.chat.id).toBe(9001);
    expect(nested?.message?.text).toBe("/start");

    const flat = normalizeSoroushUpdate({
      from: 42001,
      chat_id: 42001,
      text: "/help",
      message_id: 99,
    });
    expect(flat?.message?.from?.id).toBe(42001);
    expect(flat?.message?.text).toBe("/help");
  });

  it("returns 503 when SOROUSH_BOT_TOKEN is missing and forwards /start using /bot<token>/sendMessage", async () => {
    const app = createApp({ fetchImpl: (async () => Response.json({ ok: true })) as FetchLike });
    const missingRes = await app.request(
      "https://api.local/webhook/soroush",
      { method: "POST", body: JSON.stringify({ from: 1, text: "/start" }) },
      { BOT_TOKEN: "t" } as unknown as AppEnv
    );
    expect(missingRes.status).toBe(503);

    const calls: Array<{ url: string; body: string }> = [];
    const app2 = createApp({
      fetchImpl: (async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(url), body: String(init?.body || "") });
        return Response.json({ ok: true });
      }) as FetchLike,
    });
    const okRes = await app2.request(
      "https://api.local/webhook/soroush",
      {
        method: "POST",
        headers: { "X-Soroush-Token": "hook-sec", "Content-Type": "application/json" },
        body: JSON.stringify({
          update_id: 1,
          message: { message_id: 10, chat: { id: 777, type: "private" }, from: { id: 777, first_name: "Sara" }, text: "/start" },
        }),
      },
      {
        BOT_TOKEN: "t",
        SOROUSH_BOT_TOKEN: "splus-tok-123",
        SOROUSH_WEBHOOK_SECRET: "hook-sec",
        SOROUSH_API_BASE: "https://splus.local",
      } as unknown as AppEnv
    );
    expect(okRes.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://splus.local/botsplus-tok-123/sendMessage");
  });

  it("reports missing token in sendSoroushMessage", async () => {
    const r = await sendSoroushMessage({ SOROUSH_BOT_TOKEN: "" }, { chatId: 1, text: "hi" });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(503);
  });
});
