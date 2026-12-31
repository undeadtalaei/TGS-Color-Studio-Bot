import type { AppEnv } from "./types.js";
import type { FetchLike } from "./telegram-api.js";
import { openJson, sealJson } from "./private-store.js";
import { fromBase64Utf8, GITHUB_STORE_TIMEOUT_MS, toBase64Utf8, withTimeoutSignal } from "./store-utils.js";

export type WorkspacePalette = { name: string; body: string; outline: string; accent: string; light: string };
export type SavedWorkspacePalette = { id: string; name: string; palette: WorkspacePalette; createdAt: number };
export type UserWorkspace = {
  userId: number; createdAt: number; updatedAt: number;
  stats: { generated: number; assistant: number; applied: number; saved: number };
  savedPalettes: SavedWorkspacePalette[];
  personalStickerPack?: { name: string; title: string; count: number };
  history: Array<{ kind: "generated" | "assistant" | "applied" | "saved"; label: string; at: number }>;
};
type WorkspaceStore = { version: 1; updatedAt: number; users: Record<string, UserWorkspace> };
const STORE_PATH = "assets/user-workspaces.json";
const GH_API = "https://api.github.com";
const CACHE_TTL_MS = 20_000;

function emptyWorkspace(userId: number): UserWorkspace {
  const now = Date.now();
  return { userId, createdAt: now, updatedAt: now, stats: { generated: 0, assistant: 0, applied: 0, saved: 0 }, savedPalettes: [], history: [] };
}
function normalizeWorkspace(raw: unknown, userId: number): UserWorkspace {
  const base = emptyWorkspace(userId);
  if (!raw || typeof raw !== "object") return base;
  const value = raw as Partial<UserWorkspace>;
  const stats = value.stats || base.stats;
  return {
    ...base, ...value, userId,
    createdAt: Number(value.createdAt) || base.createdAt,
    updatedAt: Number(value.updatedAt) || base.updatedAt,
    stats: { generated: Math.max(0, Number(stats.generated) || 0), assistant: Math.max(0, Number(stats.assistant) || 0), applied: Math.max(0, Number(stats.applied) || 0), saved: Math.max(0, Number(stats.saved) || 0) },
    savedPalettes: (Array.isArray(value.savedPalettes) ? value.savedPalettes : []).filter((p) => p && typeof p.id === "string" && p.palette).slice(0, 30),\n    personalStickerPack: value.personalStickerPack && typeof value.personalStickerPack.name === "string" ? { name: value.personalStickerPack.name, title: String(value.personalStickerPack.title || "پک شخصی"), count: Math.max(0, Number(value.personalStickerPack.count) || 0) } : undefined,
    history: (Array.isArray(value.history) ? value.history : []).filter((h) => h && typeof h.label === "string").slice(-40) as UserWorkspace["history"],
  };
}

function emptyStore(): WorkspaceStore { return { version: 1, updatedAt: Date.now(), users: {} }; }

export class UserWorkspaceManager {
  private cache: WorkspaceStore | null = null;
  private cacheLoadedAt = 0;
  private lastSha: string | null = null;

  private async readStore(env: AppEnv, fetchImpl: FetchLike, force = false): Promise<{ store: WorkspaceStore; sha: string | null }> {
    const now = Date.now();
    if (!force && this.cache && now - this.cacheLoadedAt < CACHE_TTL_MS) return { store: this.cache, sha: this.lastSha };
    if (!env.GITHUB_TOKEN) { const store = this.cache || emptyStore(); this.cache = store; this.cacheLoadedAt = now; return { store, sha: null }; }
    const repo = (env.GITHUB_REPO || "undeadtalaei/TGS-Color-Studio").trim();
    const branch = (env.GITHUB_BRANCH || "main").trim();
    try {
      const response = await fetchImpl(GH_API + "/repos/" + repo + "/contents/" + STORE_PATH + "?ref=" + encodeURIComponent(branch), {
        headers: { Authorization: "Bearer " + env.GITHUB_TOKEN, Accept: "application/vnd.github+json", "User-Agent": "tgs-color-studio-bot" },
        signal: withTimeoutSignal(GITHUB_STORE_TIMEOUT_MS),
      });
      if (response.status === 404) { const store = this.cache || emptyStore(); this.cache = store; this.cacheLoadedAt = now; this.lastSha = null; return { store, sha: null }; }
      if (!response.ok) throw new Error("Workspace read failed (" + response.status + ")");
      const data = await response.json() as { content?: string; sha?: string };
      const sealed = data.content ? JSON.parse(fromBase64Utf8(data.content)) : {};
      const opened = await openJson(sealed, env.BOT_TOKEN) as Partial<WorkspaceStore>;
      const store: WorkspaceStore = { version: 1, updatedAt: Number(opened.updatedAt) || now, users: opened.users && typeof opened.users === "object" ? opened.users : {} };
      this.cache = store; this.cacheLoadedAt = now; this.lastSha = data.sha || null;
      return { store, sha: this.lastSha };
    } catch { const fallback = this.cache || emptyStore(); this.cache = fallback; this.cacheLoadedAt = now; return { store: fallback, sha: this.lastSha }; }
  }

  private async writeStore(env: AppEnv, fetchImpl: FetchLike, store: WorkspaceStore, sha: string | null): Promise<boolean | number> {
    if (!env.GITHUB_TOKEN) return false;
    const repo = (env.GITHUB_REPO || "undeadtalaei/TGS-Color-Studio").trim();
    const branch = (env.GITHUB_BRANCH || "main").trim();
    const body: Record<string, unknown> = { message: "feat(bot): update encrypted personal studio workspace", content: toBase64Utf8(await sealJson(store, env.BOT_TOKEN)), branch };
    if (sha) body.sha = sha;
    const response = await fetchImpl(GH_API + "/repos/" + repo + "/contents/" + STORE_PATH, {
      method: "PUT", headers: { Authorization: "Bearer " + env.GITHUB_TOKEN, Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "tgs-color-studio-bot" }, body: JSON.stringify(body), signal: withTimeoutSignal(GITHUB_STORE_TIMEOUT_MS),
    });
    if (!response.ok) return response.status;
    const saved = await response.json().catch(() => null) as { content?: { sha?: string } } | null;
    if (saved && saved.content && saved.content.sha) this.lastSha = saved.content.sha;
    return true;
  }

  private async mutate(env: AppEnv, userId: number, updater: (workspace: UserWorkspace) => UserWorkspace, fetchImpl: FetchLike, attempt = 0): Promise<{ workspace: UserWorkspace; persisted: boolean }> {
    const result = await this.readStore(env, fetchImpl, true);
    const current = normalizeWorkspace(result.store.users[String(userId)], userId);
    const nextUser = { ...updater(current), userId, updatedAt: Date.now() };
    const nextStore: WorkspaceStore = { version: 1, updatedAt: Date.now(), users: { ...result.store.users, [String(userId)]: nextUser } };
    this.cache = nextStore; this.cacheLoadedAt = Date.now();
    if (!env.GITHUB_TOKEN) return { workspace: nextUser, persisted: false };
    try {
      const status = await this.writeStore(env, fetchImpl, nextStore, result.sha);
      if (status === true) return { workspace: nextUser, persisted: true };
      if ((status === 409 || status === 422) && attempt < 2) return this.mutate(env, userId, updater, fetchImpl, attempt + 1);
    } catch { /* Keep in-memory state if remote persistence is temporarily unavailable. */ }
    return { workspace: nextUser, persisted: false };
  }

  async getWorkspace(env: AppEnv, userId: number, fetchImpl: FetchLike): Promise<UserWorkspace> {
    const result = await this.readStore(env, fetchImpl);
    return normalizeWorkspace(result.store.users[String(userId)], userId);
  }

  async recordActivity(env: AppEnv, userId: number, kind: "generated" | "assistant" | "applied", label: string, fetchImpl: FetchLike): Promise<{ workspace: UserWorkspace; persisted: boolean }> {
    return this.mutate(env, userId, (current) => ({
      ...current, stats: { ...current.stats, [kind]: current.stats[kind] + 1 },
      history: [...current.history, { kind, label: label.slice(0, 80), at: Date.now() }].slice(-40),
    }), fetchImpl);
  }

  async savePalette(env: AppEnv, userId: number, palette: WorkspacePalette, fetchImpl: FetchLike): Promise<{ workspace: UserWorkspace; persisted: boolean; saved: SavedWorkspacePalette }> {
    const saved: SavedWorkspacePalette = { id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: palette.name.slice(0, 48) || "تم شخصی", palette, createdAt: Date.now() };
    const result = await this.mutate(env, userId, (current) => ({
      ...current, stats: { ...current.stats, saved: current.stats.saved + 1 },
      savedPalettes: [saved, ...current.savedPalettes].slice(0, 30),
      history: [...current.history, { kind: "saved" as const, label: saved.name, at: Date.now() }].slice(-40),
    }), fetchImpl);
    return { ...result, saved };
  }


  async setPersonalStickerPack(env: AppEnv, userId: number, pack: { name: string; title: string; count: number }, fetchImpl: FetchLike): Promise<{ workspace: UserWorkspace; persisted: boolean }> {
    return this.mutate(env, userId, (current) => ({ ...current, personalStickerPack: { name: pack.name, title: pack.title.slice(0, 64), count: Math.max(0, pack.count) } }), fetchImpl);
  }
\n  async deletePalette(env: AppEnv, userId: number, paletteId: string, fetchImpl: FetchLike): Promise<{ workspace: UserWorkspace; persisted: boolean; removed: boolean }> {
    let removed = false;
    const result = await this.mutate(env, userId, (current) => {
      const next = current.savedPalettes.filter((p) => p.id !== paletteId);
      removed = next.length !== current.savedPalettes.length;
      return { ...current, savedPalettes: next };
    }, fetchImpl);
    return { ...result, removed };
  }
}
