#!/usr/bin/env node
/**
 * Registers the Telegram Bot Webhook + Mini App Menu Button in one command.
 * Usage:
 *   BOT_TOKEN=... PUBLIC_API_URL=... WEBHOOK_SECRET=... npm run setup:webhook
 */

const BOT_TOKEN = process.env.BOT_TOKEN?.trim();
const PUBLIC_API_URL = process.env.PUBLIC_API_URL?.trim().replace(/\/+$/, "");
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET?.trim() || "";
const MINI_APP_URL = (process.env.MINI_APP_URL || "https://undeadtalaei.github.io/TGS-Color-Studio/").trim();
const TG_API_BASE = "https://api.telegram.org";

if (!BOT_TOKEN || !PUBLIC_API_URL) {
  console.error("Missing required env vars: BOT_TOKEN and PUBLIC_API_URL");
  process.exit(1);
}

async function tg(method, body) {
  const res = await fetch(`${TG_API_BASE}/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.ok) {
    throw new Error(`${method} failed: ${JSON.stringify(json)}`);
  }
  return json.result;
}

const webhookUrl = `${PUBLIC_API_URL}/webhook`;
const menuUrl = new URL(MINI_APP_URL);
menuUrl.searchParams.set("api", PUBLIC_API_URL);

const webhookBody = {
  url: webhookUrl,
  allowed_updates: ["message", "inline_query", "callback_query", "my_chat_member"],
  drop_pending_updates: true,
};
if (WEBHOOK_SECRET) webhookBody.secret_token = WEBHOOK_SECRET;

await tg("setWebhook", webhookBody);
console.log("Webhook set:", webhookUrl);

await tg("setChatMenuButton", {
  menu_button: {
    type: "web_app",
    text: "🎨 TGS Studio",
    web_app: { url: menuUrl.toString() },
  },
});
console.log("Menu button set:", menuUrl.toString());

const info = await tg("getWebhookInfo", {});
console.log("Webhook status:", { url: info.url, pending_update_count: info.pending_update_count });
