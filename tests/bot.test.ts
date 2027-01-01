import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { analyzePackAnatomy, compressLottieToTgs } from "../src/tgs-analyzer.js";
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
  ADMIN_IDS: "555001",
  GITHUB_TOKEN: "ghp_test_token",
  GITHUB_REPO: "undeadtalaei/TGS-Color-Studio",
  GITHUB_BRANCH: "main",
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

  it("rejects Telegram webhook updates when the webhook secret is not configured", async () => {
    const app = createApp();
    const response = await app.request(
      "https://api.tgsstudio.local/webhook",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ update_id: 1 }) },
      { ...TEST_ENV, WEBHOOK_SECRET: "" }
    );
    expect(response.status).toBe(503);
  });

  it("caps API initData lifetime at one hour even when the environment requests 24 hours", async () => {
    const now = Math.floor(Date.now() / 1000);
    const stale = await signInitDataForTest(
      {
        auth_date: String(now - 2 * 60 * 60),
        user: JSON.stringify({ id: 42, first_name: "Test" }),
      },
      TEST_TOKEN
    );
    const app = createApp();
    const response = await app.request(
      "https://api.tgsstudio.local/api/admin/status",
      { headers: { Authorization: `tma ${stale}` } },
      { ...TEST_ENV, INIT_DATA_MAX_AGE_SEC: "86400" }
    );
    expect(response.status).toBe(401);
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
      if (url.endsWith("/createNewStickerSet") || url.endsWith("/addStickerToSet") || url.endsWith("/sendMessage") || url.endsWith("/setWebhook") || url.endsWith("/setChatMenuButton") || url.endsWith("/sendDocument") || url.endsWith("/answerInlineQuery") || url.endsWith("/answerCallbackQuery")) {
        return new Response(JSON.stringify({ ok: true, result: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ ok: false, description: `Unexpected URL: ${url}` }), { status: 404 });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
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


describe("Admin Mode & Global Templates (v1.3.0)", () => {
  it("extracts White Duck variant from natural Persian reply, persists to GitHub, serves publicly, and deletes via callback", async () => {
    const whiteDuckLottie = {
      v: "5.7.0",
      fr: 60,
      ip: 0,
      op: 60,
      w: 512,
      h: 512,
      nm: "WhiteUtyaDuck",
      layers: [
        {
          nm: "Body",
          shapes: [
            { ty: "fl", nm: "BodyFill1", c: { a: 0, k: [245 / 255, 247 / 255, 250 / 255, 1] } },
            { ty: "fl", nm: "BodyFill2", c: { a: 0, k: [245 / 255, 247 / 255, 250 / 255, 1] } },
            { ty: "fl", nm: "BodyFill3", c: { a: 0, k: [245 / 255, 247 / 255, 250 / 255, 1] } },
            { ty: "fl", nm: "BodyHi", c: { a: 0, k: [1, 1, 1, 1] } },
            { ty: "st", nm: "BodyStroke", c: { a: 0, k: [168 / 255, 178 / 255, 191 / 255, 1] } },
            { ty: "st", nm: "WingStroke", c: { a: 0, k: [168 / 255, 178 / 255, 191 / 255, 1] } },
          ],
        },
        {
          nm: "Beak",
          shapes: [
            { ty: "fl", nm: "BeakFill", c: { a: 0, k: [255 / 255, 93 / 255, 31 / 255, 1] } },
            { ty: "st", nm: "BeakStroke", c: { a: 0, k: [207 / 255, 53 / 255, 2 / 255, 1] } },
          ],
        },
        {
          nm: "Eyes",
          shapes: [
            { ty: "fl", nm: "Pupil", c: { a: 0, k: [0, 0, 0, 1] } },
          ],
        },
      ],
    };
    const cs = new CompressionStream("gzip");
    const gzipBuf = await new Response(new Blob([JSON.stringify(whiteDuckLottie)]).stream().pipeThrough(cs)).arrayBuffer();
    const whiteDuckBytes = new Uint8Array(gzipBuf);

    let storedJson: string | null = null;
    let storedSha = "sha_v1";

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/contents/assets/global-templates.json")) {
        if ((init?.method || "GET") === "GET") {
          if (!storedJson) return new Response("Not Found", { status: 404 });
          return new Response(
            JSON.stringify({ sha: storedSha, content: Buffer.from(storedJson, "utf8").toString("base64") }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        const putBody = JSON.parse(String(init?.body || "{}")) as { content: string };
        storedJson = Buffer.from(putBody.content, "base64").toString("utf8");
        storedSha = "sha_v2";
        return new Response(JSON.stringify({ content: { sha: storedSha } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/getFile")) {
        return new Response(JSON.stringify({ ok: true, result: { file_id: "white_duck_id_12345", file_path: "stickers/white_duck.tgs" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/file/bot")) {
        return new Response(whiteDuckBytes, { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const hookHeaders = {
      "Content-Type": "application/json",
      "X-Telegram-Bot-Api-Secret-Token": "super-secret-hook",
    };

    const addRes = await app.request(
      `${TEST_ENV.PUBLIC_API_URL}/webhook`,
      {
        method: "POST",
        headers: hookHeaders,
        body: JSON.stringify({
          update_id: 20,
          message: {
            message_id: 50,
            chat: { id: 555001, type: "private" },
            from: { id: 555001, first_name: "Taha", username: "taha" },
            text: "این حالت رنگ سفید اردکه اضافه کن به قالب اردک(برای همه)",
            reply_to_message: {
              message_id: 49,
              chat: { id: 555001, type: "private" },
              sticker: {
                file_id: "white_duck_id_12345",
                file_unique_id: "wd1",
                type: "regular",
                width: 512,
                height: 512,
                is_animated: true,
                is_video: false,
                set_name: "WhiteDuckPack",
              },
            },
          },
        }),
      },
      TEST_ENV
    );
    expect(addRes.status).toBe(200);
    const addJson = (await addRes.json()) as { ok: boolean; handled: string; template_id: string; kind: string };
    expect(addJson.ok).toBe(true);
    expect(addJson.handled).toBe("admin_template_added");
    expect(addJson.kind).toBe("duck");

    const pubRes = await app.request(`${TEST_ENV.PUBLIC_API_URL}/api/public/templates`, {}, TEST_ENV);
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as { ok: boolean; templates: Array<{ id: string; name: string; previewType: string; mappings: Array<{ source: string; target: string }> }> };
    expect(pubJson.ok).toBe(true);
    expect(pubJson.templates.length).toBe(1);
    expect(pubJson.templates[0].name).toContain("سفید");
    expect(pubJson.templates[0].previewType).toBe("utya_duck");
    expect(pubJson.templates[0].mappings.some((m) => m.source === "#FFD527" && m.target === "#F5F7FA")).toBe(true);
    expect(pubJson.templates[0].mappings.some((m) => m.source === "#FA9016" && m.target === "#A8B2BF")).toBe(true);

    const initDataAdmin = await signInitDataForTest({
      auth_date: String(Math.floor(Date.now() / 1000)),
      user: JSON.stringify({ id: 555001, first_name: "Taha" }),
    }, TEST_ENV.BOT_TOKEN);
    const stRes = await app.request(`${TEST_ENV.PUBLIC_API_URL}/api/admin/status`, {
      headers: { Authorization: `tma ${initDataAdmin}` },
    }, TEST_ENV);
    expect(stRes.status).toBe(200);
    expect(((await stRes.json()) as { is_admin: boolean }).is_admin).toBe(true);

    const initDataGuest = await signInitDataForTest({
      auth_date: String(Math.floor(Date.now() / 1000)),
      user: JSON.stringify({ id: 999888, first_name: "Guest" }),
    }, TEST_ENV.BOT_TOKEN);
    const guestRes = await app.request(`${TEST_ENV.PUBLIC_API_URL}/api/admin/templates`, {
      method: "POST",
      headers: { Authorization: `tma ${initDataGuest}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Hack", palette: ["#FF0000"] }),
    }, TEST_ENV);
    expect(guestRes.status).toBe(403);

    const delCb = await app.request(
      `${TEST_ENV.PUBLIC_API_URL}/webhook`,
      {
        method: "POST",
        headers: hookHeaders,
        body: JSON.stringify({
          update_id: 21,
          callback_query: {
            id: "cq_1",
            from: { id: 555001, first_name: "Taha" },
            message: { message_id: 51, chat: { id: 555001, type: "private" } },
            data: `adm:del:${addJson.template_id}`,
          },
        }),
      },
      TEST_ENV
    );
    expect(delCb.status).toBe(200);
    const pubAfter = (await (await app.request(`${TEST_ENV.PUBLIC_API_URL}/api/public/templates`, {}, TEST_ENV)).json()) as { templates: unknown[] };
    expect(pubAfter.templates.length).toBe(0);
  });
});

describe("GET /api/me/avatar profile photo proxy", () => {
  it("streams the user's Telegram profile photo when available", async () => {
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.includes("/getUserProfilePhotos")) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: {
              total_count: 1,
              photos: [[{ file_id: "avatar_f1", file_unique_id: "u1", width: 160, height: 160 }]],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/getFile")) {
        return new Response(
          JSON.stringify({ ok: true, result: { file_id: "avatar_f1", file_path: "photos/file_0.jpg" } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/file/bot") && url.includes("photos/file_0.jpg")) {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
          status: 200,
          headers: { "Content-Type": "image/jpeg" },
        });
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const now = Math.floor(Date.now() / 1000);
    const initData = await signInitDataForTest(
      { auth_date: String(now), user: JSON.stringify({ id: 555001, first_name: "Taha" }) },
      TEST_TOKEN
    );

    const res = await app.request(
      "https://api.tgsstudio.local/api/me/avatar",
      { headers: { Authorization: `tma ${initData}` } },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("image/jpeg");
    const buf = new Uint8Array(await res.arrayBuffer());
    expect(buf[0]).toBe(0xff);
  });

  it("returns 204 when user has no profile photos", async () => {
    const mockFetch: FetchLike = async () =>
      new Response(JSON.stringify({ ok: true, result: { total_count: 0, photos: [] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const now = Math.floor(Date.now() / 1000);
    const initData = await signInitDataForTest(
      { auth_date: String(now), user: JSON.stringify({ id: 555001, first_name: "Taha" }) },
      TEST_TOKEN
    );
    const res = await app.request(
      "https://api.tgsstudio.local/api/me/avatar",
      { headers: { Authorization: `tma ${initData}` } },
      TEST_ENV
    );
    expect(res.status).toBe(204);
  });
});

describe("Bot UX v2.0.0 — Colored Glass Buttons, Single-Message Navigation & Instant In-Chat Recolor", () => {
  it("renders semantic colored glass buttons on /start and edits message in-place on nav:ducks", async () => {
    const sentCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.includes("api.github.com")) {
        const catalog = {
          version: 1,
          updatedAt: 1,
          templates: [
            {
              id: "cpt_global_duck_v10_obsidian_gold",
              name: "اردک آبسیدین طلایی",
              shortLabel: "آبسیدین طلایی",
              group: "🦆 اردک (Utya Duck)",
              description: "آبسیدین طلایی",
              mode: "exact",
              defaultTolerance: 3,
              previewType: "utya_duck",
              mappings: [{ id: "m1", source: "#FFD527", target: "#171412", tolerance: 3, enabled: true }],
              palette: [],
              isGlobal: true,
              createdAt: 1,
            },
          ],
        };
        const b64 = Buffer.from(JSON.stringify(catalog), "utf8").toString("base64");
        return new Response(JSON.stringify({ sha: "abc", content: b64 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      const method = url.split("/").pop() || "";
      const body = init?.body && typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      sentCalls.push({ method, body });
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const startRes = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
        body: JSON.stringify({
          update_id: 901,
          message: { message_id: 11, chat: { id: 777, type: "private" }, from: { id: 777, first_name: "Ali" }, text: "/start" },
        }),
      },
      TEST_ENV
    );
    expect(startRes.status).toBe(200);
    const sendCall = sentCalls.find((c) => c.method === "sendMessage");
    expect(sendCall).toBeTruthy();
    const kb = (sendCall!.body.reply_markup as { inline_keyboard: Array<Array<Record<string, unknown>>> }).inline_keyboard;
    expect(kb[0][0].style).toBe("primary");
    expect(kb[1][0].style).toBe("success");
    expect(kb[2][0].style).toBeUndefined();

    const cbRes = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
        body: JSON.stringify({
          update_id: 902,
          callback_query: {
            id: "cb_gal",
            from: { id: 777, first_name: "Ali" },
            message: { message_id: 12, chat: { id: 777, type: "private" } },
            data: "nav:ducks:all:0",
          },
        }),
      },
      TEST_ENV
    );
    expect(cbRes.status).toBe(200);
    expect(sentCalls.some((c) => c.method === "editMessageText")).toBe(true);
  });

  it("instantly recolors a replied animated .tgs sticker in-chat and sends it back via sendSticker", async () => {
    const sampleLottie = {
      v: "5.7.4",
      fr: 60,
      ip: 0,
      op: 60,
      w: 512,
      h: 512,
      layers: [
        {
          ty: 4,
          nm: "DuckBody",
          shapes: [{ ty: "fl", c: { a: 0, k: [1, 0.8353, 0.1529, 1] } }],
        },
      ],
    };
    const cs = new CompressionStream("gzip");
    const writer = cs.writable.getWriter();
    await writer.write(new TextEncoder().encode(JSON.stringify(sampleLottie)));
    await writer.close();
    const tgsBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());

    let stickerSent = false;
    let sentAction = "";

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.includes("/getFile")) {
        return new Response(JSON.stringify({ ok: true, result: { file_id: "stk_1", file_path: "stickers/duck.tgs" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/file/bot") && url.includes("stickers/duck.tgs")) {
        return new Response(tgsBytes, { status: 200 });
      }
      if (url.includes("/sendChatAction")) {
        const body = JSON.parse(String(init?.body || "{}")) as { action?: string };
        sentAction = body.action || "";
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      }
      if (url.includes("/sendSticker")) {
        stickerSent = true;
        return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), { status: 200 });
      }
      if (url.includes("api.github.com")) {
        return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const res = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
        body: JSON.stringify({
          update_id: 903,
          callback_query: {
            id: "cb_rc",
            from: { id: 777, first_name: "Ali" },
            message: {
              message_id: 21,
              chat: { id: 777, type: "private" },
              reply_to_message: {
                message_id: 20,
                chat: { id: 777, type: "private" },
                sticker: {
                  file_id: "stk_1",
                  file_unique_id: "u1",
                  type: "regular",
                  width: 512,
                  height: 512,
                  is_animated: true,
                  is_video: false,
                  emoji: "🦆",
                  set_name: "UtyaDuck",
                },
              },
            },
            data: "rc:obsidian",
          },
        }),
      },
      { ...TEST_ENV, ADMIN_IDS: "555001,777" } // free colors need level 5
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; handled: string; preset: string };
    expect(json.ok).toBe(true);
    expect(json.handled).toBe("instant_recolor");
    expect(json.preset).toBe("obsidian");
    expect(sentAction).toBe("choose_sticker");
    expect(stickerSent).toBe(true);
  });
});

describe("Group & Supergroup Mode Phase 1 (v2.1.0)", () => {
  it("stays completely silent on ordinary messages and stickers in groups (zero-spam)", async () => {
    let apiCalls = 0;
    const mockFetch: FetchLike = async () => {
      apiCalls++;
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };
    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const res = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
        body: JSON.stringify({
          update_id: 950,
          message: {
            message_id: 50,
            chat: { id: -100123456, type: "supergroup", title: "Test Group" },
            from: { id: 888, first_name: "Sara" },
            text: "سلام بچه‌ها چطورید",
          },
        }),
      },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ignored?: string };
    expect(json.ignored).toBe("group_silent");
    expect(apiCalls).toBe(0);
  });

  it("sends a single URL-only welcome card on my_chat_member when added to a group (no web_app buttons)", async () => {
    const calls: Array<{ method: string; body: Record<string, unknown> }> = [];
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.includes("api.github.com/repos/") && url.includes("assets/group-settings.json")) {
        return Response.json({
          sha: "group-store-sha",
          content: btoa(JSON.stringify({ version: 1, updatedAt: Date.now(), groups: {} })),
        });
      }
      const method = url.split("/").pop() || "";
      const body = init?.body && typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      calls.push({ method, body });
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };
    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const res = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
        body: JSON.stringify({
          update_id: 951,
          my_chat_member: {
            chat: { id: -100999, type: "supergroup", title: "Designers" },
            from: { id: 555001, first_name: "Taha" },
            date: 1700000000,
            old_chat_member: { status: "left", user: { id: 1, first_name: "Bot", is_bot: true } },
            new_chat_member: { status: "member", user: { id: 1, first_name: "Bot", is_bot: true } },
          },
        }),
      },
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const sendCall = calls.find((c) => c.method === "sendMessage");
    expect(sendCall).toBeTruthy();
    const kb = (sendCall!.body.reply_markup as { inline_keyboard: Array<Array<Record<string, unknown>>> }).inline_keyboard;
    const flat = kb.flat();
    expect(flat.some((b) => "web_app" in b)).toBe(false);
    expect(flat.some((b) => typeof b.url === "string" && b.url.includes("t.me/"))).toBe(true);
    expect(flat.some((b) => b.callback_data === "nav:close")).toBe(true);
  });

  it("handles /c #FF2E63 inside a forum topic (message_thread_id), sends recolored sticker with URL button, and enforces group cooldown", async () => {
    const sampleLottie = {
      v: "5.7.4",
      fr: 60,
      ip: 0,
      op: 60,
      w: 512,
      h: 512,
      layers: [
        {
          ty: 4,
          nm: "DuckBody",
          shapes: [{ ty: "fl", c: { a: 0, k: [1, 0.8353, 0.1529, 1] } }],
        },
      ],
    };
    const cs = new CompressionStream("gzip");
    const writer = cs.writable.getWriter();
    await writer.write(new TextEncoder().encode(JSON.stringify(sampleLottie)));
    await writer.close();
    const tgsBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());

    let sentThreadId = "";
    let sentMarkupRaw = "";
    let deletedMsgId = 0;

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.includes("api.github.com/repos/") && url.includes("assets/group-settings.json")) {
        return Response.json({
          sha: "group-store-sha",
          content: btoa(JSON.stringify({ version: 1, updatedAt: Date.now(), groups: {} })),
        });
      }
      if (url.includes("/getFile")) {
        return new Response(JSON.stringify({ ok: true, result: { file_id: "grp_stk", file_path: "stickers/g.tgs" } }), { status: 200 });
      }
      if (url.includes("/file/bot") && url.includes("stickers/g.tgs")) {
        return new Response(tgsBytes, { status: 200 });
      }
      if (url.includes("/sendSticker") && init?.body instanceof FormData) {
        sentThreadId = String(init.body.get("message_thread_id") || "");
        sentMarkupRaw = String(init.body.get("reply_markup") || "");
        return new Response(JSON.stringify({ ok: true, result: { message_id: 300 } }), { status: 200 });
      }
      if (url.includes("/deleteMessage")) {
        const b = JSON.parse(String(init?.body || "{}")) as { message_id?: number };
        deletedMsgId = b.message_id || 0;
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0, groupCooldownMs: 10000 });
    const reqPayload = {
      update_id: 952,
      message: {
        message_id: 61,
        message_thread_id: 42,
        chat: { id: -100777, type: "supergroup", title: "Forum" },
        from: { id: 909, first_name: "Reza" },
        text: "/c #FF2E63",
        reply_to_message: {
          message_id: 60,
          message_thread_id: 42,
          chat: { id: -100777, type: "supergroup" },
          sticker: {
            file_id: "grp_stk",
            file_unique_id: "gu1",
            type: "regular",
            width: 512,
            height: 512,
            is_animated: true,
            is_video: false,
            emoji: "🦆",
            set_name: "UtyaDuck",
          },
        },
      },
    };

    const r1 = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
        body: JSON.stringify(reqPayload),
      },
      TEST_ENV
    );
    expect(r1.status).toBe(200);
    const j1 = (await r1.json()) as { ok: boolean; handled: string; label: string };
    expect(j1.ok).toBe(true);
    expect(j1.handled).toBe("group_instant_recolor");
    expect(j1.label).toBe("#FF2E63");
    expect(sentThreadId).toBe("42");
    expect(sentMarkupRaw).not.toContain("web_app");
    expect(sentMarkupRaw).toContain("t.me/");

    const r2 = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
        body: JSON.stringify({ ...reqPayload, update_id: 953 }),
      },
      TEST_ENV
    );
    const j2 = (await r2.json()) as { handled: string };
    expect(j2.handled).toBe("group_cooldown");

    const r3 = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
        body: JSON.stringify({
          update_id: 954,
          callback_query: {
            id: "cb_close",
            from: { id: 909, first_name: "Reza" },
            message: { message_id: 305, chat: { id: -100777, type: "supergroup" } },
            data: "nav:close",
          },
        }),
      },
      TEST_ENV
    );
    expect(r3.status).toBe(200);
    expect(deletedMsgId).toBe(305);
  });
});

describe("Group & Supergroup Mode Phase 2 (v2.2.0) — /gsettings, /settheme & Collaborative /addtogroup Pack", () => {
  it("allows group admins to configure /gsettings & /settheme, blocks non-admins, and auto-applies default group theme on empty /c", async () => {
    const sampleLottie = {
      v: "5.7.4",
      fr: 60,
      ip: 0,
      op: 60,
      w: 512,
      h: 512,
      layers: [{ ty: 4, nm: "DuckBody", shapes: [{ ty: "fl", c: { a: 0, k: [1, 0.8353, 0.1529, 1] } }] }],
    };
    const cs = new CompressionStream("gzip");
    const writer = cs.writable.getWriter();
    await writer.write(new TextEncoder().encode(JSON.stringify(sampleLottie)));
    await writer.close();
    const tgsBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());

    let storedGroupFile: string | null = null;
    let stickerSent = false;
    let lastAlertText = "";

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.includes("api.github.com") && url.includes("group-settings.json")) {
        if ((init?.method || "GET") === "PUT") {
          const parsed = JSON.parse(String(init?.body || "{}")) as { content: string };
          storedGroupFile = parsed.content;
          return new Response(JSON.stringify({ content: { sha: "sha_g2" } }), { status: 200 });
        }
        if (!storedGroupFile) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
        return new Response(JSON.stringify({ sha: "sha_g1", content: storedGroupFile }), { status: 200 });
      }
      if (url.includes("/getChatMember")) {
        const b = JSON.parse(String(init?.body || "{}")) as { user_id: number };
        const status = b.user_id === 1001 ? "administrator" : "member";
        return new Response(JSON.stringify({ ok: true, result: { status, user: { id: b.user_id, first_name: "U" } } }), {
          status: 200,
        });
      }
      if (url.includes("/answerCallbackQuery")) {
        const b = JSON.parse(String(init?.body || "{}")) as { text?: string };
        lastAlertText = b.text || "";
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      }
      if (url.includes("/getFile")) {
        return new Response(JSON.stringify({ ok: true, result: { file_id: "stk_g", file_path: "stickers/g.tgs" } }), { status: 200 });
      }
      if (url.includes("/file/bot")) {
        return new Response(tgsBytes, { status: 200 });
      }
      if (url.includes("/sendSticker")) {
        stickerSent = true;
        return new Response(JSON.stringify({ ok: true, result: { message_id: 401 } }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0, groupCooldownMs: 0 });
    const postWh = (payload: Record<string, unknown>) =>
      app.request(
        "https://api.tgsstudio.local/webhook",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
          body: JSON.stringify(payload),
        },
        TEST_ENV
      );

    // 1. Non-admin blocked from /gsettings callback
    const rForb = await postWh({
      update_id: 970,
      callback_query: {
        id: "cb_g1",
        from: { id: 2002, first_name: "Member" },
        message: { message_id: 10, chat: { id: -100555, type: "supergroup", title: "Alpha" } },
        data: "gs:toggle_admins",
      },
    });
    expect(((await rForb.json()) as { handled: string }).handled).toBe("gs_forbidden");
    expect(lastAlertText).toContain("ادمین");

    // 2. Group admin sets default Hex theme via /settheme #C2E755
    const rTheme = await postWh({
      update_id: 971,
      message: {
        message_id: 11,
        chat: { id: -100555, type: "supergroup", title: "Alpha" },
        from: { id: 1001, first_name: "Admin" },
        text: "/settheme #C2E755",
      },
    });
    const jTheme = (await rTheme.json()) as { handled: string; theme: { query: string } };
    expect(jTheme.handled).toBe("settheme_updated");
    expect(jTheme.theme.query).toBe("#C2E755");
    expect(storedGroupFile).toBeTruthy();

    // 3. Regular member replies with empty /c -> auto-recolors using group's default theme!
    const rAuto = await postWh({
      update_id: 972,
      message: {
        message_id: 12,
        chat: { id: -100555, type: "supergroup", title: "Alpha" },
        from: { id: 2002, first_name: "Member" },
        text: "/c",
        reply_to_message: {
          message_id: 9,
          chat: { id: -100555, type: "supergroup" },
          sticker: {
            file_id: "stk_g",
            file_unique_id: "ug1",
            type: "regular",
            width: 512,
            height: 512,
            is_animated: true,
            is_video: false,
            emoji: "🦆",
          },
        },
      },
    });
    const jAuto = (await rAuto.json()) as { handled: string; label: string };
    expect(jAuto.handled).toBe("group_default_theme_recolor");
    expect(jAuto.label).toBe("#C2E755");
    expect(stickerSent).toBe(true);

    // 4. Admin toggles adminsOnly ON -> regular member's next /r is silently ignored
    const rAdmOnly = await postWh({
      update_id: 973,
      callback_query: {
        id: "cb_g2",
        from: { id: 1001, first_name: "Admin" },
        message: { message_id: 10, chat: { id: -100555, type: "supergroup", title: "Alpha" } },
        data: "gs:toggle_admins",
      },
    });
    expect(((await rAdmOnly.json()) as { adminsOnly: boolean }).adminsOnly).toBe(true);

    const rBlocked = await postWh({
      update_id: 974,
      message: {
        message_id: 13,
        chat: { id: -100555, type: "supergroup", title: "Alpha" },
        from: { id: 2002, first_name: "Member" },
        text: "/r",
      },
    });
    expect(((await rBlocked.json()) as { ignored: string }).ignored).toBe("group_admins_only");
  });

  it("builds a collaborative group sticker pack via /addtogroup (create + append) and shows it via /grouppack", async () => {
    const cs = new CompressionStream("gzip");
    const writer = cs.writable.getWriter();
    await writer.write(new TextEncoder().encode(JSON.stringify({ v: "5.7.4", fr: 60, ip: 0, op: 60, w: 512, h: 512, layers: [] })));
    await writer.close();
    const tgsBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());

    let createCalls = 0;
    let appendCalls = 0;
    let storedGroupFile: string | null = null;

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.includes("api.github.com") && url.includes("group-settings.json")) {
        if ((init?.method || "GET") === "PUT") {
          storedGroupFile = (JSON.parse(String(init?.body || "{}")) as { content: string }).content;
          return new Response(JSON.stringify({ content: { sha: "sha_p2" } }), { status: 200 });
        }
        if (!storedGroupFile) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
        return new Response(JSON.stringify({ sha: "sha_p1", content: storedGroupFile }), { status: 200 });
      }
      if (url.includes("/getChatMember")) {
        return new Response(JSON.stringify({ ok: true, result: { status: "creator", user: { id: 1001, first_name: "Owner" } } }), { status: 200 });
      }
      if (url.includes("/getFile")) {
        return new Response(JSON.stringify({ ok: true, result: { file_id: "stk_p", file_path: "stickers/p.tgs" } }), { status: 200 });
      }
      if (url.includes("/file/bot")) {
        return new Response(tgsBytes, { status: 200 });
      }
      if (url.includes("/createNewStickerSet")) {
        createCalls++;
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      }
      if (url.includes("/addStickerToSet")) {
        appendCalls++;
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0, groupCooldownMs: 0 });
    const postWh = (payload: Record<string, unknown>) =>
      app.request(
        "https://api.tgsstudio.local/webhook",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
          body: JSON.stringify(payload),
        },
        TEST_ENV
      );

    const mkAddMsg = (uid: number, arg: string) => ({
      update_id: uid,
      message: {
        message_id: uid,
        chat: { id: -100888, type: "supergroup", title: "Bushehr Squad" },
        from: { id: 1001, first_name: "Owner" },
        text: arg,
        reply_to_message: {
          message_id: 5,
          chat: { id: -100888, type: "supergroup" },
          sticker: {
            file_id: "stk_p",
            file_unique_id: "up1",
            type: "regular",
            width: 512,
            height: 512,
            is_animated: true,
            is_video: false,
            emoji: "🦆",
          },
        },
      },
    });

    const r1 = await postWh(mkAddMsg(980, "/addtogroup 🔥"));
    const j1 = (await r1.json()) as { handled: string; count: number; set_name: string };
    expect(j1.handled).toBe("group_pack_created");
    expect(j1.count).toBe(1);
    expect(createCalls).toBe(1);

    const r2 = await postWh(mkAddMsg(981, "/addtogroup ⚡"));
    const j2 = (await r2.json()) as { handled: string; count: number };
    expect(j2.handled).toBe("group_pack_appended");
    expect(j2.count).toBe(2);
    expect(appendCalls).toBe(1);

    const r3 = await postWh({
      update_id: 982,
      message: {
        message_id: 982,
        chat: { id: -100888, type: "supergroup", title: "Bushehr Squad" },
        from: { id: 3003, first_name: "Guest" },
        text: "/grouppack",
      },
    });
    const j3 = (await r3.json()) as { handled: string; set_name: string };
    expect(j3.handled).toBe("grouppack_shown");
    expect(j3.set_name).toBe(j1.set_name);
  });
});

describe("Pack Anatomy Brain & Natural Recoloring (v2.3.0)", () => {
  it("protects eyes, blush, mouth, and props instead of turning the entire sticker green on unknown packs", async () => {
    const bunnyLottie = {
      v: "5.7.4",
      fr: 60,
      ip: 0,
      op: 60,
      w: 512,
      h: 512,
      layers: [
        {
          ty: 4,
          nm: "BunnyBody",
          shapes: [
            { ty: "fl", nm: "BodyFill", c: { a: 0, k: [0.38, 0.72, 0.96, 1] } }, // #61B8F5 sky blue body
            { ty: "st", nm: "BodyStroke", c: { a: 0, k: [0.11, 0.36, 0.62, 1] } }, // #1C5C9E dark blue outline
            { ty: "fl", nm: "BodyFill2", c: { a: 0, k: [0.38, 0.72, 0.96, 1] } },
          ],
        },
        {
          ty: 4,
          nm: "FaceDetails",
          shapes: [
            { ty: "fl", nm: "EyePupil", c: { a: 0, k: [0, 0, 0, 1] } }, // #000000 protected
            { ty: "fl", nm: "EyeWhite", c: { a: 0, k: [1, 1, 1, 1] } }, // #FFFFFF protected
            { ty: "fl", nm: "CheekBlush", c: { a: 0, k: [0.98, 0.44, 0.52, 1] } }, // #FA7085 pink cheek -> MUST STAY PINK!
          ],
        },
      ],
    };

    const { analyzePackAnatomy, recolorLottieWithTemplate } = await import("../src/tgs-analyzer.js");
    const profile = analyzePackAnatomy([bunnyLottie], { setName: "BlueBunny", title: "Blue Bunny" });
    const bodyPart = profile.parts.find((p) => p.hex === "#61B8F5");
    const cheekPart = profile.parts.find((p) => p.hex === "#FA7085");
    const eyePart = profile.parts.find((p) => p.hex === "#000000");

    expect(bodyPart?.role).toBe("body");
    expect(cheekPart?.role).toBe("protected");
    expect(eyePart?.role).toBe("protected");

    const limeTemplate = {
      id: "cpt_global_duck_v10_cyber_neon_lime",
      name: "اردک نئون لایم",
      group: "🦆 اردک (Utya Duck)",
      description: "لایم",
      mode: "exact" as const,
      defaultTolerance: 3,
      previewColors: {
        body: "#A3E635",
        stroke: "#3F6212",
        highlight: "#ECFCCB",
        beak: "#84CC16",
        beakStroke: "#365314",
        beakHighlight: "#D9F99D",
        mouth: "#1A2E05",
      },
      mappings: [
        { id: "m1", source: "#FFD527", target: "#A3E635", tolerance: 3, enabled: true },
        { id: "m2", source: "#FA9016", target: "#3F6212", tolerance: 3, enabled: true },
      ],
      palette: [],
      isGlobal: true as const,
      createdAt: 1,
    };

    const { lottie: out, mutations } = recolorLottieWithTemplate(bunnyLottie, limeTemplate, profile);
    expect(mutations).toBeGreaterThan(0);
    const faceShapes = ((out.layers as Array<{ shapes: Array<{ nm: string; c: { k: number[] } }> }>)[1]).shapes;
    const cheekOut = faceShapes.find((s) => s.nm === "CheekBlush")!.c.k;
    // Pink cheek MUST NOT have turned green!
    expect(cheekOut[0]).toBeCloseTo(0.98, 2);
    expect(cheekOut[1]).toBeCloseTo(0.44, 2);
  });

  it("lets admin run /learn <pack>, cycle a color role, live-test, save to assets/pack-profiles.json, and serves /api/public/profiles", async () => {
    const sampleLottie = {
      v: "5.7.4",
      fr: 60,
      ip: 0,
      op: 60,
      w: 512,
      h: 512,
      layers: [
        {
          ty: 4,
          nm: "CatBody",
          shapes: [
            { ty: "fl", nm: "Fur", c: { a: 0, k: [0.95, 0.62, 0.28, 1] } },
            { ty: "st", nm: "Outline", c: { a: 0, k: [0.55, 0.28, 0.10, 1] } },
            { ty: "fl", nm: "Eye", c: { a: 0, k: [0, 0, 0, 1] } },
          ],
        },
      ],
    };
    const cs = new CompressionStream("gzip");
    const writer = cs.writable.getWriter();
    await writer.write(new TextEncoder().encode(JSON.stringify(sampleLottie)));
    await writer.close();
    const tgsBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());

    let savedProfilesB64: string | null = null;
    let testStickerSent = false;

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.includes("api.github.com") && url.includes("pack-profiles.json")) {
        if ((init?.method || "GET") === "PUT") {
          savedProfilesB64 = (JSON.parse(String(init?.body || "{}")) as { content: string }).content;
          return new Response(JSON.stringify({ content: { sha: "sha_prof_2" } }), { status: 200 });
        }
        if (!savedProfilesB64) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
        return new Response(JSON.stringify({ sha: "sha_prof_1", content: savedProfilesB64 }), { status: 200 });
      }
      if (url.includes("/getStickerSet")) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: {
              name: "GingerCatPack",
              title: "Ginger Cat",
              sticker_type: "regular",
              stickers: [
                { file_id: "cat_1", file_unique_id: "c1", type: "regular", width: 512, height: 512, is_animated: true, is_video: false, emoji: "🐱" },
              ],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("/getFile")) {
        return new Response(JSON.stringify({ ok: true, result: { file_id: "cat_1", file_path: "stickers/cat.tgs" } }), { status: 200 });
      }
      if (url.includes("/file/bot")) {
        return new Response(tgsBytes, { status: 200 });
      }
      if (url.includes("/sendSticker")) {
        testStickerSent = true;
        return new Response(JSON.stringify({ ok: true, result: { message_id: 700 } }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const postWh = (payload: Record<string, unknown>) =>
      app.request(
        "https://api.tgsstudio.local/webhook",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
          body: JSON.stringify(payload),
        },
        TEST_ENV
      );

    // 1. Admin runs /learn GingerCatPack
    const rLearn = await postWh({
      update_id: 990,
      message: {
        message_id: 500,
        chat: { id: 555001, type: "private" },
        from: { id: 555001, first_name: "Taha", username: "UndeadTalaei" },
        text: "/learn GingerCatPack",
      },
    });
    const jLearn = (await rLearn.json()) as { handled: string; set_name: string; parts: number };
    expect(jLearn.handled).toBe("learn_analyzed");
    expect(jLearn.set_name).toBe("GingerCatPack");
    expect(jLearn.parts).toBeGreaterThanOrEqual(3);

    // 2. Admin cycles color #0 role
    const rCyc = await postWh({
      update_id: 991,
      callback_query: {
        id: "cb_l1",
        from: { id: 555001, first_name: "Taha" },
        message: { message_id: 501, chat: { id: 555001, type: "private" } },
        data: "lrn:cyc:0",
      },
    });
    expect(((await rCyc.json()) as { handled: string }).handled).toBe("learn_role_cycled");

    // 3. Admin live-tests with obsidian
    const rTest = await postWh({
      update_id: 992,
      callback_query: {
        id: "cb_l2",
        from: { id: 555001, first_name: "Taha" },
        message: { message_id: 501, chat: { id: 555001, type: "private" } },
        data: "lrn:test:obsidian",
      },
    });
    expect(((await rTest.json()) as { handled: string }).handled).toBe("learn_test_sent");
    expect(testStickerSent).toBe(true);

    // 4. Admin saves profile to GitHub
    const rSave = await postWh({
      update_id: 993,
      callback_query: {
        id: "cb_l3",
        from: { id: 555001, first_name: "Taha" },
        message: { message_id: 501, chat: { id: 555001, type: "private" } },
        data: "lrn:save",
      },
    });
    const jSave = (await rSave.json()) as { handled: string; persisted: boolean };
    expect(jSave.handled).toBe("learn_saved");
    expect(jSave.persisted).toBe(true);
    expect(savedProfilesB64).toBeTruthy();

    // 5. Public endpoint serves learned profile without auth
    const rPub = await app.request("https://api.tgsstudio.local/api/public/profiles", {}, TEST_ENV);
    expect(rPub.status).toBe(200);
    const jPub = (await rPub.json()) as { ok: boolean; profiles: Array<{ setName: string }> };
    expect(jPub.ok).toBe(true);
    expect(jPub.profiles.some((p) => p.setName === "GingerCatPack")).toBe(true);
  });
});

describe("Pack-Exclusive Specialized Templates Generator (v2.4.0)", () => {
  it("generates 12 pack-exclusive templates for a Cherry pack where Red Cherry has a blue stem and protects eyes", async () => {
    const { generateSpecializedTemplatesForPack } = await import("../src/tgs-analyzer.js");
    const cherryProfile = {
      id: "pack_cherrypack",
      setName: "CherryPack",
      title: "آلبالو متحرک",
      icon: "🍒",
      sampleCount: 4,
      preserveProps: true,
      accentLabel: "چوب و برگ",
      fingerprint: ["#D91E36", "#8A0E22", "#34A853"],
      parts: [
        { hex: "#D91E36", role: "body" as const, coverage: 1, fillCount: 8, strokeCount: 0, label: "بدنه آلبالو" },
        { hex: "#8A0E22", role: "stroke" as const, coverage: 1, fillCount: 0, strokeCount: 6, label: "دورخط" },
        { hex: "#FF6B7B", role: "highlight" as const, coverage: 0.8, fillCount: 2, strokeCount: 0, label: "هایلایت" },
        { hex: "#34A853", role: "accent" as const, coverage: 1, fillCount: 3, strokeCount: 1, label: "چوب و برگ" },
        { hex: "#000000", role: "protected" as const, coverage: 1, fillCount: 2, strokeCount: 2, label: "چشم" },
      ],
      updatedAt: Date.now(),
    };

    const tpls = generateSpecializedTemplatesForPack(cherryProfile, "@UndeadTalaei");
    expect(tpls.length).toBe(12);
    expect(tpls.every((t) => t.targetPack === "CherryPack" && t.mode === "exact")).toBe(true);

    const redBlue = tpls.find((t) => t.id.includes("red_blue"))!;
    expect(redBlue).toBeTruthy();
    const stemRule = redBlue.mappings.find((m) => m.source === "#34A853");
    expect(stemRule?.target).toBe("#1DD6D6"); // Blue/cyan stem on red cherry!
    expect(redBlue.mappings.some((m) => m.source === "#000000")).toBe(false); // Eyes strictly protected!
  });

  it("handles lrn:gen atomically and shows ONLY CherryPack quick buttons when a CherryPack sticker is sent", async () => {
    const cherryLottie = {
      v: "5.7.4",
      fr: 60,
      ip: 0,
      op: 60,
      w: 512,
      h: 512,
      layers: [
        {
          ty: 4,
          nm: "Cherry",
          shapes: [
            { ty: "fl", nm: "Body", c: { a: 0, k: [0.85, 0.12, 0.21, 1] } },
            { ty: "st", nm: "Outline", c: { a: 0, k: [0.54, 0.05, 0.13, 1] } },
            { ty: "fl", nm: "Stem", c: { a: 0, k: [0.20, 0.66, 0.33, 1] } },
            { ty: "fl", nm: "Stem2", c: { a: 0, k: [0.20, 0.66, 0.33, 1] } },
            { ty: "fl", nm: "Eye", c: { a: 0, k: [0, 0, 0, 1] } },
          ],
        },
      ],
    };
    const cs = new CompressionStream("gzip");
    const writer = cs.writable.getWriter();
    await writer.write(new TextEncoder().encode(JSON.stringify(cherryLottie)));
    await writer.close();
    const tgsBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());

    let savedProfilesB64: string | null = null;
    let savedTemplatesB64: string | null = null;
    let lastPackKeyboard: Array<Array<Record<string, unknown>>> = [];

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.includes("api.github.com") && url.includes("pack-profiles.json")) {
        if ((init?.method || "GET") === "PUT") {
          savedProfilesB64 = (JSON.parse(String(init?.body || "{}")) as { content: string }).content;
          return new Response(JSON.stringify({ content: { sha: "p2" } }), { status: 200 });
        }
        if (!savedProfilesB64) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
        return new Response(JSON.stringify({ sha: "p1", content: savedProfilesB64 }), { status: 200 });
      }
      if (url.includes("api.github.com") && url.includes("global-templates.json")) {
        if ((init?.method || "GET") === "PUT") {
          savedTemplatesB64 = (JSON.parse(String(init?.body || "{}")) as { content: string }).content;
          return new Response(JSON.stringify({ content: { sha: "t2" } }), { status: 200 });
        }
        if (!savedTemplatesB64) {
          const seed = { version: 1, updatedAt: 1, templates: [{ id: "cpt_duck_1", name: "اردک سفید", targetPack: "UtyaDuck", group: "🦆 اردک", description: "", mode: "exact", defaultTolerance: 3, mappings: [], palette: [], isGlobal: true, createdAt: 1 }] };
          return new Response(JSON.stringify({ sha: "t0", content: Buffer.from(JSON.stringify(seed)).toString("base64") }), { status: 200 });
        }
        return new Response(JSON.stringify({ sha: "t1", content: savedTemplatesB64 }), { status: 200 });
      }
      if (url.includes("/getStickerSet")) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: {
              name: "CherryPack",
              title: "آلبالو",
              sticker_type: "regular",
              stickers: [{ file_id: "ch_1", file_unique_id: "chu1", type: "regular", width: 512, height: 512, is_animated: true, is_video: false, emoji: "🍒" }],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("/getFile")) {
        return new Response(JSON.stringify({ ok: true, result: { file_id: "ch_1", file_path: "stickers/ch.tgs" } }), { status: 200 });
      }
      if (url.includes("/file/bot")) {
        return new Response(tgsBytes, { status: 200 });
      }
      if (url.includes("/sendMessage")) {
        const b = JSON.parse(String(init?.body || "{}")) as { reply_markup?: { inline_keyboard?: Array<Array<Record<string, unknown>>> } };
        if (b.reply_markup?.inline_keyboard) lastPackKeyboard = b.reply_markup.inline_keyboard;
        return new Response(JSON.stringify({ ok: true, result: { message_id: 800 } }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const postWh = (payload: Record<string, unknown>) =>
      app.request(
        "https://api.tgsstudio.local/webhook",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
          body: JSON.stringify(payload),
        },
        TEST_ENV
      );

    // 1. Admin runs /learn CherryPack
    await postWh({
      update_id: 1010,
      message: {
        message_id: 600,
        chat: { id: 555001, type: "private" },
        from: { id: 555001, first_name: "Taha", username: "UndeadTalaei" },
        text: "/learn CherryPack",
      },
    });

    // 2. Admin clicks lrn:gen -> generates & commits 12 CherryPack-only templates!
    const rGen = await postWh({
      update_id: 1011,
      callback_query: {
        id: "cb_gen",
        from: { id: 555001, first_name: "Taha", username: "UndeadTalaei" },
        message: { message_id: 601, chat: { id: 555001, type: "private" } },
        data: "lrn:gen",
      },
    });
    const jGen = (await rGen.json()) as { handled: string; generated_count: number; set_name: string };
    expect(jGen.handled).toBe("learn_generated_pack_templates");
    expect(jGen.set_name).toBe("CherryPack");
    expect(jGen.generated_count).toBe(12);

    // 3. Regular user sends a CherryPack sticker -> quick buttons use CherryPack's rc:tpl:* (NO Duck presets!)
    await postWh({
      update_id: 1012,
      message: {
        message_id: 602,
        chat: { id: 999, type: "private" },
        from: { id: 999, first_name: "User" },
        sticker: {
          file_id: "ch_1",
          file_unique_id: "chu1",
          type: "regular",
          width: 512,
          height: 512,
          is_animated: true,
          is_video: false,
          emoji: "🍒",
          set_name: "CherryPack",
        },
      },
    });
    const flatBtns = lastPackKeyboard.flat();
    expect(flatBtns.some((b) => String(b.callback_data || "").startsWith("rc:tpl:"))).toBe(false); // old quick themes were replaced by the collection
    expect(flatBtns.some((b) => b.callback_data === "rc:obsidian")).toBe(false);
  });
});

describe("Vision Auto-Anatomy Engine (v2.5.0) — Gemini Vision + Isolated Color Map API", () => {
  it("automatically calls Gemini Vision with sticker thumbnails during /learn and shows clean simplified UI", async () => {
    const cherryLottie = {
      v: "5.7.4",
      fr: 60,
      ip: 0,
      op: 60,
      w: 512,
      h: 512,
      layers: [
        {
          ty: 4,
          nm: "Cherry",
          shapes: [
            { ty: "fl", nm: "Body", c: { a: 0, k: [0.85, 0.12, 0.21, 1] } }, // #D91F36
            { ty: "fl", nm: "Stem", c: { a: 0, k: [0.20, 0.66, 0.33, 1] } }, // #33A854
            { ty: "fl", nm: "Eye", c: { a: 0, k: [0, 0, 0, 1] } },
          ],
        },
      ],
    };
    const cs = new CompressionStream("gzip");
    const writer = cs.writable.getWriter();
    await writer.write(new TextEncoder().encode(JSON.stringify(cherryLottie)));
    await writer.close();
    const tgsBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());
    const fakeThumbBytes = new Uint8Array(64).fill(0x55);

    let visionCalled = false;
    let lastMsgText = "";
    let lastKeyboard: Array<Array<Record<string, unknown>>> = [];

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) {
        visionCalled = true;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        characterNameFa: "آلبالوی خندان",
                        icon: "🍒",
                        accentLabelFa: "چوب و برگ",
                        summaryFa: "دو آلبالوی قرمز براق با چوب سبز و چشم‌های مشکی که ثابت می‌مانند.",
                        parts: [
                          { hex: "#D91F36", role: "body", labelFa: "بدنه آلبالو" },
                          { hex: "#33A854", role: "accent", labelFa: "چوب و برگ" },
                          { hex: "#000000", role: "protected", labelFa: "چشم" },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/getStickerSet")) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: {
              name: "CherryVision",
              title: "Cherry",
              sticker_type: "regular",
              stickers: [
                {
                  file_id: "chv_1",
                  file_unique_id: "u_chv",
                  type: "regular",
                  width: 512,
                  height: 512,
                  is_animated: true,
                  is_video: false,
                  emoji: "🍒",
                  thumbnail: { file_id: "th_1", file_unique_id: "uth_1", width: 128, height: 128 },
                },
              ],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("/getFile")) {
        const b = JSON.parse(String(init?.body || "{}")) as { file_id: string };
        const fp = b.file_id === "th_1" ? "thumbnails/ch.webp" : "stickers/ch.tgs";
        return new Response(JSON.stringify({ ok: true, result: { file_id: b.file_id, file_path: fp } }), { status: 200 });
      }
      if (url.includes("/file/bot") && url.includes("thumbnails/ch.webp")) {
        return new Response(fakeThumbBytes, { status: 200, headers: { "Content-Type": "image/webp" } });
      }
      if (url.includes("/file/bot")) {
        return new Response(tgsBytes, { status: 200 });
      }
      if (url.includes("/sendMessage")) {
        const b = JSON.parse(String(init?.body || "{}")) as { text?: string; reply_markup?: { inline_keyboard?: Array<Array<Record<string, unknown>>> } };
        lastMsgText = b.text || "";
        if (b.reply_markup?.inline_keyboard) lastKeyboard = b.reply_markup.inline_keyboard;
        return new Response(JSON.stringify({ ok: true, result: { message_id: 901 } }), { status: 200 });
      }
      if (url.includes("api.github.com")) {
        return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };

    const envWithVision = { ...TEST_ENV, GEMINI_API_KEY: "test_gemini_key_123" };
    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const res = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": TEST_ENV.WEBHOOK_SECRET! },
        body: JSON.stringify({
          update_id: 1050,
          message: {
            message_id: 700,
            chat: { id: 555001, type: "private" },
            from: { id: 555001, first_name: "Taha", username: "UndeadTalaei" },
            text: "/learn CherryVision",
          },
        }),
      },
      envWithVision
    );
    expect(res.status).toBe(200);
    expect(visionCalled).toBe(true);
    expect(lastMsgText).toContain("AI Vision");
    expect(lastMsgText).toContain("آلبالوی خندان");
    expect(lastMsgText).toContain("چوب و برگ");
    // Simplified UI by default: no lrn:cyc:* HEX wall until admin taps lrn:manual!
    const flat = lastKeyboard.flat();
    expect(flat.some((b) => b.callback_data === "lrn:gen")).toBe(true);
    expect(flat.some((b) => b.callback_data === "lrn:manual")).toBe(true);
    expect(flat.some((b) => String(b.callback_data || "").startsWith("lrn:cyc:"))).toBe(false);
  });

  it("handles POST /api/admin/vision-analyze for Web App Isolated Color Map and blocks non-admins", async () => {
    let savedProf = false;
    let savedTpls = false;
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        characterNameFa: "قورباغه بامزه",
                        icon: "🐸",
                        accentLabelFa: "زبان و گونه",
                        summaryFa: "قورباغه سبز با چشم‌های درشت ثابت",
                        parts: [
                          { hex: "#38B000", role: "body", labelFa: "بدنه قورباغه" },
                          { hex: "#000000", role: "protected", labelFa: "چشم" },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes("api.github.com") && url.includes("pack-profiles.json")) {
        if ((init?.method || "GET") === "PUT") {
          savedProf = true;
          return new Response(JSON.stringify({ content: { sha: "vp2" } }), { status: 200 });
        }
        return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      }
      if (url.includes("api.github.com") && url.includes("global-templates.json")) {
        if ((init?.method || "GET") === "PUT") {
          savedTpls = true;
          return new Response(JSON.stringify({ content: { sha: "vt2" } }), { status: 200 });
        }
        return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };

    const envWithVision = { ...TEST_ENV, GEMINI_API_KEY: "test_gemini_key_123" };
    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const nowSec = Math.floor(Date.now() / 1000);
    const adminInit = await signInitDataForTest(
      { user: JSON.stringify({ id: 555001, first_name: "Taha", username: "UndeadTalaei" }), auth_date: String(nowSec) },
      TEST_ENV.BOT_TOKEN
    );
    const userInit = await signInitDataForTest(
      { user: JSON.stringify({ id: 999999, first_name: "Guest" }), auth_date: String(nowSec) },
      TEST_ENV.BOT_TOKEN
    );

    const rForb = await app.request(
      "https://api.tgsstudio.local/api/admin/vision-analyze",
      {
        method: "POST",
        headers: { Authorization: `tma ${userInit}`, "Content-Type": "application/json" },
        body: JSON.stringify({ setName: "FrogPack", imageBase64: "A".repeat(80), parts: [{ hex: "#38B000" }] }),
      },
      envWithVision
    );
    expect(rForb.status).toBe(403);

    const rOk = await app.request(
      "https://api.tgsstudio.local/api/admin/vision-analyze",
      {
        method: "POST",
        headers: { Authorization: `tma ${adminInit}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          setName: "FrogPack",
          title: "Frog",
          imageBase64: "data:image/png;base64," + "A".repeat(80),
          isIsolatedColorMap: true,
          autoSaveAndGenerate: true,
          parts: [
            { hex: "#38B000", fillCount: 5, strokeCount: 0, coverage: 1 },
            { hex: "#000000", fillCount: 2, strokeCount: 2, coverage: 1 },
          ],
        }),
      },
      envWithVision
    );
    expect(rOk.status).toBe(200);
    const jOk = (await rOk.json()) as { ok: boolean; generated_count: number; profile: { title: string; visionAnalyzed: boolean } };
    expect(jOk.ok).toBe(true);
    expect(jOk.profile.visionAnalyzed).toBe(true);
    expect(jOk.profile.title).toBe("قورباغه بامزه");
    expect(jOk.generated_count).toBe(12);
    expect(savedProf).toBe(true);
    expect(savedTpls).toBe(true);
  });
});

describe("3-Tone Accent Shading & UtyaDuck Corruption Guard (v2.6.0)", () => {
  it("preserves stem fill, highlight, and outline as 3 distinct tones in generateSpecializedTemplatesForPack", async () => {
    const { generateSpecializedTemplatesForPack } = await import("../src/tgs-analyzer.js");
    const hotCherry = {
      id: "pack_hotcherry",
      setName: "HotCherry",
      title: "گیلاس بازیگوش",
      icon: "🍒",
      sampleCount: 6,
      preserveProps: true,
      accentLabel: "ساقه گیلاس",
      fingerprint: ["#4D0F0A", "#F4226E", "#1DD6D6", "#FF5794"],
      parts: [
        { hex: "#F4226E", role: "body" as const, coverage: 1, fillCount: 35, strokeCount: 9, label: "بدنه" },
        { hex: "#4D0F0A", role: "stroke" as const, coverage: 1, fillCount: 58, strokeCount: 84, label: "دورخط" },
        { hex: "#C21C50", role: "shadow" as const, coverage: 1, fillCount: 18, strokeCount: 0, label: "سایه" },
        { hex: "#FF5794", role: "highlight" as const, coverage: 1, fillCount: 12, strokeCount: 0, label: "هایلایت" },
        { hex: "#1DD6D6", role: "accent" as const, coverage: 1, fillCount: 15, strokeCount: 4, label: "ساقه" },
        { hex: "#43FFFA", role: "accent" as const, coverage: 1, fillCount: 11, strokeCount: 1, label: "هایلایت ساقه" },
        { hex: "#00726F", role: "accent" as const, coverage: 1, fillCount: 0, strokeCount: 17, label: "دورخط ساقه" },
        { hex: "#FFFFFF", role: "protected" as const, coverage: 1, fillCount: 6, strokeCount: 24, label: "چشم" },
      ],
      updatedAt: Date.now(),
    };

    const tpls = generateSpecializedTemplatesForPack(hotCherry, "@UndeadTalaei");
    const gold = tpls.find((t) => t.id.includes("obsidian_gold"))!;
    const fillMap = gold.mappings.find((m) => m.source === "#1DD6D6")!;
    const hiMap = gold.mappings.find((m) => m.source === "#43FFFA")!;
    const strMap = gold.mappings.find((m) => m.source === "#00726F")!;

    expect(fillMap.target).toBe("#F5C443");
    expect(hiMap.target).toBe("#FFF6C4");
    expect(strMap.target).toBe("#9A6B11");
  });

  it("blocks non-Duck colors from accidentally overwriting the built-in UtyaDuck pack profile", async () => {
    const { PackProfileManager } = await import("../src/pack-store.js");
    const mgr = new PackProfileManager();
    await expect(
      mgr.upsertProfile(TEST_ENV, {
        id: "pack_utyaduck",
        setName: "UtyaDuck",
        title: "آلبالو",
        icon: "🍒",
        sampleCount: 1,
        preserveProps: true,
        fingerprint: ["#F4226E", "#4D0F0A"],
        parts: [{ hex: "#F4226E", role: "body", coverage: 1, fillCount: 5, strokeCount: 0 }],
        updatedAt: Date.now(),
      })
    ).rejects.toThrow(/UtyaDuck/);
  });
});

describe("v3.0.0 Overhaul — /ai Group Flow, Source-of-Truth, Pure Theme Names, aiAdminsOnly & Zero Leakage", () => {
  it("classifies bright body highlight (#FCEE21) as highlight (not stroke) in local anatomy fallback", () => {
    const duckLottie = {
      v: "5.7.0",
      fr: 30,
      ip: 0,
      op: 30,
      w: 512,
      h: 512,
      layers: [
        {
          nm: "Body",
          shapes: [
            { ty: "fl", c: { a: 0, k: [1, 213 / 255, 39 / 255, 1] } }, // #FFD527
            { ty: "fl", c: { a: 0, k: [1, 213 / 255, 39 / 255, 1] } },
            { ty: "st", c: { a: 0, k: [250 / 255, 144 / 255, 22 / 255, 1] } }, // #FA9016
            { ty: "st", c: { a: 0, k: [252 / 255, 238 / 255, 33 / 255, 1] } }, // #FCEE21 (bright highlight even on stroke!)
            { ty: "fl", c: { a: 0, k: [0, 0, 0, 1] } },
          ],
        },
      ],
    };
    const prof = analyzePackAnatomy([duckLottie], { setName: "UtyaDuckFull", title: "Utya Duck 2" });
    const hi = prof.parts.find((p) => p.hex.toUpperCase() === "#FCEE21");
    const st = prof.parts.find((p) => p.hex.toUpperCase() === "#FA9016");
    expect(hi?.role).toBe("highlight");
    expect(st?.role).toBe("stroke");
  });

  it("handles /ai in groups: shows all 12 pure theme names on known pack, enforces Source-of-Truth on reply to recolored sticker, and isolates random recolor", async () => {
    const cherryLottie = {
      v: "5.7.0",
      fr: 30,
      ip: 0,
      op: 30,
      w: 512,
      h: 512,
      layers: [
        {
          nm: "Cherry",
          shapes: [
            { ty: "fl", c: { a: 0, k: [0.957, 0.133, 0.431, 1] } }, // #F4226E body
            { ty: "st", c: { a: 0, k: [0.302, 0.059, 0.039, 1] } }, // #4D0F0A stroke
            { ty: "fl", c: { a: 0, k: [0.114, 0.839, 0.839, 1] } }, // #1DD6D6 stem accent
            { ty: "fl", c: { a: 0, k: [1, 1, 1, 1] } }, // #FFFFFF eye
          ],
        },
      ],
    };
    const cherryBytes = await compressLottieToTgs(cherryLottie);

    const hotCherryProfile = {
      id: "pack_hotcherry",
      setName: "HotCherry",
      title: "گیلاس بازیگوش",
      icon: "🍒",
      sampleCount: 6,
      preserveProps: true,
      accentLabel: "ساقه گیلاس",
      fingerprint: ["#F4226E", "#4D0F0A", "#1DD6D6"],
      parts: [
        { hex: "#F4226E", role: "body", coverage: 1, fillCount: 35, strokeCount: 0, label: "بدنه" },
        { hex: "#4D0F0A", role: "stroke", coverage: 1, fillCount: 0, strokeCount: 84, label: "دورخط" },
        { hex: "#1DD6D6", role: "accent", coverage: 1, fillCount: 15, strokeCount: 0, label: "ساقه" },
        { hex: "#FFFFFF", role: "protected", coverage: 1, fillCount: 6, strokeCount: 0, label: "چشم" },
      ],
      updatedAt: 1,
    };

    const fetchedFileIds: string[] = [];
    const sentStickers: Array<{ msgId: number; bytes: Uint8Array; markup: string }> = [];
    let lastKeyboard: Array<Array<{ text: string; callback_data?: string }>> = [];
    let msgSeq = 700;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("assets/pack-profiles.json")) {
        return new Response(JSON.stringify({ version: 1, updatedAt: 1, profiles: [hotCherryProfile] }), { status: 200 });
      }
      if (url.includes("assets/global-templates.json")) {
        return new Response(JSON.stringify({ version: 1, updatedAt: 1, templates: [] }), { status: 200 });
      }
      if (url.includes("assets/group-settings.json")) {
        return new Response(JSON.stringify({ version: 1, updatedAt: 1, groups: {} }), { status: 200 });
      }
      if (url.includes("/getFile")) {
        const body = JSON.parse(String(init?.body || "{}")) as { file_id: string };
        fetchedFileIds.push(body.file_id);
        return new Response(JSON.stringify({ ok: true, result: { file_id: body.file_id, file_path: `${body.file_id}.tgs` } }), { status: 200 });
      }
      if (url.includes("/file/bot")) {
        return new Response(new Blob([cherryBytes as BlobPart]), { status: 200 });
      }
      if (url.includes("/sendMessage")) {
        const body = JSON.parse(String(init?.body || "{}")) as { reply_markup?: { inline_keyboard?: typeof lastKeyboard } };
        lastKeyboard = body.reply_markup?.inline_keyboard || [];
        return new Response(JSON.stringify({ ok: true, result: { message_id: ++msgSeq } }), { status: 200 });
      }
      if (url.includes("/sendSticker")) {
        const fd = init?.body as FormData;
        const file = fd.get("sticker") as Blob;
        const arr = new Uint8Array(await file.arrayBuffer());
        const markup = String(fd.get("reply_markup") || "");
        const mid = ++msgSeq;
        sentStickers.push({ msgId: mid, bytes: arr, markup });
        return new Response(
          JSON.stringify({
            ok: true,
            result: {
              message_id: mid,
              sticker: { file_id: `recolored_file_${mid}`, file_unique_id: `uniq_${mid}`, is_animated: true, emoji: "🍒" },
            },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, groupCooldownMs: 0, msgLockMs: 0 });
    const env = { BOT_TOKEN: "test-token", BOT_USERNAME: "TGSColorStudioBot", WEBHOOK_SECRET: "test-webhook-secret" };

    // 1) /ai on known HotCherry sticker -> shows all 12 pure theme buttons without "گیلاس" or "اردک" prefix
    const rMenu = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "test-webhook-secret" },
        body: JSON.stringify({
          update_id: 9001,
          message: {
            message_id: 101,
            chat: { id: -1001234, type: "supergroup", title: "Test Group" },
            from: { id: 555, first_name: "Ali" },
            text: "/ai",
            reply_to_message: {
              message_id: 100,
              chat: { id: -1001234, type: "supergroup" },
              sticker: { file_id: "ORIG_CHERRY_RAW", file_unique_id: "orig_u1", is_animated: true, set_name: "HotCherry", emoji: "🍒" },
            },
          },
        }),
      },
      env
    );
    const jMenu = (await rMenu.json()) as { handled: string };
    expect(jMenu.handled).toBe("ai_known_picker");
    const flatMenu = lastKeyboard.flat();
    const themeBtns = flatMenu.filter((b) => String(b.callback_data || "").startsWith("ai:tpl:"));
    expect(themeBtns.length).toBe(12);
    expect(themeBtns.some((b) => b.text.includes("سایبرپانک"))).toBe(true);
    expect(themeBtns.some((b) => b.text.includes("اردک") || b.text.includes("گیلاس"))).toBe(false);

    // 2) Direct /ai سایبرپانک on original sticker
    const rCyber = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "test-webhook-secret" },
        body: JSON.stringify({
          update_id: 9002,
          message: {
            message_id: 102,
            chat: { id: -1001234, type: "supergroup", title: "Test Group" },
            from: { id: 555, first_name: "Ali" },
            text: "/ai سایبرپانک",
            reply_to_message: {
              message_id: 100,
              chat: { id: -1001234, type: "supergroup" },
              sticker: { file_id: "ORIG_CHERRY_RAW", file_unique_id: "orig_u1", is_animated: true, set_name: "HotCherry", emoji: "🍒" },
            },
          },
        }),
      },
      env
    );
    const jCyber = (await rCyber.json()) as { handled: string; label: string };
    expect(jCyber.handled).toBe("ai_direct_recolor");
    expect(jCyber.label).toBe("سایبرپانک");
    expect(sentStickers.length).toBe(1);
    const cyberMsgId = sentStickers[0].msgId;

    // 3) Reply "/ai کروم" ON THE RECOLORED CYBERPUNK STICKER -> MUST resolve back to ORIG_CHERRY_RAW (Source-of-Truth)!
    fetchedFileIds.length = 0;
    const rChrome = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "test-webhook-secret" },
        body: JSON.stringify({
          update_id: 9003,
          message: {
            message_id: 103,
            chat: { id: -1001234, type: "supergroup", title: "Test Group" },
            from: { id: 556, first_name: "Sara" },
            text: "/ai کروم",
            reply_to_message: {
              message_id: cyberMsgId,
              chat: { id: -1001234, type: "supergroup" },
              sticker: { file_id: `recolored_file_${cyberMsgId}`, file_unique_id: `uniq_${cyberMsgId}`, is_animated: true, emoji: "🍒" },
            },
          },
        }),
      },
      env
    );
    const jChrome = (await rChrome.json()) as { handled: string; label: string };
    expect(jChrome.handled).toBe("ai_direct_recolor");
    expect(jChrome.label).toBe("کروم یاسی");
    expect(fetchedFileIds).toEqual(["ORIG_CHERRY_RAW"]);
  });

  it("enforces aiAdminsOnly on /ai unknown pack analysis in groups and allows toggling via gs:toggle_ai_admins", async () => {
    const frogLottie = {
      v: "5.7.0",
      fr: 30,
      ip: 0,
      op: 30,
      w: 512,
      h: 512,
      layers: [
        {
          nm: "Frog",
          shapes: [
            { ty: "fl", c: { a: 0, k: [0.2, 0.78, 0.35, 1] } },
            { ty: "st", c: { a: 0, k: [0.08, 0.42, 0.16, 1] } },
            { ty: "fl", c: { a: 0, k: [0, 0, 0, 1] } },
          ],
        },
      ],
    };
    const frogBytes = await compressLottieToTgs(frogLottie);

    let lastKeyboard: Array<Array<{ text: string; callback_data?: string }>> = [];
    let lastAlert = "";
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("assets/pack-profiles.json")) {
        return new Response(JSON.stringify({ version: 1, updatedAt: 1, profiles: [] }), { status: 200 });
      }
      if (url.includes("assets/global-templates.json")) {
        return new Response(JSON.stringify({ version: 1, updatedAt: 1, templates: [] }), { status: 200 });
      }
      if (url.includes("assets/group-settings.json")) {
        return new Response(JSON.stringify({ version: 1, updatedAt: 1, groups: {} }), { status: 200 });
      }
      if (url.includes("/getChatMember")) {
        const body = JSON.parse(String(init?.body || "{}")) as { user_id: number };
        const status = body.user_id === 900 ? "administrator" : "member";
        return new Response(JSON.stringify({ ok: true, result: { status, user: { id: body.user_id, first_name: "U" } } }), { status: 200 });
      }
      if (url.includes("/getStickerSet")) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: {
              name: "GreenFrogPack",
              title: "Green Frog",
              sticker_type: "regular",
              stickers: [{ file_id: "FROG_1", file_unique_id: "fu1", is_animated: true, emoji: "🐸" }],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("/getFile")) {
        return new Response(JSON.stringify({ ok: true, result: { file_id: "FROG_1", file_path: "frog.tgs" } }), { status: 200 });
      }
      if (url.includes("/file/bot")) {
        return new Response(new Blob([frogBytes as BlobPart]), { status: 200 });
      }
      if (url.includes("/sendMessage") || url.includes("/editMessageText")) {
        const body = JSON.parse(String(init?.body || "{}")) as { reply_markup?: { inline_keyboard?: typeof lastKeyboard } };
        if (body.reply_markup?.inline_keyboard) lastKeyboard = body.reply_markup.inline_keyboard;
        return new Response(JSON.stringify({ ok: true, result: { message_id: 801 } }), { status: 200 });
      }
      if (url.includes("/answerCallbackQuery")) {
        const body = JSON.parse(String(init?.body || "{}")) as { text?: string };
        lastAlert = body.text || "";
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, groupCooldownMs: 0, msgLockMs: 0 });
    const env = { BOT_TOKEN: "test-token", BOT_USERNAME: "TGSColorStudioBot", WEBHOOK_SECRET: "test-webhook-secret" };

    // 1) Admin runs /ai on unknown GreenFrogPack -> gets ai:learn button
    const rUnk = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "test-webhook-secret" },
        body: JSON.stringify({
          update_id: 9101,
          message: {
            message_id: 201,
            chat: { id: -1009999, type: "supergroup", title: "Frog Group" },
            from: { id: 900, first_name: "Admin" },
            text: "/ai",
            reply_to_message: {
              message_id: 200,
              chat: { id: -1009999, type: "supergroup" },
              sticker: { file_id: "FROG_1", file_unique_id: "fu1", is_animated: true, set_name: "GreenFrogPack", emoji: "🐸" },
            },
          },
        }),
      },
      env
    );
    const jUnk = (await rUnk.json()) as { handled: string; can_analyze: boolean };
    expect(jUnk.handled).toBe("ai_unknown_pack");
    expect(jUnk.can_analyze).toBe(true);
    const learnBtn = lastKeyboard.flat().find((b) => String(b.callback_data || "").startsWith("ai:learn:"));
    expect(learnBtn).toBeTruthy();

    // 2) Non-admin tries clicking ai:learn -> blocked because aiAdminsOnly defaults to true!
    const rBlocked = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "test-webhook-secret" },
        body: JSON.stringify({
          update_id: 9102,
          callback_query: {
            id: "cb_block_ai",
            from: { id: 555, first_name: "Member" },
            data: learnBtn!.callback_data,
            message: { message_id: 801, chat: { id: -1009999, type: "supergroup", title: "Frog Group" } },
          },
        }),
      },
      env
    );
    expect(((await rBlocked.json()) as { handled: string }).handled).toBe("ai_learn_forbidden");
    expect(lastAlert).toContain("ادمین");

    // 3) Admin toggles gs:toggle_ai_admins -> opens AI analysis to all members!
    const rToggle = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "test-webhook-secret" },
        body: JSON.stringify({
          update_id: 9103,
          callback_query: {
            id: "cb_toggle_ai",
            from: { id: 900, first_name: "Admin" },
            data: "gs:toggle_ai_admins",
            message: { message_id: 801, chat: { id: -1009999, type: "supergroup", title: "Frog Group" } },
          },
        }),
      },
      env
    );
    const jToggle = (await rToggle.json()) as { handled: string; aiAdminsOnly: boolean };
    expect(jToggle.handled).toBe("gs_toggle_ai_admins");
    expect(jToggle.aiAdminsOnly).toBe(false);

    // 4) Now regular member clicks ai:learn -> succeeds, builds 12 canonical themes, opens 12-theme picker!
    const rLearnOk = await app.request(
      "https://api.tgsstudio.local/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "test-webhook-secret" },
        body: JSON.stringify({
          update_id: 9104,
          callback_query: {
            id: "cb_learn_ok",
            from: { id: 555, first_name: "Member" },
            data: learnBtn!.callback_data,
            message: { message_id: 801, chat: { id: -1009999, type: "supergroup", title: "Frog Group" } },
          },
        }),
      },
      env
    );
    const jLearnOk = (await rLearnOk.json()) as { handled: string; generated_count: number };
    expect(jLearnOk.handled).toBe("ai_learned_and_generated");
    expect(jLearnOk.generated_count).toBe(12);
    expect(lastKeyboard.flat().filter((b) => String(b.callback_data || "").startsWith("ai:tpl:")).length).toBe(12);
  });
});
