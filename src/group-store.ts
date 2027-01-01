import type { AppEnv, GroupSettings, GroupSettingsStore } from "./types.js";
import type { FetchLike } from "./telegram-api.js";

import { isSealed, openJson, sealJson } from "./private-store.js";
import { fromBase64Utf8, GITHUB_STORE_TIMEOUT_MS, toBase64Utf8, withTimeoutSignal } from "./store-utils.js";

const DEFAULT_GITHUB_REPO = "undeadtalaei/TGS-Color-Studio";
const DEFAULT_GITHUB_BRANCH = "main";
const GROUP_STORE_PATH = "assets/group-settings.json";
const GH_API_BASE = "https://api.github.com";
const GH_RAW_BASE = "https://raw.githubusercontent.com";
const CACHE_TTL_MS = 30_000;

function cleanGroupThemeLabel(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return s;
  const bulletIdx = s.lastIndexOf("•");
  if (bulletIdx >= 0 && bulletIdx < s.length - 1) {
    const after = s.slice(bulletIdx + 1).trim();
    // Preserve dual-color names like "قرمز • آبی" while stripping "گیلاس بازیگوش • سایبرپانک"
    const before = s.slice(0, bulletIdx).trim();
    if (before !== "قرمز" && after.length >= 2) return after;
  }
  return s.replace(/^اردک\s+/u, "").trim() || s;
}

export function defaultGroupSettings(chatId: number, title?: string): GroupSettings {
  return {
    chatId,
    title,
    enabled: true,
    cooldownSec: 8,
    adminsOnly: false,
    aiAdminsOnly: true,
    defaultTheme: null,
    groupPack: null,
    updatedAt: 0,
  };
}

function normalizeStore(raw: unknown): GroupSettingsStore {
  if (!raw || typeof raw !== "object") {
    return { version: 1, updatedAt: Date.now(), groups: {} };
  }
  const obj = raw as Partial<GroupSettingsStore>;
  const groups: Record<string, GroupSettings> = {};
  if (obj.groups && typeof obj.groups === "object") {
    for (const [k, v] of Object.entries(obj.groups)) {
      if (!v || typeof v !== "object") continue;
      const cid = Number(v.chatId || k);
      if (!Number.isFinite(cid)) continue;
      groups[String(cid)] = {
        ...defaultGroupSettings(cid, v.title),
        ...v,
        chatId: cid,
        enabled: v.enabled !== false,
        cooldownSec: Math.max(0, Math.min(120, Number.isFinite(Number(v.cooldownSec ?? 8)) ? Number(v.cooldownSec ?? 8) : 8)),
        adminsOnly: Boolean(v.adminsOnly),
        aiAdminsOnly: v.aiAdminsOnly !== false,
        defaultTheme: v.defaultTheme
          ? {
              ...v.defaultTheme,
              label: cleanGroupThemeLabel(v.defaultTheme.label),
            }
          : null,
      };
    }
  }
  return {
    version: Number(obj.version) || 1,
    updatedAt: Number(obj.updatedAt) || Date.now(),
    groups,
  };
}

export class GroupSettingsManager {
  private cache: GroupSettingsStore | null = null;
  private cacheLoadedAt = 0;
  private lastSha: string | null = null;

  private async fetchRemoteStore(
    env: AppEnv,
    fetchImpl: FetchLike,
    force = false
  ): Promise<{ store: GroupSettingsStore; sha: string | null }> {
    const now = Date.now();
    if (!force && this.cache && now - this.cacheLoadedAt < CACHE_TTL_MS) {
      return { store: this.cache, sha: this.lastSha };
    }
    const repo = (env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
    const branch = (env.GITHUB_BRANCH || DEFAULT_GITHUB_BRANCH).trim();

    try {
      if (env.GITHUB_TOKEN) {
        const url = `${GH_API_BASE}/repos/${repo}/contents/${GROUP_STORE_PATH}?ref=${encodeURIComponent(branch)}`;
        const res = await fetchImpl(url, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${env.GITHUB_TOKEN}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "tgs-color-studio-bot",
          },
          signal: withTimeoutSignal(GITHUB_STORE_TIMEOUT_MS),
        });
        if (res.status === 404) {
          const empty = this.cache || normalizeStore(null);
          this.cache = empty;
          this.cacheLoadedAt = now;
          this.lastSha = null;
          return { store: empty, sha: null };
        }
        if (!res.ok) throw new Error(`Group store read failed (HTTP ${res.status})`);
        const data = (await res.json()) as { content?: string; sha?: string };
        if (typeof data.content !== "string") throw new Error("Group store response did not include content");
        const parsed = JSON.parse(fromBase64Utf8(data.content));
        const normalized = normalizeStore(await openJson(parsed, env.BOT_TOKEN));
        this.cache = normalized;
        this.cacheLoadedAt = now;
        this.lastSha = data.sha || null;
        // One-time migration of a file that is still readable by anyone.
        if (!isSealed(parsed) && data.sha && Object.keys(normalized.groups).length > 0) {
          await this.writeStore(env, fetchImpl, normalized, data.sha, "chore(groups): encrypt group data").catch(() => false);
        }
        return { store: normalized, sha: this.lastSha };
      }

      const rawUrl = `${GH_RAW_BASE}/${repo}/${encodeURIComponent(branch)}/${GROUP_STORE_PATH}?t=${Math.floor(now / 15000)}`;
      const res = await fetchImpl(rawUrl, { method: "GET", signal: withTimeoutSignal(GITHUB_STORE_TIMEOUT_MS) });
      // Without a token, a 404 can mean a private/unreadable repository, not an empty settings file.
      if (res.status === 404) throw new Error("Group store is not publicly readable and GITHUB_TOKEN is missing");
      if (!res.ok) throw new Error(`Group store read failed (HTTP ${res.status})`);
      const parsed = await res.json();
      if (!parsed || typeof parsed !== "object" || !("groups" in parsed || isSealed(parsed))) {
        throw new Error("Invalid group store payload");
      }
      const normalized = normalizeStore(await openJson(parsed, env.BOT_TOKEN));
      this.cache = normalized;
      this.cacheLoadedAt = now;
      return { store: normalized, sha: null };
    } catch (error) {
      // A previously verified cache is safe to use; never replace an unreadable store with permissive defaults.
      if (this.cache) return { store: this.cache, sha: this.lastSha };
      throw new Error("Group settings unavailable; access is denied until settings can be verified", { cause: error });
    }
  }

  private async writeStore(
    env: AppEnv,
    fetchImpl: FetchLike,
    store: GroupSettingsStore,
    sha: string | null,
    commitMessage: string
  ): Promise<true | number> {
    const repo = (env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
    const branch = (env.GITHUB_BRANCH || DEFAULT_GITHUB_BRANCH).trim();
    const body: Record<string, unknown> = {
      message: commitMessage,
      content: toBase64Utf8(await sealJson(store, env.BOT_TOKEN)),
      branch,
    };
    if (sha) body.sha = sha;
    const res = await fetchImpl(`${GH_API_BASE}/repos/${repo}/contents/${GROUP_STORE_PATH}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "tgs-color-studio-bot",
      },
      body: JSON.stringify(body),
      signal: withTimeoutSignal(GITHUB_STORE_TIMEOUT_MS),
    });
    if (!res.ok) return res.status;
    const saved = (await res.json().catch(() => null)) as { content?: { sha?: string } } | null;
    if (saved?.content?.sha) this.lastSha = saved.content.sha;
    return true;
  }

  async getSettings(
    env: AppEnv,
    chatId: number,
    title?: string,
    fetchImpl: FetchLike = fetch
  ): Promise<GroupSettings> {
    let store: GroupSettingsStore;
    try {
      ({ store } = await this.fetchRemoteStore(env, fetchImpl, false));
    } catch {
      const cached = this.cache?.groups[String(chatId)];
      if (cached) return title && !cached.title ? { ...cached, title } : cached;
      // Unknown settings must not silently enable a group or unrestricted member access.
      return { ...defaultGroupSettings(chatId, title), enabled: false, adminsOnly: true, aiAdminsOnly: true };
    }
    const existing = store.groups[String(chatId)];
    if (!existing) return defaultGroupSettings(chatId, title);
    return title && !existing.title ? { ...existing, title } : existing;
  }

  async updateSettings(
    env: AppEnv,
    chatId: number,
    updater: (current: GroupSettings) => GroupSettings,
    commitMessage: string,
    fetchImpl: FetchLike = fetch,
    attempt = 0
  ): Promise<{ settings: GroupSettings; persisted: boolean }> {
    const { store, sha } = await this.fetchRemoteStore(env, fetchImpl, true);
    const cur = store.groups[String(chatId)] || defaultGroupSettings(chatId);
    const next: GroupSettings = {
      ...cur,
      ...updater(cur),
      chatId,
      updatedAt: Date.now(),
    };
    const nextStore: GroupSettingsStore = {
      version: 1,
      updatedAt: Date.now(),
      groups: {
        ...store.groups,
        [String(chatId)]: next,
      },
    };
    this.cache = nextStore;
    this.cacheLoadedAt = Date.now();

    if (!env.GITHUB_TOKEN) {
      return { settings: next, persisted: false };
    }

    try {
      const status = await this.writeStore(env, fetchImpl, nextStore, sha, commitMessage);
      if (status === true) return { settings: next, persisted: true };
      if ((status === 409 || status === 422) && attempt < 2) {
        return this.updateSettings(env, chatId, updater, commitMessage, fetchImpl, attempt + 1);
      }
    } catch {
      // Keep in-memory state if remote write fails transiently
    }
    return { settings: next, persisted: false };
  }
}
