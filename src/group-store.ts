import type { AppEnv, GroupSettings, GroupSettingsStore } from "./types.js";
import type { FetchLike } from "./telegram-api.js";

const DEFAULT_GITHUB_REPO = "undeadtalaei/TGS-Color-Studio";
const DEFAULT_GITHUB_BRANCH = "main";
const GROUP_STORE_PATH = "assets/group-settings.json";
const GH_API_BASE = "https://api.github.com";
const GH_RAW_BASE = "https://raw.githubusercontent.com";
const CACHE_TTL_MS = 30_000;

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64Utf8(b64: string): string {
  const clean = String(b64 || "").replace(/\s+/g, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function defaultGroupSettings(chatId: number, title?: string): GroupSettings {
  return {
    chatId,
    title,
    enabled: true,
    cooldownSec: 8,
    adminsOnly: false,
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
        cooldownSec: Math.max(0, Math.min(120, Number(v.cooldownSec ?? 8) || 8)),
        adminsOnly: Boolean(v.adminsOnly),
      };
    }
  }
  return {
    version: Number(obj.version) || 1,
    updatedAt: Number(obj.updatedAt) || Date.now(),
    groups,
  };
}

// The store lives in a public repo, so it is written encrypted (AES-GCM).
async function storeKey(env: AppEnv): Promise<CryptoKey> {
  const secret = `group-store:${env.GROUP_STORE_KEY || env.BOT_TOKEN}`;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const bytesToB64 = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(""));
const b64ToBytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function sealStore(env: AppEnv, store: GroupSettingsStore): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await storeKey(env),
    new TextEncoder().encode(JSON.stringify(store))
  );
  return JSON.stringify({ version: 2, iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(data)) }) + "\n";
}

/** Reads the encrypted format, and the legacy plain format so existing settings carry over. */
export async function openStore(env: AppEnv, raw: unknown): Promise<unknown> {
  const box = raw as { version?: number; iv?: string; data?: string } | null;
  if (!box || box.version !== 2 || !box.iv || !box.data) return raw;
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64ToBytes(box.iv) },
    await storeKey(env),
    b64ToBytes(box.data)
  );
  return JSON.parse(new TextDecoder().decode(plain));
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
        });
        if (res.status === 404) {
          const empty = this.cache || normalizeStore(null);
          this.cache = empty;
          this.cacheLoadedAt = now;
          this.lastSha = null;
          return { store: empty, sha: null };
        }
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as { content?: string; sha?: string } | null;
          if (data && typeof data.content === "string") {
            const parsed = await openStore(env, JSON.parse(fromBase64Utf8(data.content)));
            const normalized = normalizeStore(parsed);
            this.cache = normalized;
            this.cacheLoadedAt = now;
            this.lastSha = data.sha || null;
            return { store: normalized, sha: this.lastSha };
          }
        }
      } else {
        const rawUrl = `${GH_RAW_BASE}/${repo}/${encodeURIComponent(branch)}/${GROUP_STORE_PATH}?t=${Math.floor(now / 15000)}`;
        const res = await fetchImpl(rawUrl, { method: "GET" });
        if (res.ok) {
          const parsed = await openStore(env, await res.json().catch(() => null));
          if (parsed && typeof parsed === "object" && "groups" in parsed) {
            const normalized = normalizeStore(parsed);
            this.cache = normalized;
            this.cacheLoadedAt = now;
            return { store: normalized, sha: null };
          }
        }
      }
    } catch {
      // Non-fatal fallback to in-memory cache / defaults
    }

    const fallback = this.cache || normalizeStore(null);
    this.cache = fallback;
    this.cacheLoadedAt = now;
    return { store: fallback, sha: this.lastSha };
  }

  async getSettings(
    env: AppEnv,
    chatId: number,
    title?: string,
    fetchImpl: FetchLike = fetch
  ): Promise<GroupSettings> {
    const { store } = await this.fetchRemoteStore(env, fetchImpl, false);
    const existing = store.groups[String(chatId)];
    if (!existing) return defaultGroupSettings(chatId, title);
    return title && !existing.title ? { ...existing, title } : existing;
  }

  async updateSettings(
    env: AppEnv,
    chatId: number,
    updater: (current: GroupSettings) => GroupSettings,
    commitMessage: string,
    fetchImpl: FetchLike = fetch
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
      const repo = (env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
      const branch = (env.GITHUB_BRANCH || DEFAULT_GITHUB_BRANCH).trim();
      const url = `${GH_API_BASE}/repos/${repo}/contents/${GROUP_STORE_PATH}`;
      const body: Record<string, unknown> = {
        message: commitMessage,
        content: toBase64Utf8(await sealStore(env, nextStore)),
        branch,
      };
      if (sha) body.sha = sha;
      const res = await fetchImpl(url, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${env.GITHUB_TOKEN}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "User-Agent": "tgs-color-studio-bot",
        },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const saved = (await res.json().catch(() => null)) as { content?: { sha?: string } } | null;
        if (saved?.content?.sha) this.lastSha = saved.content.sha;
        return { settings: next, persisted: true };
      }
    } catch {
      // Keep in-memory state if remote write fails transiently
    }
    return { settings: next, persisted: false };
  }
}
