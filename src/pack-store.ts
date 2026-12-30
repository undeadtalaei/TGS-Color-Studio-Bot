import type { AppEnv, PackProfile, PackProfilesCatalog } from "./types.js";
import type { FetchLike } from "./telegram-api.js";

const DEFAULT_GITHUB_REPO = "undeadtalaei/TGS-Color-Studio";
const DEFAULT_GITHUB_BRANCH = "main";
const PROFILES_PATH = "assets/pack-profiles.json";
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

export const BUILTIN_UTYA_PROFILE: PackProfile = {
  id: "pack_utyaduck",
  setName: "UtyaDuck",
  title: "Utya Duck (اردک زرد تلگرام)",
  icon: "🦆",
  sampleCount: 40,
  preserveProps: true,
  fingerprint: ["#FFD527", "#FA9016", "#FCEE21", "#FF5D1F"],
  parts: [
    { hex: "#FFD527", role: "body", coverage: 1, fillCount: 12, strokeCount: 0, label: "بدنه اصلی" },
    { hex: "#FA9016", role: "stroke", coverage: 1, fillCount: 2, strokeCount: 10, label: "دورخط بدنه" },
    { hex: "#FCEE21", role: "highlight", coverage: 0.9, fillCount: 4, strokeCount: 0, label: "هایلایت بدنه" },
    { hex: "#FF5D1F", role: "accent", coverage: 0.95, fillCount: 5, strokeCount: 0, label: "نوک" },
    { hex: "#CF3502", role: "protected", coverage: 0.9, fillCount: 1, strokeCount: 4, label: "دورخط نوک" },
    { hex: "#FFB484", role: "protected", coverage: 0.85, fillCount: 2, strokeCount: 0, label: "هایلایت نوک" },
    { hex: "#7D0909", role: "protected", coverage: 0.85, fillCount: 2, strokeCount: 1, label: "داخل دهان" },
    { hex: "#000000", role: "protected", coverage: 1, fillCount: 4, strokeCount: 4, label: "چشم و ابرو" },
    { hex: "#FFFFFF", role: "protected", coverage: 0.9, fillCount: 3, strokeCount: 0, label: "سفیدی چشم" },
  ],
  learnedBy: "system",
  updatedAt: 1798510000000,
};

function defaultCatalog(): PackProfilesCatalog {
  return {
    version: 1,
    updatedAt: Date.now(),
    profiles: [BUILTIN_UTYA_PROFILE],
  };
}

function normalizeCatalog(raw: unknown): PackProfilesCatalog {
  if (!raw || typeof raw !== "object") return defaultCatalog();
  const obj = raw as Partial<PackProfilesCatalog>;
  const list = Array.isArray(obj.profiles)
    ? obj.profiles.filter((p) => p && typeof p === "object" && p.id && p.setName && Array.isArray(p.parts))
    : [];
  const hasUtya = list.some((p) => p.setName.toLowerCase() === "utyaduck");
  return {
    version: Number(obj.version) || 1,
    updatedAt: Number(obj.updatedAt) || Date.now(),
    profiles: hasUtya ? (list as PackProfile[]) : [BUILTIN_UTYA_PROFILE, ...(list as PackProfile[])],
  };
}

function hexDistSq(a: string, b: string): number {
  const pa = a.replace(/^#/, "");
  const pb = b.replace(/^#/, "");
  if (pa.length !== 6 || pb.length !== 6) return 1e9;
  const dr = parseInt(pa.slice(0, 2), 16) - parseInt(pb.slice(0, 2), 16);
  const dg = parseInt(pa.slice(2, 4), 16) - parseInt(pb.slice(2, 4), 16);
  const db = parseInt(pa.slice(4, 6), 16) - parseInt(pb.slice(4, 6), 16);
  return dr * dr + dg * dg + db * db;
}

export class PackProfileManager {
  private cache: PackProfilesCatalog | null = null;
  private cacheLoadedAt = 0;
  private lastSha: string | null = null;

  async readCatalog(
    env: AppEnv,
    fetchImpl: FetchLike = fetch,
    force = false
  ): Promise<{ catalog: PackProfilesCatalog; sha: string | null }> {
    const now = Date.now();
    if (!force && this.cache && now - this.cacheLoadedAt < CACHE_TTL_MS) {
      return { catalog: this.cache, sha: this.lastSha };
    }
    const repo = (env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
    const branch = (env.GITHUB_BRANCH || DEFAULT_GITHUB_BRANCH).trim();

    try {
      if (env.GITHUB_TOKEN) {
        const url = `${GH_API_BASE}/repos/${repo}/contents/${PROFILES_PATH}?ref=${encodeURIComponent(branch)}`;
        const res = await fetchImpl(url, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${env.GITHUB_TOKEN}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "tgs-color-studio-bot",
          },
        });
        if (res.status === 404) {
          const def = this.cache || defaultCatalog();
          this.cache = def;
          this.cacheLoadedAt = now;
          this.lastSha = null;
          return { catalog: def, sha: null };
        }
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as { content?: string; sha?: string } | null;
          if (data && typeof data.content === "string") {
            const parsed = JSON.parse(fromBase64Utf8(data.content));
            const normalized = normalizeCatalog(parsed);
            this.cache = normalized;
            this.cacheLoadedAt = now;
            this.lastSha = data.sha || null;
            return { catalog: normalized, sha: this.lastSha };
          }
        }
      } else {
        const rawUrl = `${GH_RAW_BASE}/${repo}/${encodeURIComponent(branch)}/${PROFILES_PATH}?t=${Math.floor(now / 15000)}`;
        const res = await fetchImpl(rawUrl, { method: "GET" });
        if (res.ok) {
          const parsed = await res.json().catch(() => null);
          if (parsed && typeof parsed === "object") {
            const normalized = normalizeCatalog(parsed);
            this.cache = normalized;
            this.cacheLoadedAt = now;
            return { catalog: normalized, sha: null };
          }
        }
      }
    } catch {
      // Non-fatal fallback
    }

    const fallback = this.cache || defaultCatalog();
    this.cache = fallback;
    this.cacheLoadedAt = now;
    return { catalog: fallback, sha: this.lastSha };
  }

  async findProfile(
    env: AppEnv,
    opts: { setName?: string; stickerHexes?: string[] },
    fetchImpl: FetchLike = fetch
  ): Promise<PackProfile | null> {
    const { catalog } = await this.readCatalog(env, fetchImpl, false);
    const setLow = (opts.setName || "").trim().toLowerCase();
    if (setLow) {
      const byName = catalog.profiles.find((p) => p.setName.trim().toLowerCase() === setLow);
      if (byName) return byName;
    }
    const hexes = opts.stickerHexes || [];
    if (hexes.length > 0) {
      let best: PackProfile | null = null;
      let bestRatio = 0;
      for (const prof of catalog.profiles) {
        const fp = prof.fingerprint && prof.fingerprint.length > 0
          ? prof.fingerprint
          : prof.parts.filter((p) => p.role === "body" || p.role === "stroke").map((p) => p.hex);
        if (fp.length < 2) continue;
        let hits = 0;
        for (const fHex of fp) {
          if (hexes.some((h) => hexDistSq(h, fHex) <= 784)) hits++; // ~28 RGB distance
        }
        const ratio = hits / fp.length;
        if (hits >= 2 && ratio >= 0.65 && ratio > bestRatio) {
          bestRatio = ratio;
          best = prof;
        }
      }
      if (best) return best;
    }
    return null;
  }

  private async writeCatalog(
    env: AppEnv,
    catalog: PackProfilesCatalog,
    sha: string | null,
    commitMessage: string,
    fetchImpl: FetchLike
  ): Promise<{ catalog: PackProfilesCatalog; persisted: boolean }> {
    const next: PackProfilesCatalog = {
      version: 1,
      updatedAt: Date.now(),
      profiles: catalog.profiles,
    };
    this.cache = next;
    this.cacheLoadedAt = Date.now();
    if (!env.GITHUB_TOKEN) return { catalog: next, persisted: false };

    const repo = (env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
    const branch = (env.GITHUB_BRANCH || DEFAULT_GITHUB_BRANCH).trim();
    const url = `${GH_API_BASE}/repos/${repo}/contents/${PROFILES_PATH}`;
    const body: Record<string, unknown> = {
      message: commitMessage,
      content: toBase64Utf8(JSON.stringify(next, null, 2) + "\n"),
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
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`GitHub pack-profiles save failed (HTTP ${res.status}): ${errText.slice(0, 120)}`);
    }
    const saved = (await res.json().catch(() => null)) as { content?: { sha?: string } } | null;
    if (saved?.content?.sha) this.lastSha = saved.content.sha;
    return { catalog: next, persisted: true };
  }

  async upsertProfile(
    env: AppEnv,
    profile: PackProfile,
    fetchImpl: FetchLike = fetch
  ): Promise<{ profile: PackProfile; persisted: boolean; catalog: PackProfilesCatalog }> {
    if (profile.setName.trim().toLowerCase() === "utyaduck") {
      const hasDuckYellow = (profile.parts || []).some(
        (p) => hexDistSq(p.hex, "#FFD527") <= 1600 || hexDistSq(p.hex, "#FA9016") <= 1600
      );
      if (!hasDuckYellow) {
        throw new Error("محافظت سیستم: رنگ‌های این استیکر متعلق به اردک زرد (UtyaDuck) نیست؛ لطفاً با شناسه واقعی پک ذخیره کن.");
      }
    }
    const { catalog, sha } = await this.readCatalog(env, fetchImpl, true);
    const keyLow = profile.setName.trim().toLowerCase();
    const idx = catalog.profiles.findIndex(
      (p) => p.id === profile.id || p.setName.trim().toLowerCase() === keyLow
    );
    const saved: PackProfile = {
      ...profile,
      id: idx >= 0 ? catalog.profiles[idx].id : profile.id,
      updatedAt: Date.now(),
    };
    const nextList = [...catalog.profiles];
    if (idx >= 0) nextList[idx] = saved;
    else nextList.push(saved);

    const { catalog: written, persisted } = await this.writeCatalog(
      env,
      { ...catalog, profiles: nextList },
      sha,
      `feat(brain): learn pack anatomy profile for "${saved.setName}" (${saved.parts.length} parts)`,
      fetchImpl
    );
    return { profile: saved, persisted, catalog: written };
  }

  async deleteProfile(
    env: AppEnv,
    profileId: string,
    fetchImpl: FetchLike = fetch
  ): Promise<{ removed: PackProfile | null; catalog: PackProfilesCatalog }> {
    const { catalog, sha } = await this.readCatalog(env, fetchImpl, true);
    const idx = catalog.profiles.findIndex((p) => p.id === profileId);
    if (idx < 0) return { removed: null, catalog };
    const removed = catalog.profiles[idx];
    const nextList = catalog.profiles.filter((p) => p.id !== profileId);
    const { catalog: written } = await this.writeCatalog(
      env,
      { ...catalog, profiles: nextList },
      sha,
      `chore(brain): remove pack profile "${removed.setName}"`,
      fetchImpl
    );
    return { removed, catalog: written };
  }
}
