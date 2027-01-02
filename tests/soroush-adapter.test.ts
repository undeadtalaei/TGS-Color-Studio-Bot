import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  normalizeSoroushUpdate,
  resolveSoroushApiBase,
  sendSoroushMessage,
  verifySoroushWebhookToken,
} from "../src/soroush-adapter.js";
import type { AppEnv } from "../src/types.js";
import type { FetchLike } from "../src/telegram-api.js";

describe("Soroush Plus adapter scaffold", () => {
  it("resolves API base and checks webhook secret in constant time", () => {
    expect(resolveSoroushApiBase({})).toBe("https://sapi.example.invalid");
    expect(resolveSoroushApiBase({ SOROUSH_API_BASE: "https://api.splus.local/v1/" })).toBe(
      "https://api.splus.local/v1"
    );
    expect(verifySoroushWebhookToken("secret-1", "secret-1")).toBe(true);
    expect(verifySoroushWebhookToken("secret-1", "secret-2")).toBe(false);
    expect(verifySoroushWebhookToken("", "secret-1")).toBe(false);
  });

  it("normalizes incoming Soroush payloads", () => {
    const upd = normalizeSoroushUpdate({
      from: 42001,
      chat_id: 42001,
      text: "/start",
      message_id: 99,
    });
    expect(upd?.message?.from?.id).toBe(42001);
    expect(upd?.message?.text).toBe("/start");
  });

  it("returns 503 when SOROUSH_BOT_TOKEN is missing and forwards /start when configured", async () => {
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
        body: JSON.stringify({ from: 777, chat_id: 777, text: "/start" }),
      },
      {
        BOT_TOKEN: "t",
        SOROUSH_BOT_TOKEN: "splus-tok-123",
        SOROUSH_WEBHOOK_SECRET: "hook-sec",
        SOROUSH_API_BASE: "https://api.splus.local",
      } as unknown as AppEnv
    );
    expect(okRes.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/splus-tok-123/sendMessage");
  });

  it("reports missing token in sendSoroushMessage", async () => {
    const r = await sendSoroushMessage({ SOROUSH_BOT_TOKEN: "" }, { chatId: 1, text: "hi" });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(503);
  });
});
