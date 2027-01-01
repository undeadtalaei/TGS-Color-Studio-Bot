import { describe, expect, it } from "vitest";
import { GroupSettingsManager } from "../src/group-store.js";
import type { AppEnv } from "../src/types.js";
import type { FetchLike } from "../src/telegram-api.js";

const env = {
  BOT_TOKEN: "123:token",
  GITHUB_TOKEN: "github-token",
  GITHUB_REPO: "owner/repo",
  GITHUB_BRANCH: "main",
} as unknown as AppEnv;

describe("group settings availability", () => {
  it("fails closed when the remote settings store is unavailable", async () => {
    const manager = new GroupSettingsManager();
    const fetchImpl = (async () => new Response("temporarily unavailable", { status: 503 })) as FetchLike;

    const settings = await manager.getSettings(env, -100123, "Test Group", fetchImpl);

    expect(settings.enabled).toBe(false);
    expect(settings.adminsOnly).toBe(true);
    expect(settings.aiAdminsOnly).toBe(true);
  });

  it("keeps first-run defaults when the authenticated store confirms the file is missing", async () => {
    const manager = new GroupSettingsManager();
    const fetchImpl = (async () => new Response("not found", { status: 404 })) as FetchLike;

    const settings = await manager.getSettings(env, -100123, "New Group", fetchImpl);

    expect(settings.enabled).toBe(true);
    expect(settings.adminsOnly).toBe(false);
    expect(settings.aiAdminsOnly).toBe(true);
  });
});
