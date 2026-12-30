import type { AppEnv, GlobalTemplate, GlobalTemplatesCatalog } from "./types.js";
import type { FetchLike } from "./telegram-api.js";
import { fromBase64Utf8, GITHUB_STORE_TIMEOUT_MS, toBase64Utf8, withTimeoutSignal } from "./store-utils.js";

const DEFAULT_GITHUB_REPO = "undeadtalaei/TGS-Color-Studio";
const DEFAULT_GITHUB_BRANCH = "main";
const CATALOG_PATH = "assets/global-templates.json";
const GH_API_BASE = "https://api.github.com";
const GH_RAW_BASE = "https://raw.githubusercontent.com";
const CATALOG_CACHE_TTL_MS = 25_000;

interface CachedGlobalCatalog {
  catalog: GlobalTemplatesCatalog;
  sha: string | null;
  loadedAt: number;
}

// Scoped per fetch implementation so unit tests with isolated mocks never share cache state.
const globalCatalogCacheByFetch = new WeakMap<FetchLike, Map<string, CachedGlobalCatalog>>();

function getFetchCache(fetchImpl: FetchLike): Map<string, CachedGlobalCatalog> {
  let map = globalCatalogCacheByFetch.get(fetchImpl);
  if (!map) {
    map = new Map<string, CachedGlobalCatalog>();
    globalCatalogCacheByFetch.set(fetchImpl, map);
  }
  return map;
}

function catalogCacheKey(env: AppEnv): string {
  const repo = (env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
  const branch = (env.GITHUB_BRANCH || DEFAULT_GITHUB_BRANCH).trim();
  return `${repo}::${branch}::${env.GITHUB_TOKEN ? "auth" : "raw"}`;
}

export function parseAdminIds(raw?: string): Set<number> {
  const set = new Set<number>();
  if (!raw) return set;
  for (const part of raw.split(/[\s,;]+/)) {
    const n = Number(part.trim());
    if (Number.isInteger(n) && n > 0) set.add(n);
  }
  return set;
}

export function isAdminUser(env: AppEnv, userId?: number): boolean {
  if (!userId) return false;
  return parseAdminIds(env.ADMIN_IDS).has(userId);
}

function emptyCatalog(): GlobalTemplatesCatalog {
  return { version: 1, updatedAt: Date.now(), templates: [] };
}

export function resolveTemplatePack(t: Partial<GlobalTemplate>): string | undefined {
  if (t.targetPack && String(t.targetPack).trim()) return String(t.targetPack).trim();
  if (t.previewType === "utya_duck" || /اردک|utya|duck/i.test(`${t.name || ""} ${t.group || ""}`)) {
    return "UtyaDuck";
  }
  return undefined;
}

function normalizeCatalog(raw: unknown): GlobalTemplatesCatalog {
  if (!raw || typeof raw !== "object") return emptyCatalog();
  const obj = raw as Partial<GlobalTemplatesCatalog>;
  const list = Array.isArray(obj.templates)
    ? obj.templates
        .filter((t) => t && typeof t === "object" && t.id && t.name)
        .map((t) => {
          const tp = resolveTemplatePack(t as Partial<GlobalTemplate>);
          return tp ? { ...(t as GlobalTemplate), targetPack: tp } : (t as GlobalTemplate);
        })
    : [];
  return {
    version: Number(obj.version) || 1,
    updatedAt: Number(obj.updatedAt) || Date.now(),
    templates: list as GlobalTemplate[],
  };
}

export async function readGlobalCatalog(
  env: AppEnv,
  fetchImpl: FetchLike = fetch,
  force = false
): Promise<{ catalog: GlobalTemplatesCatalog; sha: string | null }> {
  const cache = getFetchCache(fetchImpl);
  const key = catalogCacheKey(env);
  const now = Date.now();
  if (!force) {
    const hit = cache.get(key);
    if (hit && now - hit.loadedAt < CATALOG_CACHE_TTL_MS) {
      return { catalog: hit.catalog, sha: hit.sha };
    }
  }

  const repo = (env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
  const branch = (env.GITHUB_BRANCH || DEFAULT_GITHUB_BRANCH).trim();

  if (env.GITHUB_TOKEN) {
    const url = `${GH_API_BASE}/repos/${repo}/contents/${CATALOG_PATH}?ref=${encodeURIComponent(branch)}`;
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
      const result = { catalog: emptyCatalog(), sha: null };
      cache.set(key, { ...result, loadedAt: now });
      return result;
    }
    if (!res.ok) {
      throw new Error(`GitHub read failed (HTTP ${res.status})`);
    }
    const data = (await res.json()) as { content?: string; sha?: string };
    const decoded = data.content ? JSON.parse(fromBase64Utf8(data.content)) : emptyCatalog();
    const result = { catalog: normalizeCatalog(decoded), sha: data.sha || null };
    cache.set(key, { ...result, loadedAt: now });
    return result;
  }

  const rawUrl = `${GH_RAW_BASE}/${repo}/${encodeURIComponent(branch)}/${CATALOG_PATH}?t=${Math.floor(now / 15000)}`;
  const res = await fetchImpl(rawUrl, { method: "GET", signal: withTimeoutSignal(GITHUB_STORE_TIMEOUT_MS) });
  if (res.status === 404) {
    const result = { catalog: emptyCatalog(), sha: null };
    cache.set(key, { ...result, loadedAt: now });
    return result;
  }
  if (!res.ok) {
    throw new Error(`Global templates fetch failed (HTTP ${res.status})`);
  }
  const parsed = await res.json().catch(() => emptyCatalog());
  const result = { catalog: normalizeCatalog(parsed), sha: null };
  cache.set(key, { ...result, loadedAt: now });
  return result;
}

async function writeGlobalCatalog(
  env: AppEnv,
  catalog: GlobalTemplatesCatalog,
  sha: string | null,
  commitMessage: string,
  fetchImpl: FetchLike = fetch
): Promise<{ ok: true; catalog: GlobalTemplatesCatalog } | { ok: false; conflict: boolean; error: string }> {
  if (!env.GITHUB_TOKEN) {
    throw new Error("GITHUB_TOKEN در تنظیمات Vercel ثبت نشده است (برای ذخیره دائمی قالب‌های جهانی لازم است)");
  }
  const repo = (env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
  const branch = (env.GITHUB_BRANCH || DEFAULT_GITHUB_BRANCH).trim();
  const url = `${GH_API_BASE}/repos/${repo}/contents/${CATALOG_PATH}`;

  const nextCatalog: GlobalTemplatesCatalog = {
    version: 1,
    updatedAt: Date.now(),
    templates: catalog.templates,
  };
  const body: Record<string, unknown> = {
    message: commitMessage,
    content: toBase64Utf8(JSON.stringify(nextCatalog, null, 2) + "\n"),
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
    signal: withTimeoutSignal(GITHUB_STORE_TIMEOUT_MS),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    return {
      ok: false,
      conflict: res.status === 409 || res.status === 422,
      error: `GitHub save failed (HTTP ${res.status}): ${errText.slice(0, 140)}`,
    };
  }
  const saved = (await res.json().catch(() => null)) as { content?: { sha?: string } } | null;
  const cache = getFetchCache(fetchImpl);
  const key = catalogCacheKey(env);
  if (saved?.content?.sha) {
    cache.set(key, { catalog: nextCatalog, sha: saved.content.sha, loadedAt: Date.now() });
  } else {
    cache.delete(key);
  }
  return { ok: true, catalog: nextCatalog };
}

export async function upsertGlobalTemplate(
  env: AppEnv,
  template: GlobalTemplate,
  fetchImpl: FetchLike = fetch,
  attempt = 0
): Promise<{ template: GlobalTemplate; catalog: GlobalTemplatesCatalog }> {
  const { catalog, sha } = await readGlobalCatalog(env, fetchImpl, true);
  const normKey = `${template.group.trim().toLowerCase()}::${template.name.trim().toLowerCase()}`;
  const existingIdx = catalog.templates.findIndex(
    (t) => t.id === template.id || `${t.group.trim().toLowerCase()}::${t.name.trim().toLowerCase()}` === normKey
  );
  const now = Date.now();
  const saved: GlobalTemplate = {
    ...template,
    id: existingIdx >= 0 ? catalog.templates[existingIdx].id : template.id,
    isGlobal: true,
    createdAt: existingIdx >= 0 ? catalog.templates[existingIdx].createdAt : template.createdAt || now,
    updatedAt: now,
  };

  const nextList = [...catalog.templates];
  if (existingIdx >= 0) nextList[existingIdx] = saved;
  else nextList.unshift(saved);

  const written = await writeGlobalCatalog(
    env,
    { ...catalog, templates: nextList },
    sha,
    `chore(templates): publish global template "${saved.name}"`,
    fetchImpl
  );
  if (!written.ok) {
    if (written.conflict && attempt < 2) {
      return upsertGlobalTemplate(env, template, fetchImpl, attempt + 1);
    }
    throw new Error(written.error);
  }
  return { template: saved, catalog: written.catalog };
}

export async function deleteGlobalTemplate(
  env: AppEnv,
  templateId: string,
  fetchImpl: FetchLike = fetch,
  attempt = 0
): Promise<{ removed: GlobalTemplate | null; catalog: GlobalTemplatesCatalog }> {
  const { catalog, sha } = await readGlobalCatalog(env, fetchImpl, true);
  const idx = catalog.templates.findIndex((t) => t.id === templateId);
  if (idx < 0) {
    return { removed: null, catalog };
  }
  const removed = catalog.templates[idx];
  const nextList = catalog.templates.filter((t) => t.id !== templateId);
  const written = await writeGlobalCatalog(
    env,
    { ...catalog, templates: nextList },
    sha,
    `chore(templates): remove global template "${removed.name}"`,
    fetchImpl
  );
  if (!written.ok) {
    if (written.conflict && attempt < 2) {
      return deleteGlobalTemplate(env, templateId, fetchImpl, attempt + 1);
    }
    throw new Error(written.error);
  }
  return { removed, catalog: written.catalog };
}

export async function upsertGlobalTemplatesBatch(
  env: AppEnv,
  incoming: GlobalTemplate[],
  commitMessage: string,
  fetchImpl: FetchLike = fetch,
  attempt = 0
): Promise<{ saved: GlobalTemplate[]; catalog: GlobalTemplatesCatalog }> {
  const { catalog, sha } = await readGlobalCatalog(env, fetchImpl, true);
  const now = Date.now();
  const nextList = [...catalog.templates];
  const saved: GlobalTemplate[] = [];

  for (let i = 0; i < incoming.length; i++) {
    const raw = incoming[i];
    const tp = resolveTemplatePack(raw);
    const tpl: GlobalTemplate = {
      ...raw,
      ...(tp ? { targetPack: tp } : {}),
      isGlobal: true,
    };
    const normKey = `${(tpl.targetPack || tpl.group).trim().toLowerCase()}::${tpl.name.trim().toLowerCase()}`;
    const existingIdx = nextList.findIndex(
      (t) =>
        t.id === tpl.id ||
        `${(resolveTemplatePack(t) || t.group).trim().toLowerCase()}::${t.name.trim().toLowerCase()}` === normKey
    );
    const entry: GlobalTemplate = {
      ...tpl,
      id: existingIdx >= 0 ? nextList[existingIdx].id : tpl.id,
      createdAt: existingIdx >= 0 ? nextList[existingIdx].createdAt : tpl.createdAt || now + i,
      updatedAt: now + i,
    };
    if (existingIdx >= 0) nextList[existingIdx] = entry;
    else nextList.push(entry);
    saved.push(entry);
  }

  const written = await writeGlobalCatalog(
    env,
    { ...catalog, templates: nextList },
    sha,
    commitMessage,
    fetchImpl
  );
  if (!written.ok) {
    if (written.conflict && attempt < 2) {
      return upsertGlobalTemplatesBatch(env, incoming, commitMessage, fetchImpl, attempt + 1);
    }
    throw new Error(written.error);
  }
  return { saved, catalog: written.catalog };
}
