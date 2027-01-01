import type { Context } from "hono";
import type { AppEnv, AppVariables } from "./types.js";
import { BaleBotAdapter, handleBaleUpdate, verifyBaleWebhookSecret, type BaleUpdate } from "./bale-adapter.js";
import type { FetchLike } from "./telegram-api.js";

export async function handleBaleWebhookRequest(
  c: Context<{ Bindings: AppEnv; Variables: AppVariables }>,
  env: AppEnv,
  fetchImpl: FetchLike = fetch
): Promise<Response> {
  const baleEnv = env as AppEnv & {
    BALE_BOT_TOKEN?: string;
    BALE_API_BASE_URL?: string;
    BALE_WEBHOOK_SECRET?: string;
  };

  const secretHeader =
    c.req.header("X-Bale-Bot-Api-Secret-Token") ||
    c.req.header("X-Webhook-Secret") ||
    c.req.query("secret");

  if (!verifyBaleWebhookSecret(secretHeader, baleEnv.BALE_WEBHOOK_SECRET)) {
    return c.json({ ok: false, error: "Forbidden: invalid Bale webhook secret" }, 403);
  }

  const token = (baleEnv.BALE_BOT_TOKEN || "").trim();
  if (!token) {
    return c.json({ ok: false, error: "BALE_BOT_TOKEN is not configured" }, 500);
  }

  let update: BaleUpdate;
  try {
    update = (await c.req.json()) as BaleUpdate;
  } catch {
    return c.json({ ok: false, error: "Invalid JSON payload" }, 400);
  }

  const adapter = new BaleBotAdapter({
    token,
    baseUrl: baleEnv.BALE_API_BASE_URL,
    webhookSecret: baleEnv.BALE_WEBHOOK_SECRET,
  });

  const result = await handleBaleUpdate(update, adapter, undefined, fetchImpl);
  return c.json({ ok: true, ...result });
}
