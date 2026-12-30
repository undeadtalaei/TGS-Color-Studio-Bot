import { describe, expect, it } from "vitest";
import { UserWorkspaceManager } from "../src/user-store.js";
import type { AppEnv } from "../src/types.js";
import type { FetchLike } from "../src/telegram-api.js";
const env = { BOT_TOKEN: "123:test", GITHUB_REPO: "example/repo" } as AppEnv;
const noNetwork: FetchLike = async () => { throw new Error("network should not be called without GITHUB_TOKEN"); };
describe("UserWorkspaceManager", () => {
  it("tracks activity and saved palettes without a remote token", async () => {
    const manager = new UserWorkspaceManager();
    const generated = await manager.recordActivity(env, 123, "generated", "غروب", noNetwork);
    expect(generated.persisted).toBe(false); expect(generated.workspace.stats.generated).toBe(1);
    const saved = await manager.savePalette(env, 123, { name: "غروب آرام", body: "#D97757", outline: "#5B3444", accent: "#F4C36A", light: "#FFE9C9" }, noNetwork);
    expect(saved.workspace.savedPalettes).toHaveLength(1); expect(saved.workspace.stats.saved).toBe(1);
    const read = await manager.getWorkspace(env, 123, noNetwork); expect(read.savedPalettes[0].name).toBe("غروب آرام");
  });
  it("keeps user workspaces isolated", async () => {
    const manager = new UserWorkspaceManager();
    await manager.recordActivity(env, 111, "applied", "تم آبی", noNetwork);
    const other = await manager.getWorkspace(env, 222, noNetwork);
    expect(other.stats.applied).toBe(0); expect(other.savedPalettes).toHaveLength(0);
  });
});
