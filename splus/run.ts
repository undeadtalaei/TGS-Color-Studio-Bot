/**
 * Runs the whole bot on Soroush Plus from one machine inside Iran: long polling instead of
 * webhooks, and local JSON files in place of the GitHub storage.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createApp } from "../src/app.js";

const TOKEN = (process.env.BOT_TOKEN || process.argv[2] || "").trim();
const ADMIN_IDS = process.env.ADMIN_IDS || "";
const API = (process.env.SPLUS_API || "https://api.splus.ir").replace(/\/$/, "");
const DATA = process.env.DATA_DIR || "./splus-data";
if (!TOKEN) {
  console.error("اجرا:  BOT_TOKEN=توکن node splus-bot.mjs");
  process.exit(1);
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fileFor = (path: string) => `${DATA}/${path.replace(/[^A-Za-z0-9.-]+/g, "_")}`;

/** Answers the GitHub "contents" calls from disk. */
async function localStore(url: URL, init?: RequestInit): Promise<Response> {
  const path = url.pathname.split("/contents/")[1] || url.pathname.split("/main/")[1];
  if (!path) return json({ message: "not found" }, 404);
  const file = fileFor(decodeURIComponent(path));
  if (init?.method === "PUT") {
    const content = Buffer.from(JSON.parse(String(init.body)).content, "base64");
    await writeFile(file, content);
    return json({ content: { sha: "local" }, commit: { sha: "local" } });
  }
  try {
    const content = await readFile(file);
    if (url.hostname !== "api.github.com") return new Response(content);
    return json({ sha: "local", content: content.toString("base64"), encoding: "base64" });
  } catch {
    return json({ message: "not found" }, 404);
  }
}

const app = createApp({
  fetchImpl: (async (input: any, init?: RequestInit) => {
    const url = new URL(String(input?.url || input));
    if (url.hostname === "api.github.com" || url.hostname === "raw.githubusercontent.com") return localStore(url, init);
    // The bot calling its own queue endpoint stays in this process.
    if (url.hostname === "localhost") return app.request(url.pathname, init, env);
    if (url.hostname === "api.telegram.org") return fetch(API + url.pathname + url.search, init);
    return fetch(input, init);
  }) as typeof fetch,
});

const env = {
  BOT_TOKEN: TOKEN,
  ADMIN_IDS,
  WEBHOOK_SECRET: "local-polling",
  GITHUB_TOKEN: "local",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
};

async function call(method: string, body: unknown) {
  const res = await fetch(`${API}/bot${TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(40_000),
  });
  return (await res.json()) as { ok: boolean; result?: any; description?: string };
}

const handle = async (update: unknown) => {
  const res = await app.request(
    "http://localhost/webhook",
    { method: "POST", headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": env.WEBHOOK_SECRET }, body: JSON.stringify(update) },
    env
  );
  if (res.status >= 400) console.error("خطا در پردازش:", res.status, (await res.text()).slice(0, 300));
};

await mkdir(DATA, { recursive: true });
const me = await call("getMe", {});
if (!me.ok) {
  console.error("اتصال به سروش ناموفق بود:", me.description);
  process.exit(1);
}
console.log(`✅ وصل شد: @${me.result.username || me.result.first_name}`);
await call("deleteWebhook", {}).catch(() => undefined);

setInterval(() => void app.request("http://localhost/api/recolor/tick", { method: "POST" }, env), 30_000);

for (let offset = 0; ; ) {
  try {
    const updates = await call("getUpdates", { offset, timeout: 30 });
    if (!updates.ok) throw new Error(updates.description);
    for (const update of updates.result || []) {
      offset = update.update_id + 1;
      const sticker = update.message?.sticker || update.message?.reply_to_message?.sticker;
      // Shows what Soroush really sends for a sticker; animated support is what the bot depends on.
      if (sticker) console.log("استیکر:", JSON.stringify(sticker));
      handle(update).catch((err) => console.error(err));
    }
  } catch (err) {
    console.error("قطعی ارتباط، دوباره تلاش می‌کنم:", (err as Error).message);
    await new Promise((done) => setTimeout(done, 5000));
  }
}
