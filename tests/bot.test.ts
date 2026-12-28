import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { signInitDataForTest, verifyTelegramInitData } from "../src/telegram-auth.js";
import {
  buildUniqueSetName,
  extractPackNameFromText,
  isOwnedSetName,
  isValidTgsGzip,
  type FetchLike,
} from "../src/telegram-api.js";

const TEST_TOKEN = "123456:TEST_BOT_TOKEN_SECRET";
const TEST_ENV = {
  BOT_TOKEN: TEST_TOKEN,
  BOT_USERNAME: "TgsStudioTestBot",
  WEBHOOK_SECRET: "super-secret-hook",
  MINI_APP_URL: "https://undeadtalaei.github.io/TGS-Color-Studio/",
  PUBLIC_API_URL: "https://api.tgsstudio.local",
  ALLOWED_ORIGINS: "https://undeadtalaei.github.io",
};

function makeFakeTgs(extraLen = 32): Uint8Array {
  const bytes = new Uint8Array(12 + extraLen);
  bytes[0] = 0x1f;
  bytes[1] = 0x8b;
  bytes[2] = 0x08;
  return bytes;
}

describe("Telegram Mini App initData HMAC-SHA256 auth", () => {
  it("verifies a validly signed initData payload", async () => {
    const now = Math.floor(Date.now() / 1000);
    const raw = await signInitDataForTest(
      {
        auth_date: String(now),
        query_id: "AAHdF6IQAAAAAN0XohDhrOrc",
        user: JSON.stringify({ id: 987654321, first_name: "Taha", username: "undead" }),
      },
      TEST_TOKEN
    );

    const verified = await verifyTelegramInitData(raw, TEST_TOKEN, { nowSec: now + 10 });
    expect(verified).not.toBeNull();
    expect(verified?.user.id).toBe(987654321);
    expect(verified?.user.username).toBe("undead");
  });

  it("rejects tampered, wrong-token, and expired initData", async () => {
    const now = Math.floor(Date.now() / 1000);
    const raw = await signInitDataForTest(
      {
        auth_date: String(now),
        user: JSON.stringify({ id: 42, first_name: "Test" }),
      },
      TEST_TOKEN
    );

    expect(await verifyTelegramInitData(raw + "x", TEST_TOKEN, { nowSec: now + 5 })).toBeNull();
    expect(await verifyTelegramInitData(raw, "999:WRONG_TOKEN", { nowSec: now + 5 })).toBeNull();
    expect(await verifyTelegramInitData(raw, TEST_TOKEN, { maxAgeSec: 60, nowSec: now + 120 })).toBeNull();
  });
});

describe("Sticker pack utilities", () => {
  it("generates valid Telegram short names under 64 chars with _by_bot suffix", () => {
    const name = buildUniqueSetName(123456789, "اردک نئونی — Super Neon Duck Pack Very Long Title!!!", "TgsStudioTestBot");
    expect(name.length).toBeLessThanOrEqual(64);
    expect(name.endsWith("_by_TgsStudioTestBot")).toBe(true);
    expect(isOwnedSetName(name, 123456789, "TgsStudioTestBot")).toBe(true);
    expect(isOwnedSetName(name, 999999, "TgsStudioTestBot")).toBe(false);
  });

  it("extracts pack names from Telegram links and raw names", () => {
    expect(extractPackNameFromText("https://t.me/addstickers/UtyaDuck")).toBe("UtyaDuck");
    expect(extractPackNameFromText("t.me/addemoji/My_Custom_Emoji_1")).toBe("My_Custom_Emoji_1");
    expect(extractPackNameFromText("not a pack!")).toBeNull();
  });

  it("validates gzip magic bytes and 64KB Telegram limit", () => {
    expect(isValidTgsGzip(makeFakeTgs()).ok).toBe(true);
    expect(isValidTgsGzip(new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a])).ok).toBe(false);
    expect(isValidTgsGzip(makeFakeTgs(70000)).ok).toBe(false);
  });
});

describe("HTTP API & Webhook routes", () => {
  it("serves health check and CORS preflight", async () => {
    const app = createApp();
    const res = await app.request("https://api.tgsstudio.local/health", {}, TEST_ENV);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { ok: boolean; configured: boolean };
    expect(data.ok).toBe(true);
    expect(data.configured).toBe(true);

    const pre = await app.request(
      "https://api.tgsstudio.local/api/pack/UtyaDuck",
      { method: "OPTIONS", headers: { Origin: "https://undeadtalaei.github.io" } },
      TEST_ENV
    );
    expect(pre.status).toBe(204);
    expect(pre.headers.get("Access-Control-Allow-Origin")).toBe("https://undeadtalaei.github.io");
  });

  it("rejects unauthenticated /api/* requests with 401", async () => {
    const app = createApp();
    const res = await app.request("https://api.tgsstudio.local/api/pack/UtyaDuck", {}, TEST_ENV);
    expect(res.status).toBe(401);
  });

  it("proxies pack metadata, streams .tgs binary, and publishes new + appended packs", async () => {
    const calls: string[] = [];
    const fakeTgs = makeFakeTgs(20);

    const mockFetch: FetchLike = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push(url);

      if (url.endsWith("/getStickerSet")) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: {
              name: "UtyaDuck",
              title: "Utya Duck",
              sticker_type: "regular",
              stickers: [
                { file_id: "CAACAgIAAxkBAA_valid_1", file_unique_id: "u1", type: "regular", width: 512, height: 512, is_animated: true, is_video: false, emoji: "🦆" },
                { file_id: "CAACAgIAAxkBAA_static_2", file_unique_id: "u2", type: "regular", width: 512, height: 512, is_animated: false, is_video: false, emoji: "🙂" },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.endsWith("/getFile")) {
        return new Response(
          JSON.stringify({ ok: true, result: { file_id: "CAACAgIAAxkBAA_valid_1", file_path: "stickers/file_1.tgs", file_size: fakeTgs.byteLength } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.includes("/file/bot") && url.endsWith("/stickers/file_1.tgs")) {
        return new Response(fakeTgs as BodyInit, { status: 200, headers: { "Content-Length": String(fakeTgs.byteLength) } });
      }

      if (url.endsWith("/getWebhookInfo")) {
        return new Response(JSON.stringify({ ok: true, result: { url: `${TEST_ENV.PUBLIC_API_URL}/webhook`, pending_update_count: 0 } }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.endsWith("/createNewStickerSet") || url.endsWith("/addStickerToSet") || url.endsWith("/sendMessage") || url.endsWith("/setWebhook") || url.endsWith("/setChatMenuButton") || url.endsWith("/sendDocument") || url.endsWith("/answerInlineQuery")) {
        return new Response(JSON.stringify({ ok: true, result: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ ok: false, description: `Unexpected URL: ${url}` }), { status: 404 });
    };

    const app = createApp({ fetchImpl: mockFetch, floodPaceMs: 0 });
    const now = Math.floor(Date.now() / 1000);
    const initData = await signInitDataForTest(
      { auth_date: String(now), user: JSON.stringify({ id: 555001, first_name: "Taha" }) },
      TEST_TOKEN
    );
    const authHeader = { Authorization: `tma ${initData}` };

    const packRes = await app.request("https://api.tgsstudio.local/api/pack/UtyaDuck", { headers: authHeader }, TEST_ENV);
    expect(packRes.status).toBe(200);
    const packJson = (await packRes.json()) as { ok: boolean; animated_count: number; stickers: Array<{ file_id: string }> };
    expect(packJson.ok).toBe(true);
    expect(packJson.animated_count).toBe(1);
    expect(packJson.stickers[0].file_id).toBe("CAACAgIAAxkBAA_valid_1");

    const fileRes = await app.request("https://api.tgsstudio.local/api/file/CAACAgIAAxkBAA_valid_1", { headers: authHeader }, TEST_ENV);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers.get("Content-Type")).toBe("application/x-tgsticker");
    const streamed = new Uint8Array(await fileRes.arrayBuffer());
    expect(streamed[0]).toBe(0x1f);
    expect(streamed[1]).toBe(0x8b);

    const fd1 = new FormData();
    fd1.append("title", "Neon Duck");
    fd1.append("sticker_type", "regular");
    fd1.append("files", new File([fakeTgs as BlobPart], "duck1.tgs", { type: "application/x-tgsticker" }));
    fd1.append("emojis", "🦆");
    const pub1 = await app.request(
      "https://api.tgsstudio.local/api/publish",
      { method: "POST", headers: authHeader, body: fd1 },
      TEST_ENV
    );
    expect(pub1.status).toBe(200);
    const pub1Json = (await pub1.json()) as { ok: boolean; created: boolean; set_name: string; url: string };
    expect(pub1Json.ok).toBe(true);
    expect(pub1Json.created).toBe(true);
    expect(pub1Json.set_name.startsWith("u555001_")).toBe(true);
    expect(pub1Json.url).toBe(`https://t.me/addstickers/${pub1Json.set_name}`);

    const fd2 = new FormData();
    fd2.append("set_name", pub1Json.set_name);
    fd2.append("files", new File([fakeTgs as BlobPart], "duck2.tgs", { type: "application/x-tgsticker" }));
    fd2.append("emojis", "🔥");
    const pub2 = await app.request(
      "https://api.tgsstudio.local/api/publish",
      { method: "POST", headers: authHeader, body: fd2 },
      TEST_ENV
    );
    expect(pub2.status).toBe(200);
    const pub2Json = (await pub2.json()) as { ok: boolean; created: boolean; added: number };
    expect(pub2Json.ok).toBe(true);
    expect(pub2Json.created).toBe(false);
    expect(pub2Json.added).toBe(1);

    const fd3 = new FormData();
    fd3.append("set_name", "u999999_other_112233_by_TgsStudioTestBot");
    fd3.append("files", new File([fakeTgs as BlobPart], "duck3.tgs", { type: "application/x-tgsticker" }));
    const pub3 = await app.request(
      "https://api.tgsstudio.local/api/publish",
      { method: "POST", headers: authHeader, body: fd3 },
      TEST_ENV
    );
    expect(pub3.status).toBe(403);

    const badHook = await app.request(
      `${TEST_ENV.PUBLIC_API_URL}/webhook`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ update_id: 1 }) },
      TEST_ENV
    );
    expect(badHook.status).toBe(403);

    const goodHook = await app.request(
      `${TEST_ENV.PUBLIC_API_URL}/webhook`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": "super-secret-hook",
        },
        body: JSON.stringify({
          update_id: 2,
          message: {
            message_id: 10,
            chat: { id: 555001, type: "private" },
            sticker: {
              file_id: "CAACAgIAAxkBAA_valid_1",
              file_unique_id: "u1",
              type: "regular",
              width: 512,
              height: 512,
              is_animated: true,
              is_video: false,
              set_name: "UtyaDuck",
            },
          },
        }),
      },
      TEST_ENV
    );
    expect(goodHook.status).toBe(200);
    const hookJson = (await goodHook.json()) as { ok: boolean; handled: string; set_name: string };
    expect(hookJson.ok).toBe(true);
    expect(hookJson.handled).toBe("pack");
    expect(hookJson.set_name).toBe("UtyaDuck");
    expect(calls.some((u) => u.endsWith("/sendMessage"))).toBe(true);

    const badSetup = await app.request(`${TEST_ENV.PUBLIC_API_URL}/setup?secret=wrong`, {}, TEST_ENV);
    expect(badSetup.status).toBe(403);

    const goodSetup = await app.request(`${TEST_ENV.PUBLIC_API_URL}/setup?secret=super-secret-hook`, {}, TEST_ENV);
    expect(goodSetup.status).toBe(200);
    const setupJson = (await goodSetup.json()) as { ok: boolean; bot_username: string; webhook_url: string };
    expect(setupJson.ok).toBe(true);
    expect(setupJson.bot_username).toBe("TgsStudioTestBot");
    expect(setupJson.webhook_url.endsWith("/webhook")).toBe(true);

    const fdSingle = new FormData();
    fdSingle.append("file", new File([fakeTgs as BlobPart], "duck_neon.tgs", { type: "application/x-tgsticker" }));
    fdSingle.append("filename", "duck_neon.tgs");
    const sendRes = await app.request(
      `${TEST_ENV.PUBLIC_API_URL}/api/send-sticker`,
      { method: "POST", headers: authHeader, body: fdSingle },
      TEST_ENV
    );
    expect(sendRes.status).toBe(200);
    const sendJson = (await sendRes.json()) as { ok: boolean; sent: boolean };
    expect(sendJson.ok).toBe(true);
    expect(sendJson.sent).toBe(true);
    expect(calls.some((u) => u.endsWith("/sendDocument"))).toBe(true);

    const docHook = await app.request(
      `${TEST_ENV.PUBLIC_API_URL}/webhook`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": "super-secret-hook",
        },
        body: JSON.stringify({
          update_id: 3,
          message: {
            message_id: 11,
            chat: { id: 555001, type: "private" },
            document: {
              file_id: "BQACAgIAAxkBAA_doc_123456",
              file_unique_id: "d1",
              file_name: "custom_duck.tgs",
              mime_type: "application/x-tgsticker",
            },
          },
        }),
      },
      TEST_ENV
    );
    expect(docHook.status).toBe(200);
    const docHookJson = (await docHook.json()) as { ok: boolean; handled: string };
    expect(docHookJson.ok).toBe(true);
    expect(docHookJson.handled).toBe("single_tgs_file");

    const inlineHook = await app.request(
      `${TEST_ENV.PUBLIC_API_URL}/webhook`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": "super-secret-hook",
        },
        body: JSON.stringify({
          update_id: 4,
          inline_query: {
            id: "iq_101",
            from: { id: 555001, first_name: "Taha" },
            query: "https://t.me/addstickers/UtyaDuck",
            offset: "",
          },
        }),
      },
      TEST_ENV
    );
    expect(inlineHook.status).toBe(200);
    const inlineJson = (await inlineHook.json()) as { ok: boolean; handled: string; count: number };
    expect(inlineJson.ok).toBe(true);
    expect(inlineJson.handled).toBe("inline_query");
    expect(inlineJson.count).toBe(2);
    expect(calls.some((u) => u.endsWith("/answerInlineQuery"))).toBe(true);

    const deepStart = await app.request(
      `${TEST_ENV.PUBLIC_API_URL}/webhook`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": "super-secret-hook",
        },
        body: JSON.stringify({
          update_id: 5,
          message: {
            message_id: 12,
            chat: { id: 555001, type: "private" },
            text: "/start pack_UtyaDuck",
          },
        }),
      },
      TEST_ENV
    );
    expect(deepStart.status).toBe(200);
    const deepJson = (await deepStart.json()) as { ok: boolean; handled: string; set_name: string };
    expect(deepJson.ok).toBe(true);
    expect(deepJson.handled).toBe("pack");
    expect(deepJson.set_name).toBe("UtyaDuck");



  });
});
