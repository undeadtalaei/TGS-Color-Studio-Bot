import type { AnatomyRole, AppEnv, PackColorPart, PackProfile } from "./types.js";
import type { FetchLike } from "./telegram-api.js";
import { normalizeHex } from "./tgs-analyzer.js";

const DEFAULT_GEMINI_MODEL = "gemini-4-carbon";
const VALID_ROLES = new Set<AnatomyRole>([
  "body",
  "stroke",
  "shadow",
  "highlight",
  "accent",
  "protected",
]);

const VISION_CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const VISION_CACHE_MAX = 64;
const VISION_REQUEST_TIMEOUT_MS = 28000;

export interface VisionImageInput {
  mimeType: string;
  base64: string;
}

export interface VisionAnatomyResult {
  ok: boolean;
  profile: PackProfile;
  reason?: "missing_key" | "no_images" | "api_error" | "parse_error";
  error?: string;
  model?: string;
  cached?: boolean;
  latencyMs?: number;
}

interface RawGeminiAnatomyJson {
  characterNameFa?: string;
  icon?: string;
  accentLabelFa?: string;
  summaryFa?: string;
  parts?: Array<{
    hex?: string;
    role?: string;
    labelFa?: string;
  }>;
}

interface CachedVisionEntry {
  expiresAt: number;
  model: string;
  characterNameFa?: string;
  icon?: string;
  accentLabelFa?: string;
  summaryFa?: string;
  partsMap: Record<string, { role: AnatomyRole; labelFa?: string }>;
}

const visionCache = new Map<string, CachedVisionEntry>();
const visionInflight = new Map<string, Promise<VisionAnatomyResult>>();

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    for (let j = 0; j < sub.length; j++) bin += String.fromCharCode(sub[j]);
  }
  return btoa(bin);
}

export function guessImageMimeType(filePath?: string, headerMime?: string | null): string {
  if (headerMime && /^image\/(png|jpeg|jpg|webp|gif)/i.test(headerMime)) {
    return headerMime.split(";")[0].trim().toLowerCase().replace("image/jpg", "image/jpeg");
  }
  const low = (filePath || "").toLowerCase();
  if (low.endsWith(".png")) return "image/png";
  if (low.endsWith(".jpg") || low.endsWith(".jpeg")) return "image/jpeg";
  return "image/webp";
}

function fastHash(str: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}_${str.length}`;
}

function buildCacheKey(model: string, setName: string, images: VisionImageInput[], parts: PackColorPart[]): string {
  const imgSig = images
    .map((img) => `${img.mimeType}:${fastHash(img.base64.slice(0, 1024) + img.base64.slice(-1024))}`)
    .join("|");
  const hexSig = parts.slice(0, 12).map((p) => `${normalizeHex(p.hex)}:${p.fillCount}:${p.strokeCount}`).join(",");
  return `${model}::${setName.toLowerCase()}::${hexSig}::${imgSig}`;
}

function readCache(key: string): CachedVisionEntry | null {
  const entry = visionCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    visionCache.delete(key);
    return null;
  }
  // Refresh LRU order
  visionCache.delete(key);
  visionCache.set(key, entry);
  return entry;
}

function writeCache(key: string, entry: CachedVisionEntry): void {
  if (visionCache.size >= VISION_CACHE_MAX) {
    const oldestKey = visionCache.keys().next().value;
    if (oldestKey) visionCache.delete(oldestKey);
  }
  visionCache.set(key, entry);
}

function applyCachedToProfile(profile: PackProfile, cached: CachedVisionEntry): PackProfile {
  const updatedParts: PackColorPart[] = profile.parts.map((part) => {
    const hit = cached.partsMap[normalizeHex(part.hex)];
    if (!hit) return part;
    return {
      ...part,
      role: hit.role,
      label: hit.labelFa || part.label,
    };
  });
  const fingerprint = updatedParts
    .filter((p) => p.role === "body" || p.role === "stroke" || p.role === "accent" || p.role === "highlight")
    .slice(0, 4)
    .map((p) => p.hex);

  return {
    ...profile,
    title: cached.characterNameFa || profile.title,
    icon: cached.icon || profile.icon,
    accentLabel: cached.accentLabelFa || profile.accentLabel,
    parts: updatedParts,
    fingerprint: fingerprint.length >= 2 ? fingerprint : profile.fingerprint,
    visionAnalyzed: true,
    visionSummary: cached.summaryFa || profile.visionSummary,
    updatedAt: Date.now(),
  };
}

function buildVisionPrompt(profile: PackProfile, isIsolatedColorMap: boolean): string {
  const partLines = profile.parts
    .slice(0, 12)
    .map((p, i) => {
      const kind = p.strokeCount > p.fillCount ? "Stroke/Outline" : "Fill";
      const cov = Math.round((p.coverage || 0) * 100);
      return `${i + 1}. ${p.hex} (${kind}, appears in ${cov}% of sampled stickers, fills=${p.fillCount}, strokes=${p.strokeCount})`;
    })
    .join("\n");

  const mapNote = isIsolatedColorMap
    ? "The attached image is a high-precision Isolated Color Map: the top-left shows the original sticker, and each numbered panel isolates ONLY ONE exact HEX color from the list below in vivid color while dimming all other parts to gray."
    : "The attached image(s) are real rendered previews of stickers from this Telegram animated sticker pack.";

  return [
    "You are an expert vector sticker character artist and colorist.",
    mapNote,
    `Pack setName: "${profile.setName}", title: "${profile.title}".`,
    "",
    "Here are the exact HEX colors extracted from the Lottie/TGS vector file:",
    partLines,
    "",
    "Classify EVERY SINGLE HEX color above into the exact anatomical role so recoloring this character looks completely natural and professional:",
    '- "body": main body / fur / skin / fruit surface of the character',
    '- "stroke": outline / contour line around the main body',
    '- "shadow": shading or darker tone on the main body',
    '- "highlight": specular gloss / bright reflection on the main body',
    '- "accent": ONE distinct secondary part that looks great in a contrasting color (examples: duck beak, cherry stem/leaf, cat ears/collar, hat, scarf, belly patch)',
    '- "protected": MUST NEVER be recolored (eyes, pupils, eye white/glare, eyebrows, mouth interior, tongue, pink blush cheeks, teeth, or unrelated props like tears/hearts/food)',
    "",
    "Return ONLY valid JSON with this exact schema:",
    "{",
    '  "characterNameFa": "short Persian character name (e.g. آلبالو متحرک or گربه نارنجی)",',
    '  "icon": "single matching emoji",',
    '  "accentLabelFa": "Persian name of the accent part (e.g. چوب و برگ or نوک or گوش و پاپیون)",',
    '  "summaryFa": "one crisp Persian sentence describing what you visually see and which parts stay protected",',
    '  "parts": [',
    '    { "hex": "#RRGGBB", "role": "body|stroke|shadow|highlight|accent|protected", "labelFa": "short Persian part name" }',
    "  ]",
    "}",
  ].join("\n");
}

function extractJsonText(raw: string): string {
  const trimmed = (raw || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first) return trimmed.slice(first, last + 1);
  return trimmed;
}

function sanitizeJsonText(raw: string): string {
  return extractJsonText(raw)
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

function parseVisionJson(raw: string): RawGeminiAnatomyJson | null {
  const candidate = sanitizeJsonText(raw);
  try {
    const parsed = JSON.parse(candidate) as RawGeminiAnatomyJson;
    if (parsed && typeof parsed === "object") return parsed;
  } catch {
    // Fallback: try repairing truncated JSON array/object
    const lastBrace = candidate.lastIndexOf("}");
    if (lastBrace > 0) {
      try {
        const sliced = candidate.slice(0, lastBrace + 1) + (candidate.includes('"parts"') && !candidate.trim().endsWith("}") ? "]}" : "");
        const parsed = JSON.parse(sliced.replace(/,\s*([}\]])/g, "$1")) as RawGeminiAnatomyJson;
        if (parsed && typeof parsed === "object") return parsed;
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function fetchWithTimeout(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  timeoutMs = VISION_REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetchImpl(url, { ...init, signal: controller?.signal });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Optimized Gemini Vision Auto-Anatomy Engine:
 * - Deduplicates inflight requests per pack/image signature
 * - Caches successful Vision anatomy results (12h TTL, LRU)
 * - Uses per-request AbortController timeout + jittered backoff on 429/503
 * - Resilient JSON parser with trailing-comma & truncation repair
 */
export async function analyzePackWithVision(params: {
  env: AppEnv;
  profile: PackProfile;
  images: VisionImageInput[];
  isIsolatedColorMap?: boolean;
  fetchImpl?: FetchLike;
}): Promise<VisionAnatomyResult> {
  const startedAt = Date.now();
  const apiKey = (params.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return {
      ok: false,
      profile: params.profile,
      reason: "missing_key",
      error: "GEMINI_API_KEY در تنظیمات Vercel ثبت نشده است",
      latencyMs: Date.now() - startedAt,
    };
  }

  const validImages = (params.images || [])
    .filter((img) => img && img.base64 && img.base64.length > 20)
    .slice(0, 3);
  if (validImages.length === 0) {
    return {
      ok: false,
      profile: params.profile,
      reason: "no_images",
      error: "تصویر پیش‌نمایش برای تحلیل بینایی در دسترس نبود",
      latencyMs: Date.now() - startedAt,
    };
  }

  const model = (params.env.GEMINI_VISION_MODEL || DEFAULT_GEMINI_MODEL).trim();
  const cacheKey = buildCacheKey(model, params.profile.setName, validImages, params.profile.parts);

  const cached = readCache(cacheKey);
  if (cached) {
    return {
      ok: true,
      profile: applyCachedToProfile(params.profile, cached),
      model: cached.model,
      cached: true,
      latencyMs: Date.now() - startedAt,
    };
  }

  const existingInflight = visionInflight.get(cacheKey);
  if (existingInflight) {
    const shared = await existingInflight;
    return {
      ...shared,
      profile: shared.ok ? applyCachedToProfile(params.profile, readCache(cacheKey) || {
        expiresAt: 0,
        model: shared.model || model,
        characterNameFa: shared.profile.title,
        icon: shared.profile.icon,
        accentLabelFa: shared.profile.accentLabel,
        summaryFa: shared.profile.visionSummary,
        partsMap: Object.fromEntries(shared.profile.parts.map((p) => [normalizeHex(p.hex), { role: p.role, labelFa: p.label }])),
      }) : params.profile,
      cached: shared.ok ? true : false,
      latencyMs: Date.now() - startedAt,
    };
  }

  const runPromise = (async (): Promise<VisionAnatomyResult> => {
    const fetchImpl = params.fetchImpl || fetch;
    const promptText = buildVisionPrompt(params.profile, Boolean(params.isIsolatedColorMap));
    const requestParts: Array<Record<string, unknown>> = [
      ...validImages.map((img) => ({
        inline_data: {
          mime_type: img.mimeType || "image/webp",
          data: img.base64,
        },
      })),
      { text: promptText },
    ];

    const candidateModels = params.env.GEMINI_VISION_MODEL
      ? [model]
      : Array.from(new Set([model, "gemini-4-neon", "gemini-helium"]));

    const payload = JSON.stringify({
      contents: [{ role: "user", parts: requestParts }],
      generationConfig: {
        temperature: 0.12,
        responseMimeType: "application/json",
      },
    });

    const callModelWithRetry = async (targetModel: string): Promise<Response> => {
      const ep = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const reqInit: RequestInit = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      };
      const timeoutForModel = targetModel.includes("carbon") ? 28000 : 18000;
      let resp = await fetchWithTimeout(fetchImpl, ep, reqInit, timeoutForModel);
      if (resp.status === 503 || resp.status === 429) {
        const jitter = 400 + Math.floor(Math.random() * 450);
        await sleepMs(jitter);
        resp = await fetchWithTimeout(fetchImpl, ep, reqInit, timeoutForModel);
      }
      return resp;
    };

    let usedModel = model;
    let lastError = "No response from Gemini";
    let lastReason: "api_error" | "parse_error" = "api_error";

    for (let i = 0; i < candidateModels.length; i++) {
      const m = candidateModels[i];
      usedModel = m;
      try {
        const res = await callModelWithRetry(m);
        if (!res.ok) {
          const errBody = await res.text().catch(() => "");
          lastError = `Gemini Vision HTTP ${res.status}: ${errBody.slice(0, 140)}`;
          lastReason = "api_error";
          if (res.status !== 404 && res.status !== 503 && res.status !== 429) break;
          continue;
        }

        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
        const parsed = parseVisionJson(rawText);
        if (!parsed) {
          lastError = "پاسخ بینایی ساختار JSON معتبر نداشت";
          lastReason = "parse_error";
          continue;
        }

        const partsMap: Record<string, { role: AnatomyRole; labelFa?: string }> = {};
        for (const item of Array.isArray(parsed.parts) ? parsed.parts : []) {
          if (!item?.hex || !item?.role) continue;
          const roleClean = String(item.role).trim().toLowerCase() as AnatomyRole;
          if (!VALID_ROLES.has(roleClean)) continue;
          partsMap[normalizeHex(item.hex)] = {
            role: roleClean,
            labelFa: typeof item.labelFa === "string" && item.labelFa.trim() ? item.labelFa.trim().slice(0, 28) : undefined,
          };
        }

        const entry: CachedVisionEntry = {
          expiresAt: Date.now() + VISION_CACHE_TTL_MS,
          model: usedModel,
          characterNameFa: typeof parsed.characterNameFa === "string" && parsed.characterNameFa.trim() ? parsed.characterNameFa.trim().slice(0, 40) : undefined,
          icon: typeof parsed.icon === "string" && parsed.icon.trim() ? parsed.icon.trim().slice(0, 4) : undefined,
          accentLabelFa: typeof parsed.accentLabelFa === "string" && parsed.accentLabelFa.trim() ? parsed.accentLabelFa.trim().slice(0, 28) : undefined,
          summaryFa: typeof parsed.summaryFa === "string" && parsed.summaryFa.trim() ? parsed.summaryFa.trim().slice(0, 220) : undefined,
          partsMap,
        };
        writeCache(cacheKey, entry);

        return {
          ok: true,
          profile: applyCachedToProfile(params.profile, entry),
          model: usedModel,
          cached: false,
          latencyMs: Date.now() - startedAt,
        };
      } catch (err) {
        const isAbort =
          (err instanceof Error && (err.name === "AbortError" || /abort/i.test(err.message))) ||
          String(err || "").toLowerCase().includes("abort");
        lastError = isAbort
          ? `مهلت زمانی مدل ${m} تمام شد — در حال تلاش با مدل بعدی`
          : err instanceof Error
            ? err.message
            : "Vision request failed";
        lastReason = "api_error";
      }
    }

    return {
      ok: false,
      profile: params.profile,
      reason: lastReason,
      error: lastError,
      model: usedModel,
      latencyMs: Date.now() - startedAt,
    };
  })();

  visionInflight.set(cacheKey, runPromise);
  try {
    return await runPromise;
  } finally {
    visionInflight.delete(cacheKey);
  }
}
