import { isBlackTone, isFaceLabel, isWhiteTone, lockedToneChecker } from "./locked-colors.js";
import type { AnatomyRole, DuckPreviewColors, GlobalTemplate, GlobalTemplateMapping, PackColorPart, PackProfile } from "./types.js";

export const DUCK_GROUP_NAME = "🦆 اردک (Utya Duck)";
export const DEFAULT_ADMIN_GROUP = "⭐ منتخب ادمین";

const UTYA_SOURCE = {
  body: "#FFD527",
  stroke: "#FA9016",
  highlight: "#FCEE21",
  beak: "#FF5D1F",
  beakStroke: "#CF3502",
  beakHighlight: "#FFB484",
  mouth: "#7D0909",
};

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface ColorStat {
  hex: string;
  fillCount: number;
  strokeCount: number;
  totalCount: number;
  eyeHints: number;
  beakHints: number;
  bodyHints: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function normalizeHex(hex: string): string {
  const clean = String(hex || "").trim().replace(/^#/, "").toUpperCase();
  if (/^[0-9A-F]{3}$/.test(clean)) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`;
  }
  if (/^[0-9A-F]{6}$/.test(clean)) {
    return `#${clean}`;
  }
  return "#000000";
}

export function isValidHex(hex: string): boolean {
  return /^#?([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(String(hex || "").trim());
}

function hexToRgb(hex: string): Rgb {
  const n = normalizeHex(hex).slice(1);
  return {
    r: parseInt(n.slice(0, 2), 16),
    g: parseInt(n.slice(2, 4), 16),
    b: parseInt(n.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const to2 = (x: number) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, "0").toUpperCase();
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }
  return { h, s: s * 100, l: l * 100 };
}

function hslToHex(h: number, s: number, l: number): string {
  const hn = ((h % 360) + 360) % 360;
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hn < 60) [r, g, b] = [c, x, 0];
  else if (hn < 120) [r, g, b] = [x, c, 0];
  else if (hn < 180) [r, g, b] = [0, c, x];
  else if (hn < 240) [r, g, b] = [0, x, c];
  else if (hn < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

function colorDist(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
}

function adjustLightness(hex: string, deltaL: number): string {
  const { r, g, b } = hexToRgb(hex);
  const hsl = rgbToHsl(r, g, b);
  return hslToHex(hsl.h, hsl.s, clamp(hsl.l + deltaL, 4, 100));
}

function lottieColorArrayToHex(arr: unknown): string | null {
  if (!Array.isArray(arr) || arr.length < 3) return null;
  const r = Number(arr[0]);
  const g = Number(arr[1]);
  const b = Number(arr[2]);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  const scale = r <= 1.05 && g <= 1.05 && b <= 1.05 ? 255 : 1;
  return rgbToHex(r * scale, g * scale, b * scale);
}

const MAX_TGS_JSON_BYTES = 8 * 1024 * 1024;

/** Reads decompressed data with a hard cap to prevent gzip bombs exhausting worker memory. */
async function readStreamBytesLimited(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("TGS expands beyond the 8 MB safety limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function decompressTgsToLottie(bytes: Uint8Array): Promise<Record<string, unknown>> {
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  let jsonText: string;

  if (isGzip) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("DecompressionStream is unavailable in this runtime");
    }
    const ds = new DecompressionStream("gzip");
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(ds);
    jsonText = new TextDecoder().decode(await readStreamBytesLimited(stream, MAX_TGS_JSON_BYTES));
  } else {
    if (bytes.byteLength > MAX_TGS_JSON_BYTES) {
      throw new Error("TGS JSON exceeds the 8 MB safety limit");
    }
    jsonText = new TextDecoder().decode(bytes);
  }

  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.layers)) {
    throw new Error("Invalid Lottie JSON inside .tgs sticker");
  }
  return parsed;
}

export function extractLottieColorStats(lottie: Record<string, unknown>): ColorStat[] {
  const map = new Map<string, ColorStat>();

  const record = (hex: string, kind: "fill" | "stroke", pathLabel: string) => {
    const norm = normalizeHex(hex);
    let st = map.get(norm);
    if (!st) {
      st = {
        hex: norm,
        fillCount: 0,
        strokeCount: 0,
        totalCount: 0,
        eyeHints: 0,
        beakHints: 0,
        bodyHints: 0,
      };
      map.set(norm, st);
    }
    if (kind === "fill") st.fillCount++;
    else st.strokeCount++;
    st.totalCount++;

    const lower = pathLabel.toLowerCase();
    if (/(eye|pupil|glare|iris|lash|brow)/.test(lower)) st.eyeHints++;
    if (/(beak|bill|mouth|tongue|lip|nose)/.test(lower)) st.beakHints++;
    if (/(body|head|wing|hand|arm|leg|foot|duck|torso|belly|tail)/.test(lower)) st.bodyHints++;
  };

  const inspectColorProp = (cProp: unknown, kind: "fill" | "stroke", label: string) => {
    if (!cProp || typeof cProp !== "object") return;
    const obj = cProp as { a?: number; k?: unknown };
    if (obj.a === 1 && Array.isArray(obj.k)) {
      for (const kf of obj.k) {
        if (kf && typeof kf === "object") {
          const s = (kf as { s?: unknown }).s;
          const hex = lottieColorArrayToHex(s);
          if (hex) record(hex, kind, label);
        }
      }
      return;
    }
    const hex = lottieColorArrayToHex(obj.k);
    if (hex) record(hex, kind, label);
  };

  const walkShapes = (shapes: unknown, labelPrefix: string) => {
    if (!Array.isArray(shapes)) return;
    for (const item of shapes) {
      if (!item || typeof item !== "object") continue;
      const sh = item as Record<string, unknown>;
      const nm = typeof sh.nm === "string" ? sh.nm : "";
      const nextLabel = `${labelPrefix} ${nm}`.trim();
      if (sh.ty === "gr" && Array.isArray(sh.it)) {
        walkShapes(sh.it, nextLabel);
      } else if (sh.ty === "fl") {
        inspectColorProp(sh.c, "fill", nextLabel);
      } else if (sh.ty === "st") {
        inspectColorProp(sh.c, "stroke", nextLabel);
      } else if ((sh.ty === "gf" || sh.ty === "gs") && sh.g && typeof sh.g === "object") {
        const gObj = sh.g as { p?: number; k?: { a?: number; k?: unknown } };
        const pCount = Number(gObj.p || 0);
        const kRaw = gObj.k?.k;
        const kind: "fill" | "stroke" = sh.ty === "gs" ? "stroke" : "fill";
        const readStops = (arr: unknown) => {
          if (!Array.isArray(arr) || pCount <= 0) return;
          const safe = Math.min(pCount, Math.floor(arr.length / 4));
          for (let s = 0; s < safe; s++) {
            const idx = s * 4;
            const hex = lottieColorArrayToHex([arr[idx + 1], arr[idx + 2], arr[idx + 3]]);
            if (hex) record(hex, kind, nextLabel);
          }
        };
        if (Array.isArray(kRaw) && kRaw.length > 0) {
          if (typeof kRaw[0] === "number") readStops(kRaw);
          else if (typeof kRaw[0] === "object" && kRaw[0] !== null) {
            for (const kf of kRaw as Array<{ s?: unknown }>) readStops(kf?.s);
          }
        }
      }
    }
  };

  const walkLayers = (layers: unknown) => {
    if (!Array.isArray(layers)) return;
    for (const layer of layers) {
      if (!layer || typeof layer !== "object") continue;
      const l = layer as Record<string, unknown>;
      const nm = typeof l.nm === "string" ? l.nm : "";
      if (Array.isArray(l.shapes)) walkShapes(l.shapes, nm);
    }
  };

  walkLayers(lottie.layers);
  if (Array.isArray(lottie.assets)) {
    for (const asset of lottie.assets) {
      if (asset && typeof asset === "object" && Array.isArray((asset as Record<string, unknown>).layers)) {
        walkLayers((asset as Record<string, unknown>).layers);
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => b.totalCount - a.totalCount);
}

function makeTemplateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `cpt_global_${prefix}_${Date.now().toString(36)}_${rand}`;
}

function findNearColor(stats: ColorStat[], targetHex: string, maxDist = 20): ColorStat | null {
  let best: ColorStat | null = null;
  let bestD = Infinity;
  for (const s of stats) {
    const d = colorDist(s.hex, targetHex);
    if (d <= maxDist && d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

export function buildDuckTemplateFromLottie(
  lottie: Record<string, unknown>,
  opts: { variantName: string; addedBy?: string }
): GlobalTemplate {
  const stats = extractLottieColorStats(lottie);
  if (stats.length === 0) {
    throw new Error("هیچ رنگ قابل استخراجی در این استیکر پیدا نشد");
  }

  const origBeak = findNearColor(stats, UTYA_SOURCE.beak, 24);
  const origBeakStroke = findNearColor(stats, UTYA_SOURCE.beakStroke, 26);
  const origBeakHi = findNearColor(stats, UTYA_SOURCE.beakHighlight, 24);
  const origMouth = findNearColor(stats, UTYA_SOURCE.mouth, 26);
  const hasOriginalBeak = Boolean(origBeak || origBeakStroke);

  const usedBeakHexes = new Set(
    [origBeak, origBeakStroke, origBeakHi, origMouth].filter(Boolean).map((s) => (s as ColorStat).hex)
  );

  const fillCandidates = stats
    .filter((s) => s.fillCount > 0 && !usedBeakHexes.has(s.hex))
    .sort((a, b) => {
      const aScore = a.fillCount + a.bodyHints * 3 - a.eyeHints * 2 - a.beakHints * 3;
      const bScore = b.fillCount + b.bodyHints * 3 - b.eyeHints * 2 - b.beakHints * 3;
      return bScore - aScore;
    });

  const nonPupilFills = fillCandidates.filter((s) => {
    const isNearBlack = colorDist(s.hex, "#000000") < 18;
    if (!isNearBlack) return true;
    return s.bodyHints > 0 || (s.fillCount >= 4 && s.eyeHints === 0);
  });

  const bodyFillStat = nonPupilFills[0] || fillCandidates[0] || stats[0];
  const bodyHex = bodyFillStat.hex;

  const strokeCandidates = stats
    .filter((s) => s.strokeCount > 0 && !usedBeakHexes.has(s.hex) && colorDist(s.hex, bodyHex) > 6)
    .sort((a, b) => {
      const aScore = a.strokeCount + a.bodyHints * 3 - a.eyeHints * 2 - a.beakHints * 3;
      const bScore = b.strokeCount + b.bodyHints * 3 - b.eyeHints * 2 - b.beakHints * 3;
      return bScore - aScore;
    });

  const bodyStrokeStat =
    strokeCandidates.find((s) => !(colorDist(s.hex, "#000000") < 12 && colorDist(bodyHex, "#000000") > 90 && strokeCandidates.length > 1)) ||
    strokeCandidates[0] ||
    null;

  const bodyStrokeHex = bodyStrokeStat ? bodyStrokeStat.hex : adjustLightness(bodyHex, -22);

  const bodyRgb = hexToRgb(bodyHex);
  const bodyHsl = rgbToHsl(bodyRgb.r, bodyRgb.g, bodyRgb.b);
  const highlightStat = nonPupilFills.find((s) => {
    if (s.hex === bodyHex || s.hex === bodyStrokeHex) return false;
    const rgb = hexToRgb(s.hex);
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    return hsl.l > bodyHsl.l + 3 && colorDist(s.hex, bodyHex) < 95;
  });
  const bodyHighlightHex = highlightStat ? highlightStat.hex : adjustLightness(bodyHex, 12);

  const mappings: GlobalTemplateMapping[] = [
    {
      id: `m_body_${Date.now().toString(36)}`,
      source: UTYA_SOURCE.body,
      target: bodyHex,
      tolerance: 3,
      enabled: true,
      label: `بدن زرد ← ${opts.variantName}`,
    },
    {
      id: `m_stroke_${Date.now().toString(36)}`,
      source: UTYA_SOURCE.stroke,
      target: bodyStrokeHex,
      tolerance: 3,
      enabled: true,
      label: `دورخط بدن ← ${bodyStrokeHex}`,
    },
    {
      id: `m_hi_${Date.now().toString(36)}`,
      source: UTYA_SOURCE.highlight,
      target: bodyHighlightHex,
      tolerance: 3,
      enabled: true,
      label: `هایلایت بدن ← ${bodyHighlightHex}`,
    },
  ];

  const previewColors: DuckPreviewColors = {
    body: bodyHex,
    stroke: bodyStrokeHex,
    highlight: bodyHighlightHex,
    beak: UTYA_SOURCE.beak,
    beakStroke: UTYA_SOURCE.beakStroke,
    beakHighlight: UTYA_SOURCE.beakHighlight,
    mouth: UTYA_SOURCE.mouth,
  };

  if (!hasOriginalBeak) {
    const beakFillStat =
      nonPupilFills.find((s) => s.beakHints > 0 && s.hex !== bodyHex && s.hex !== bodyHighlightHex) ||
      nonPupilFills.find(
        (s) =>
          s.hex !== bodyHex &&
          s.hex !== bodyHighlightHex &&
          colorDist(s.hex, "#FFFFFF") > 24 &&
          colorDist(s.hex, "#000000") > 24 &&
          colorDist(s.hex, bodyHex) > 45
      );
    if (beakFillStat) {
      const beakStrokeStat =
        strokeCandidates.find((s) => s.beakHints > 0 && s.hex !== bodyStrokeHex) ||
        strokeCandidates.find((s) => s.hex !== bodyStrokeHex && colorDist(s.hex, beakFillStat.hex) < 110);
      const beakHex = beakFillStat.hex;
      const beakStrokeHex = beakStrokeStat ? beakStrokeStat.hex : adjustLightness(beakHex, -18);
      const beakHiHex = adjustLightness(beakHex, 18);
      const mouthHex = adjustLightness(beakHex, -32);
      previewColors.beak = beakHex;
      previewColors.beakStroke = beakStrokeHex;
      previewColors.beakHighlight = beakHiHex;
      previewColors.mouth = mouthHex;

      mappings.push(
        { id: `m_beak_${Date.now().toString(36)}`, source: UTYA_SOURCE.beak, target: beakHex, tolerance: 3, enabled: true, label: `نوک ← ${beakHex}` },
        { id: `m_bstroke_${Date.now().toString(36)}`, source: UTYA_SOURCE.beakStroke, target: beakStrokeHex, tolerance: 3, enabled: true, label: `دورخط نوک ← ${beakStrokeHex}` },
        { id: `m_bhi_${Date.now().toString(36)}`, source: UTYA_SOURCE.beakHighlight, target: beakHiHex, tolerance: 3, enabled: true, label: `هایلایت نوک ← ${beakHiHex}` },
        { id: `m_mouth_${Date.now().toString(36)}`, source: UTYA_SOURCE.mouth, target: mouthHex, tolerance: 3, enabled: true, label: `دهان ← ${mouthHex}` }
      );
    }
  }

  const cleanShort = opts.variantName.replace(/^اردک\s+/u, "").trim().slice(0, 18) || opts.variantName.slice(0, 18);
  const displayName = opts.variantName.includes("اردک")
    ? opts.variantName.trim().slice(0, 48)
    : `اردک ${cleanShort}`;

  return {
    id: makeTemplateId("duck"),
    name: displayName,
    shortLabel: cleanShort,
    group: DUCK_GROUP_NAME,
    description: hasOriginalBeak
      ? `تبدیل اردک زرد اصلی به ${displayName} — رنگ نوک و چشم‌ها دست‌نخورده می‌ماند`
      : `تبدیل اردک زرد اصلی به ${displayName} (همراه با رنگ نوک اختصاصی)`,
    mode: "exact",
    defaultTolerance: 3,
    targetPack: "UtyaDuck",
    previewType: "utya_duck",
    previewColors,
    mappings,
    palette: [],
    adjustments: { hue: 0, saturation: 0, lightness: 0, contrast: 0, grayscale: false, invert: false },
    isGlobal: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    addedBy: opts.addedBy,
  };
}

export function buildPaletteTemplateFromLottie(
  lottie: Record<string, unknown>,
  opts: { name: string; group?: string; addedBy?: string }
): GlobalTemplate {
  const stats = extractLottieColorStats(lottie);
  if (stats.length === 0) {
    throw new Error("هیچ رنگ قابل استخراجی در این استیکر پیدا نشد");
  }

  const palette: string[] = [];
  for (const s of stats) {
    if (palette.length >= 6) break;
    if (palette.some((existing) => colorDist(existing, s.hex) < 22)) continue;
    palette.push(s.hex);
  }
  if (palette.length < 2) {
    const base = palette[0] || stats[0].hex;
    palette.push(adjustLightness(base, -20), adjustLightness(base, 20));
  }

  return {
    id: makeTemplateId("pal"),
    name: opts.name.trim().slice(0, 48) || "قالب اختصاصی",
    group: (opts.group || DEFAULT_ADMIN_GROUP).trim().slice(0, 36) || DEFAULT_ADMIN_GROUP,
    description: `پالت رنگی استخراج‌شده از استیکر (${palette.length} رنگ)`,
    mode: "palette",
    defaultTolerance: 12,
    mappings: [],
    palette,
    adjustments: { hue: 0, saturation: 0, lightness: 0, contrast: 0, grayscale: false, invert: false },
    isGlobal: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    addedBy: opts.addedBy,
  };
}

export type AdminChatIntent =
  | { kind: "duck"; name: string }
  | { kind: "palette"; name: string; group: string };

export function parseAdminTemplateIntent(rawText: string): AdminChatIntent | null {
  const text = String(rawText || "").trim();
  if (!text) return null;

  const duckCmd = text.match(/^\/addduck(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]+))?$/i);
  if (duckCmd) {
    const name = (duckCmd[1] || "").trim().replace(/^[:\-–—]\s*/, "") || "جدید";
    return { kind: "duck", name };
  }

  const tplCmd = text.match(/^\/addtpl(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]+))?$/i);
  if (tplCmd) {
    const arg = (tplCmd[1] || "").trim();
    const [rawName, rawGroup] = arg.split("|").map((s) => s.trim());
    return {
      kind: "palette",
      name: rawName || "قالب ادمین",
      group: rawGroup || DEFAULT_ADMIN_GROUP,
    };
  }

  const hasAddVerb = /(اضافه|افزودن|ثبت|بذار|ذخیره|قالب)/u.test(text);
  if (!hasAddVerb) return null;

  const isDuck = /(اردک|utya|duck)/iu.test(text);
  if (isDuck) {
    let extracted = "";
    const mColor = text.match(/رنگ\s+([^\r\n،,.()]+?)(?:\s+اردک|\s+اضافه|\s+بذار|\s+کن|$)/u);
    const mColon = text.match(/[:：\-–]\s*([^\r\n،,.()]+)/u);
    const mAfterDuck = text.match(/قالب\s+اردک\s+([^\r\n،,.()]+)/u);
    if (mColor && mColor[1]) extracted = mColor[1].trim();
    else if (mColon && mColon[1]) extracted = mColon[1].trim();
    else if (mAfterDuck && mAfterDuck[1]) extracted = mAfterDuck[1].trim();
    else {
      extracted = text
        .replace(/\(.*?\)/g, " ")
        .replace(/(این|حالت|رنگ|اردک(?:ه)?|اضافه|افزودن|ثبت|ذخیره|کن|ش|به|توی|تو|قالب(?:‌ها|ها)?|برای|همه|عمومی|لطفا|لطفاً|می‌خوام|بذار)/gu, " ")
        .replace(/\s+/g, " ")
        .trim();
    }
    extracted = extracted.replace(/^(های|ه)\s+/u, "").replace(/(ه|است|هست)$/u, "").trim();
    return { kind: "duck", name: extracted || "جدید" };
  }

  const hasGeneralAdd = /(اضافه\s*کن|افزودن|ثبت\s*کن|ذخیره\s*کن|برای\s*همه).*(قالب|تم)|(قالب|تم).*(اضافه|برای\s*همه)/u.test(text);
  if (hasGeneralAdd) {
    const colonMatch = text.match(/[:：]\s*([^\r\n]+)/u);
    const raw = (colonMatch ? colonMatch[1] : text
      .replace(/\(.*?\)/g, " ")
      .replace(/(این|استیکر|رو|را|اضافه|افزودن|ثبت|ذخیره|کن|به|قالب(?:‌ها|ها)?|تم(?:‌ها|ها)?|برای|همه|عمومی)/gu, " ")
      .replace(/\s+/g, " ")
      .trim());
    const [n, g] = raw.split("|").map((s) => s.trim());
    return { kind: "palette", name: n || "قالب ادمین", group: g || DEFAULT_ADMIN_GROUP };
  }

  return null;
}

/** Compress a Lottie JSON object back into a Telegram .tgs gzip Uint8Array. */
export async function compressLottieToTgs(lottie: Record<string, unknown>): Promise<Uint8Array> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(lottie));
  if (typeof CompressionStream === "undefined") {
    throw new Error("CompressionStream is unavailable in this runtime");
  }
  const cs = new CompressionStream("gzip");
  const stream = new Blob([jsonBytes as BlobPart]).stream().pipeThrough(cs);
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

function hexToLottieChannel(hex: string, as255: boolean): [number, number, number] {
  const { r, g, b } = hexToRgb(hex);
  if (as255) return [r, g, b];
  return [
    Number((r / 255).toFixed(4)),
    Number((g / 255).toFixed(4)),
    Number((b / 255).toFixed(4)),
  ];
}

function lottieChannelToRgb(arr: unknown[]): { r: number; g: number; b: number; is255: boolean } | null {
  if (arr.length < 3) return null;
  const r0 = Number(arr[0]);
  const g0 = Number(arr[1]);
  const b0 = Number(arr[2]);
  if (!Number.isFinite(r0) || !Number.isFinite(g0) || !Number.isFinite(b0)) return null;
  const is255 = r0 > 1.01 || g0 > 1.01 || b0 > 1.01;
  const scale = is255 ? 1 : 255;
  return {
    r: Math.max(0, Math.min(255, Math.round(r0 * scale))),
    g: Math.max(0, Math.min(255, Math.round(g0 * scale))),
    b: Math.max(0, Math.min(255, Math.round(b0 * scale))),
    is255,
  };
}

function rgbDist(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  // Weighted perceptual RGB distance (fast, zero-dependency, accurate for exact template matching)
  const rMean = (a.r + b.r) * 0.5;
  return Math.sqrt((((512 + rMean) * dr * dr) >> 8) + 4 * dg * dg + (((767 - rMean) * db * db) >> 8));
}

function walkAndMutateLottieColors(
  lottie: Record<string, unknown>,
  mapper: (hex: string) => string | null
): number {
  let mutated = 0;

  const mutateColorArr = (arr: unknown[]): void => {
    const info = lottieChannelToRgb(arr);
    if (!info) return;
    const origHex = rgbToHex(info.r, info.g, info.b);
    const nextHex = mapper(origHex);
    if (!nextHex || nextHex === origHex) return;
    const [nr, ng, nb] = hexToLottieChannel(nextHex, info.is255);
    arr[0] = nr;
    arr[1] = ng;
    arr[2] = nb;
    mutated++;
  };

  const mutateColorProp = (prop: unknown): void => {
    if (!prop || typeof prop !== "object") return;
    const k = (prop as Record<string, unknown>).k;
    if (!Array.isArray(k) || k.length === 0) return;
    if (typeof k[0] === "number") {
      mutateColorArr(k);
    } else if (typeof k[0] === "object" && k[0] !== null) {
      for (const kf of k as Record<string, unknown>[]) {
        if (Array.isArray(kf?.s)) mutateColorArr(kf.s);
        if (Array.isArray(kf?.e)) mutateColorArr(kf.e);
      }
    }
  };

  const mutateGradient = (g: unknown): void => {
    if (!g || typeof g !== "object") return;
    const gObj = g as Record<string, unknown>;
    const pCount = Number(gObj.p || 0);
    const kObj = gObj.k as Record<string, unknown> | undefined;
    if (!kObj || pCount <= 0) return;
    const mutateStopList = (arr: unknown[]): void => {
      const safe = Math.min(pCount, Math.floor(arr.length / 4));
      for (let s = 0; s < safe; s++) {
        const idx = s * 4;
        const info = lottieChannelToRgb([arr[idx + 1], arr[idx + 2], arr[idx + 3]]);
        if (!info) continue;
        const origHex = rgbToHex(info.r, info.g, info.b);
        const nextHex = mapper(origHex);
        if (!nextHex || nextHex === origHex) continue;
        const [nr, ng, nb] = hexToLottieChannel(nextHex, info.is255);
        arr[idx + 1] = nr;
        arr[idx + 2] = ng;
        arr[idx + 3] = nb;
        mutated++;
      }
    };
    const k = kObj.k;
    if (Array.isArray(k) && k.length > 0) {
      if (typeof k[0] === "number") mutateStopList(k);
      else if (typeof k[0] === "object" && k[0] !== null) {
        for (const kf of k as Record<string, unknown>[]) {
          if (Array.isArray(kf?.s)) mutateStopList(kf.s);
          if (Array.isArray(kf?.e)) mutateStopList(kf.e);
        }
      }
    }
  };

  const walkShapes = (items: unknown): void => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const sh = item as Record<string, unknown>;
      if (sh.ty === "gr" && Array.isArray(sh.it)) walkShapes(sh.it);
      else if ((sh.ty === "fl" || sh.ty === "st") && sh.c) mutateColorProp(sh.c);
      else if ((sh.ty === "gf" || sh.ty === "gs") && sh.g) mutateGradient(sh.g);
    }
  };

  const walkLayers = (layers: unknown): void => {
    if (!Array.isArray(layers)) return;
    for (const layer of layers) {
      if (!layer || typeof layer !== "object") continue;
      const ly = layer as Record<string, unknown>;
      if (Array.isArray(ly.shapes)) walkShapes(ly.shapes);
    }
  };

  walkLayers(lottie.layers);
  if (Array.isArray(lottie.assets)) {
    for (const asset of lottie.assets as Record<string, unknown>[]) {
      if (asset && Array.isArray(asset.layers)) walkLayers(asset.layers);
    }
  }
  return mutated;
}


const BEAK_LABEL = /نوک|beak|\bbill\b/i;
const BEAK_DETAIL_LABEL = /دورخط|خط دور|هایلایت|سایه|داخل|outline|highlight|shadow|inner/i;
const MOUTH_LABEL = /دهان|mouth/i;

/**
 * A beak's outline, shine and inside are shades of the beak itself: they follow whatever
 * the beak turns into, and stay original when the beak does.
 */
function withBeakFamily(
  parts: Array<{ hex: string; role: string; label?: string }>,
  mapper: (hex: string) => string | null
): (hex: string) => string | null {
  const beaks = parts.filter((p) => BEAK_LABEL.test(p.label || "") && !BEAK_DETAIL_LABEL.test(p.label || ""));
  const beak = beaks.find((p) => p.role === "accent") || beaks[0];
  if (!beak) return mapper;
  const family = parts.filter(
    (p) =>
      p !== beak &&
      (BEAK_LABEL.test(p.label || "") || MOUTH_LABEL.test(p.label || "")) &&
      !isWhiteTone(p.hex) &&
      !isBlackTone(p.hex)
  );
  const hslOf = (hex: string) => {
    const c = hexToRgb(hex);
    return rgbToHsl(c.r, c.g, c.b);
  };
  const beakNorm = normalizeHex(beak.hex);
  const beakHsl = hslOf(beakNorm);
  const familyRgbs = family.map((p) => hexToRgb(p.hex));
  const partRgbs = parts.map((p) => hexToRgb(p.hex));
  return (hex) => {
    const rgb = hexToRgb(hex);
    const listed = familyRgbs.some((fRgb) => rgbDist(rgb, fRgb) <= 12);
    let hexHsl: { h: number; s: number; l: number } | null = null;
    let glint = false;
    // A shine line missing from the profile: an unlisted, lighter tint of the beak's own hue.
    if (!listed && !isWhiteTone(hex) && !partRgbs.some((pRgb) => rgbDist(rgb, pRgb) <= 28)) {
      hexHsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
      glint =
        hueDistanceDeg(hexHsl.h, beakHsl.h) <= 18 &&
        hexHsl.s >= 40 &&
        hexHsl.l >= beakHsl.l + 8;
    }
    if (!listed && !glint) return mapper(hex);
    const nextBeak = mapper(beakNorm);
    if (!nextBeak || nextBeak === beakNorm) return null;
    const next = hslOf(nextBeak);
    const curL = (hexHsl || rgbToHsl(rgb.r, rgb.g, rgb.b)).l;
    return hslToHex(next.h, next.s, clamp(next.l + curL - beakHsl.l, 8, 94));
  };
}

/** Every distinct fill/stroke color of a sticker, without changing it. */
export function listStickerColors(lottie: unknown): string[] {
  const seen = new Set<string>();
  walkAndMutateLottieColors(lottie as Record<string, unknown>, (hex) => {
    seen.add(hex);
    return null;
  });
  return [...seen];
}

function hueDistanceDeg(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Multi-sticker Pack Anatomy Analyzer.
 * Samples 1..6 stickers from a pack, merges near shades, separates persistent character anatomy
 * from one-off props (tears, hearts, food, glasses), and classifies every color into:
 * body | stroke | shadow | highlight | accent | protected.
 */
export function analyzePackAnatomy(
  lotties: Array<Record<string, unknown>>,
  meta: { setName: string; title: string; icon?: string; sampleFileId?: string; learnedBy?: string }
): PackProfile {
  const sampleCount = Math.max(1, lotties.length);
  interface ClusterAcc {
    hex: string;
    rgb: Rgb;
    fillCount: number;
    strokeCount: number;
    totalCount: number;
    eyeHints: number;
    beakHints: number;
    bodyHints: number;
    stickerIndices: Set<number>;
  }
  const clusters: ClusterAcc[] = [];

  lotties.forEach((lot, sIdx) => {
    const stats = extractLottieColorStats(lot);
    for (const st of stats) {
      const rgb = hexToRgb(st.hex);
      let matched: ClusterAcc | null = null;
      let bestD = Infinity;
      for (const cl of clusters) {
        const d = rgbDist(rgb, cl.rgb);
        if (d <= 20 && d < bestD) {
          bestD = d;
          matched = cl;
        }
      }
      if (matched) {
        matched.fillCount += st.fillCount;
        matched.strokeCount += st.strokeCount;
        matched.totalCount += st.totalCount;
        matched.eyeHints += st.eyeHints;
        matched.beakHints += st.beakHints;
        matched.bodyHints += st.bodyHints;
        matched.stickerIndices.add(sIdx);
        // Keep the higher-count hex as cluster anchor if significantly stronger
        if (st.totalCount > matched.totalCount * 0.6) {
          matched.hex = st.hex;
          matched.rgb = rgb;
        }
      } else {
        clusters.push({
          hex: st.hex,
          rgb,
          fillCount: st.fillCount,
          strokeCount: st.strokeCount,
          totalCount: st.totalCount,
          eyeHints: st.eyeHints,
          beakHints: st.beakHints,
          bodyHints: st.bodyHints,
          stickerIndices: new Set([sIdx]),
        });
      }
    }
  });

  // Sort by cross-sticker persistence first, then frequency
  clusters.sort((a, b) => {
    const scoreA = (a.stickerIndices.size / sampleCount) * 100 + Math.log2(a.totalCount + 1) * 14 + a.fillCount * 1.2;
    const scoreB = (b.stickerIndices.size / sampleCount) * 100 + Math.log2(b.totalCount + 1) * 14 + b.fillCount * 1.2;
    return scoreB - scoreA;
  });

  // Filter out rare one-off props when we sampled multiple stickers
  const minCoverage = sampleCount >= 3 ? 0.34 : 0;
  const recurring = clusters
    .filter((c) => c.stickerIndices.size / sampleCount >= minCoverage)
    .slice(0, 12);
  const workingList = recurring.length >= 2 ? recurring : clusters.slice(0, 10);

  // Identify primary character body cluster (highest persistent non-extreme fill)
  const isNearBlack = (hsl: { s: number; l: number }) => hsl.l < 15 && hsl.s < 28;
  const isNearWhite = (hsl: { s: number; l: number }) => hsl.l > 94 && hsl.s < 16;

  let bodyAnchor: ClusterAcc | null = null;
  let bestBodyScore = -1;
  for (const cl of workingList) {
    const hsl = rgbToHsl(cl.rgb.r, cl.rgb.g, cl.rgb.b);
    if (isNearBlack(hsl) || cl.eyeHints > 0) continue;
    // Allow white/cream body ONLY if it has high fill count (e.g. white bunny/bear/cat)
    const whitePenalty = isNearWhite(hsl) ? 0.55 : 1.0;
    const cov = cl.stickerIndices.size / sampleCount;
    const fillRatio = cl.fillCount / Math.max(1, cl.totalCount);
    const score = (cov * 70 + cl.fillCount * 4 + cl.bodyHints * 18) * (0.35 + fillRatio * 0.65) * whitePenalty;
    if (score > bestBodyScore) {
      bestBodyScore = score;
      bodyAnchor = cl;
    }
  }
  if (!bodyAnchor && workingList.length > 0) bodyAnchor = workingList[0];

  const perceivedLum = (rgb: Rgb): number => (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 2.55;
  const bodyHsl = bodyAnchor ? rgbToHsl(bodyAnchor.rgb.r, bodyAnchor.rgb.g, bodyAnchor.rgb.b) : { h: 0, s: 0, l: 50 };
  const bodyLum = bodyAnchor ? perceivedLum(bodyAnchor.rgb) : 50;
  const bodyIsAchromatic = bodyHsl.s < 14;

  const parts: PackColorPart[] = workingList.map((cl) => {
    const hsl = rgbToHsl(cl.rgb.r, cl.rgb.g, cl.rgb.b);
    const lum = perceivedLum(cl.rgb);
    const cov = Number((cl.stickerIndices.size / sampleCount).toFixed(2));
    let role: AnatomyRole = "protected";
    let label = "جزئیات ثابت";

    if (bodyAnchor && cl.hex === bodyAnchor.hex) {
      role = "body";
      label = "بدنه اصلی";
    } else if (cl.eyeHints > 0 || isNearBlack(hsl)) {
      role = "protected";
      label = isNearBlack(hsl) ? "چشم / خطوط مشکی" : "چشم";
    } else if (isNearWhite(hsl)) {
      role = "protected";
      label = "سفیدی چشم / برق";
    } else if (cl.beakHints > 0) {
      role = "protected";
      label = "دهان / نوک / گونه";
    } else {
      const hDiff = hueDistanceDeg(hsl.h, bodyHsl.h);
      const sameFamily = bodyIsAchromatic ? hsl.s < 22 : (hDiff <= 46 || (hsl.s < 16 && Math.abs(hsl.l - bodyHsl.l) < 35));
      const isWarmCheekOrMouth = !bodyIsAchromatic && hDiff > 45 && (hsl.h <= 22 || hsl.h >= 330) && cl.totalCount < (bodyAnchor?.totalCount || 10) * 0.65;

      if (isWarmCheekOrMouth) {
        role = "protected";
        label = "گونه / دهان";
      } else if (sameFamily) {
        const isBrighterThanBody = hsl.l >= bodyHsl.l + 5 || lum >= bodyLum + 4.5;
        const isDarkerThanBody = hsl.l <= bodyHsl.l - 4 || lum <= bodyLum - 4;
        if (isBrighterThanBody && bodyHsl.l >= 24) {
          role = "highlight";
          label = "هایلایت بدنه";
        } else if ((cl.strokeCount > cl.fillCount && isDarkerThanBody) || hsl.l <= bodyHsl.l - 17 || lum <= bodyLum - 15) {
          role = "stroke";
          label = "دورخط بدنه";
        } else if (hsl.l <= bodyHsl.l - 6 || lum <= bodyLum - 6) {
          role = "shadow";
          label = "سایه بدنه";
        } else if (isBrighterThanBody) {
          role = "highlight";
          label = "هایلایت بدنه";
        } else {
          role = "body";
          label = "بدنه فرعی";
        }
      } else if (cl.strokeCount > cl.fillCount && hsl.l < 35) {
        role = "stroke";
        label = "دورخط";
      } else if (cov >= 0.45 && cl.fillCount >= 2) {
        role = "accent";
        label = "اکسنت / لباس";
      } else {
        role = "protected";
        label = "جزئیات ثابت";
      }
    }

    return {
      hex: cl.hex,
      role,
      coverage: cov,
      fillCount: cl.fillCount,
      strokeCount: cl.strokeCount,
      label,
    };
  });

  // Build fingerprint from top 4 core anatomical colors
  const fingerprint = parts
    .filter((p) => p.role === "body" || p.role === "stroke" || p.role === "accent" || p.role === "highlight")
    .slice(0, 4)
    .map((p) => p.hex);

  const cleanSlug = meta.setName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "pack";

  return {
    id: `pack_${cleanSlug}`,
    setName: meta.setName,
    title: meta.title || meta.setName,
    icon: meta.icon || "✨",
    sampleCount,
    parts,
    fingerprint: fingerprint.length >= 2 ? fingerprint : parts.slice(0, 3).map((p) => p.hex),
    preserveProps: true,
    accentLabel: inferPackAccentLabel(meta.title, meta.setName),
    sampleFileId: meta.sampleFileId,
    learnedBy: meta.learnedBy,
    updatedAt: Date.now(),
  };
}

interface RoleTargetPalette {
  body: string;
  stroke: string;
  shadow: string;
  highlight: string;
  accent?: string;
  accentStroke?: string;
  accentHighlight?: string;
}

/** Extracts a cohesive, contrast-safe anatomical color ramp from any GlobalTemplate. */
function deriveTargetRolesFromTemplate(template: GlobalTemplate): RoleTargetPalette | null {
  const pc = template.previewColors;
  const rules = (template.mappings || []).filter((m) => m.enabled !== false && isValidHex(m.target));

  let body = pc?.body && isValidHex(pc.body) ? normalizeHex(pc.body) : "";
  let stroke = pc?.stroke && isValidHex(pc.stroke) ? normalizeHex(pc.stroke) : "";
  let highlight = pc?.highlight && isValidHex(pc.highlight) ? normalizeHex(pc.highlight) : "";
  let accent: string | undefined;

  if (!body && rules.length > 0) {
    const byBody = rules.find((r) => normalizeHex(r.source) === UTYA_SOURCE.body) || rules[0];
    body = normalizeHex(byBody.target);
  }
  if (!stroke && rules.length > 1) {
    const byStr = rules.find((r) => normalizeHex(r.source) === UTYA_SOURCE.stroke) || rules[1];
    stroke = normalizeHex(byStr.target);
  }
  if (!highlight && rules.length > 2) {
    const byHi = rules.find((r) => normalizeHex(r.source) === UTYA_SOURCE.highlight) || rules[2];
    highlight = normalizeHex(byHi.target);
  }

  const isCustomPackTpl = template.previewType === "pack_custom" || Boolean(template.id?.startsWith("cpt_pack_"));
  const beakRule = rules.find((r) => normalizeHex(r.source) === UTYA_SOURCE.beak);
  if (beakRule && (isCustomPackTpl || normalizeHex(beakRule.target) !== UTYA_SOURCE.beak)) {
    accent = normalizeHex(beakRule.target);
  } else if (pc?.beak && isValidHex(pc.beak) && (isCustomPackTpl || normalizeHex(pc.beak) !== UTYA_SOURCE.beak)) {
    accent = normalizeHex(pc.beak);
  }

  if (!body && template.palette && template.palette.length > 0) {
    const validPal = template.palette.filter((h) => isValidHex(h)).map((h) => normalizeHex(h));
    if (validPal.length > 0) {
      const sorted = [...validPal].sort((a, b) => {
        const la = rgbToHsl(hexToRgb(a).r, hexToRgb(a).g, hexToRgb(a).b).l;
        const lb = rgbToHsl(hexToRgb(b).r, hexToRgb(b).g, hexToRgb(b).b).l;
        return la - lb;
      });
      body = sorted[Math.floor(sorted.length * 0.55)] || sorted[0];
      stroke = sorted[0];
      highlight = sorted[sorted.length - 1];
    }
  }

  if (!body) return null;

  const bRgb = hexToRgb(body);
  const bHsl = rgbToHsl(bRgb.r, bRgb.g, bRgb.b);
  const isDark = bHsl.l < 32;
  const isVeryLight = bHsl.l > 88;

  if (!stroke || stroke === body) {
    stroke = isDark
      ? hslToHex(bHsl.h, Math.min(100, bHsl.s + 8), Math.min(72, bHsl.l + 32))
      : isVeryLight
        ? hslToHex(bHsl.h, Math.min(28, bHsl.s + 6), Math.max(52, bHsl.l - 24))
        : hslToHex((bHsl.h + 6) % 360, Math.min(100, bHsl.s + 5), Math.max(14, bHsl.l - 24));
  }
  if (!highlight || highlight === body) {
    highlight = isVeryLight
      ? "#FFFFFF"
      : hslToHex((bHsl.h - 6 + 360) % 360, Math.max(8, bHsl.s - 8), Math.min(96, bHsl.l + 15));
  }

  // Derive natural mid-shadow between body and stroke
  const sRgb = hexToRgb(stroke);
  const shadow = isDark
    ? hslToHex(bHsl.h, bHsl.s, Math.max(7, bHsl.l - 6))
    : rgbToHex(
        Math.round(bRgb.r * 0.62 + sRgb.r * 0.38),
        Math.round(bRgb.g * 0.62 + sRgb.g * 0.38),
        Math.round(bRgb.b * 0.62 + sRgb.b * 0.38)
      );

  let accentStroke: string | undefined;
  let accentHighlight: string | undefined;
  if (accent) {
    accentStroke =
      pc?.beakStroke && isValidHex(pc.beakStroke) && normalizeHex(pc.beakStroke) !== UTYA_SOURCE.beakStroke
        ? normalizeHex(pc.beakStroke)
        : (() => {
            const ar = hexToRgb(accent);
            const ah = rgbToHsl(ar.r, ar.g, ar.b);
            return hslToHex(ah.h, Math.min(100, ah.s + 6), Math.max(12, ah.l - 24));
          })();
    accentHighlight =
      pc?.beakHighlight && isValidHex(pc.beakHighlight) && normalizeHex(pc.beakHighlight) !== UTYA_SOURCE.beakHighlight
        ? normalizeHex(pc.beakHighlight)
        : (() => {
            const ar = hexToRgb(accent);
            const ah = rgbToHsl(ar.r, ar.g, ar.b);
            return hslToHex(ah.h, Math.max(12, ah.s - 8), Math.min(95, ah.l + 22));
          })();
  }
  return { body, stroke, shadow, highlight, accent, accentStroke, accentHighlight };
}

/**
 * Natural Anatomy-Aware Recoloring Engine.
 * Maps ONLY the character's anatomical roles (body, stroke, shadow, highlight, optional accent)
 * while strictly locking protected features (eyes, cheeks, mouth, tongue) and preserving one-off props.
 */
export function recolorLottieWithProfile(
  originalLottie: Record<string, unknown>,
  profile: PackProfile,
  targets: RoleTargetPalette
): { lottie: Record<string, unknown>; mutations: number } {
  const cloned = JSON.parse(JSON.stringify(originalLottie)) as Record<string, unknown>;
  const partsWithRgb = profile.parts
    .filter((p) => isValidHex(p.hex))
    .map((p) => ({
      ...p,
      hex: normalizeHex(p.hex),
      rgb: hexToRgb(p.hex),
      hsl: rgbToHsl(hexToRgb(p.hex).r, hexToRgb(p.hex).g, hexToRgb(p.hex).b),
    }));

  const bodyPart = partsWithRgb.find((p) => p.role === "body");
  const accentParts = partsWithRgb.filter((p) => p.role === "accent");
  const primaryAccent =
    accentParts.slice().sort((a, b) => (b.fillCount - b.strokeCount) - (a.fillCount - a.strokeCount))[0] || null;
  const targetBodyHsl = (() => {
    const r = hexToRgb(targets.body);
    return rgbToHsl(r.r, r.g, r.b);
  })();

  const isLockedTone = lockedToneChecker(profile.parts);
  const roleMapper = (origHex: string): string | null => {
    if (isLockedTone(origHex)) return null;
    const rgb = hexToRgb(origHex);
    let bestPart: (typeof partsWithRgb)[number] | null = null;
    let bestD = Infinity;
    for (const part of partsWithRgb) {
      const d = rgbDist(rgb, part.rgb);
      if (d <= 28 && d < bestD) {
        bestD = d;
        bestPart = part;
      }
    }
    if (!bestPart) {
      // Uncatalogued color (props like tears, hearts, fire, glasses) -> KEEP UNTOUCHED!
      return null;
    }
    if (bestPart.role === "protected" || isFaceLabel(bestPart.label)) return null;
    if (bestPart.role === "accent") {
      if (!targets.accent) return null;
      if (accentParts.length >= 2 && primaryAccent) {
        const isAccStroke =
          (bestPart.strokeCount > bestPart.fillCount && bestPart.hsl.l < primaryAccent.hsl.l) ||
          bestPart.hsl.l <= primaryAccent.hsl.l - 16;
        const isAccHi = bestPart.hsl.l >= primaryAccent.hsl.l + 12 && bestPart.fillCount >= bestPart.strokeCount;
        if (isAccStroke && targets.accentStroke) return targets.accentStroke;
        if (isAccHi && targets.accentHighlight) return targets.accentHighlight;
      }
      return targets.accent;
    }

    const baseTarget =
      bestPart.role === "body"
        ? targets.body
        : bestPart.role === "stroke"
          ? targets.stroke
          : bestPart.role === "shadow"
            ? targets.shadow
            : targets.highlight;

    // Preserve subtle relative shading if multiple shades share the "body" role
    if (bestPart.role === "body" && bodyPart && bestPart.hex !== bodyPart.hex) {
      const dL = clamp(bestPart.hsl.l - bodyPart.hsl.l, -18, 18);
      if (Math.abs(dL) >= 3) {
        return hslToHex(targetBodyHsl.h, targetBodyHsl.s, clamp(targetBodyHsl.l + dL * 0.75, 8, 97));
      }
    }
    return baseTarget;
  };
  const mutations = walkAndMutateLottieColors(cloned, withBeakFamily(profile.parts, roleMapper));

  return { lottie: cloned, mutations };
}

/**
 * Recolors a Lottie document using a GlobalTemplate with full anatomy awareness.
 * 1) Exact rule match when the sticker matches the template's native character (e.g. UtyaDuck).
 * 2) Learned PackProfile anatomical mapping if the pack is known in assets/pack-profiles.json.
 * 3) Zero-shot single-sticker anatomy detection so unknown stickers NEVER turn monochrome green!
 */
export function recolorLottieWithTemplate(
  originalLottie: Record<string, unknown>,
  template: GlobalTemplate,
  packProfile?: PackProfile | null
): { lottie: Record<string, unknown>; mutations: number } {
  const cloned = JSON.parse(JSON.stringify(originalLottie)) as Record<string, unknown>;
  const enabledRules = (template.mappings || [])
    .filter((m) => m.enabled !== false && isValidHex(m.source) && isValidHex(m.target))
    .map((m) => ({
      sourceHex: normalizeHex(m.source),
      srcRgb: hexToRgb(m.source),
      target: normalizeHex(m.target),
      maxDist: Math.max(18, Math.min(120, Number(m.tolerance || 3) * 8.5)),
    }));

  // 1. Native exact match ONLY when template belongs to this exact pack (prevents cross-character color leakage!)
  const samePackExact =
    !packProfile ||
    !template.targetPack ||
    template.targetPack.trim().toLowerCase() === packProfile.setName.trim().toLowerCase();
  if (template.mode === "exact" && enabledRules.length > 0 && samePackExact) {
    const ruleMapper = (origHex: string): string | null => {
      const rgb = hexToRgb(origHex);
      let bestTarget: string | null = null;
      let bestD = Infinity;
      for (const r of enabledRules) {
        if (isWhiteTone(origHex) && !isWhiteTone(r.sourceHex)) continue;
        if (isBlackTone(origHex) && !isBlackTone(r.sourceHex)) continue;
        const d = rgbDist(rgb, r.srcRgb);
        if (d <= r.maxDist && d < bestD) {
          bestD = d;
          bestTarget = r.target;
        }
      }
      return bestTarget;
    };
    const mutations = walkAndMutateLottieColors(cloned, withBeakFamily(packProfile?.parts || [], ruleMapper));
    if (mutations > 0) return { lottie: cloned, mutations };
  }

  // 2 & 3. Natural anatomy-aware mapping (using learned PackProfile OR zero-shot auto-anatomy)
  const targets = deriveTargetRolesFromTemplate(template);
  if (!targets) return { lottie: cloned, mutations: 0 };

  const activeProfile =
    packProfile ||
    analyzePackAnatomy([originalLottie], {
      setName: "auto_detected",
      title: "Auto Anatomy",
    });

  return recolorLottieWithProfile(originalLottie, activeProfile, targets);
}

/** Shifts ONLY the character's own anatomical roles naturally — zero Duck/cross-pack color leakage. */
export function recolorLottieRandom(
  originalLottie: Record<string, unknown>,
  hueShift?: number,
  packProfile?: PackProfile | null
): { lottie: Record<string, unknown>; mutations: number; hueShift: number } {
  const shift = typeof hueShift === "number" ? hueShift : 35 + Math.floor(Math.random() * 290);
  const profile =
    packProfile ||
    analyzePackAnatomy([originalLottie], {
      setName: "auto_random",
      title: "Auto Random",
    });

  const bodyPart = profile.parts.find((p) => p.role === "body");
  if (!bodyPart) {
    const cloned = JSON.parse(JSON.stringify(originalLottie)) as Record<string, unknown>;
    const mutations = walkAndMutateLottieColors(cloned, (origHex) => {
      const { r, g, b } = hexToRgb(origHex);
      const { h, s, l } = rgbToHsl(r, g, b);
      if (s < 12 || l < 15 || l > 94 || isWhiteTone(origHex) || isBlackTone(origHex)) return null;
      return hslToHex((h + shift) % 360, clamp(s, 36, 92), l);
    });
    return { lottie: cloned, mutations, hueShift: shift };
  }

  const bRgb = hexToRgb(bodyPart.hex);
  const bHsl = rgbToHsl(bRgb.r, bRgb.g, bRgb.b);
  const newHue = (bHsl.h + shift) % 360;
  const newSat = bHsl.s < 16 ? 58 : clamp(bHsl.s, 42, 92);
  const newLight = bHsl.l > 88 ? 72 : bHsl.l < 22 ? 42 : bHsl.l;
  const newBodyHex = hslToHex(newHue, newSat, newLight);
  const newStrokeHex = hslToHex((newHue + 6) % 360, Math.min(100, newSat + 6), Math.max(15, newLight - 24));
  const newHiHex = hslToHex((newHue - 6 + 360) % 360, Math.max(14, newSat - 8), Math.min(95, newLight + 15));
  const nbRgb = hexToRgb(newBodyHex);
  const nsRgb = hexToRgb(newStrokeHex);
  const newShadowHex = rgbToHex(
    Math.round(nbRgb.r * 0.62 + nsRgb.r * 0.38),
    Math.round(nbRgb.g * 0.62 + nsRgb.g * 0.38),
    Math.round(nbRgb.b * 0.62 + nsRgb.b * 0.38)
  );

  // If the character has an accent part (e.g. cherry stem or duck beak), shift its own hue harmoniously
  let accent: string | undefined;
  let accentStroke: string | undefined;
  let accentHighlight: string | undefined;
  const accentParts = profile.parts.filter((p) => p.role === "accent");
  if (accentParts.length > 0) {
    const primaryAcc =
      accentParts.slice().sort((a, b) => (b.fillCount - b.strokeCount) - (a.fillCount - a.strokeCount))[0];
    const aRgb = hexToRgb(primaryAcc.hex);
    const aHsl = rgbToHsl(aRgb.r, aRgb.g, aRgb.b);
    const accHue = (newHue + 150) % 360;
    const accSat = clamp(aHsl.s < 20 ? 68 : aHsl.s, 45, 95);
    const accLight = clamp(aHsl.l, 38, 62);
    accent = hslToHex(accHue, accSat, accLight);
    accentStroke = hslToHex(accHue, Math.min(100, accSat + 6), Math.max(14, accLight - 24));
    accentHighlight = hslToHex(accHue, Math.max(18, accSat - 8), Math.min(94, accLight + 22));
  }

  const res = recolorLottieWithProfile(originalLottie, profile, {
    body: newBodyHex,
    stroke: newStrokeHex,
    shadow: newShadowHex,
    highlight: newHiHex,
    accent,
    accentStroke,
    accentHighlight,
  });
  return { lottie: res.lottie, mutations: res.mutations, hueShift: shift };
}

/**
 * Recolors a Lottie document cleanly around a single user-supplied Hex color (e.g. /c #FF2E63),
 * using learned pack anatomy or zero-shot natural anatomy so eyes/cheeks/props remain intact.
 */
export function recolorLottieWithHex(
  originalLottie: Record<string, unknown>,
  rawHex: string,
  packProfile?: PackProfile | null
): { lottie: Record<string, unknown>; mutations: number; hex: string } {
  const baseHex = normalizeHex(rawHex);
  const { r, g, b } = hexToRgb(baseHex);
  const { h, s, l } = rgbToHsl(r, g, b);

  const isDark = l < 32;
  const isVeryLight = l > 86;
  const strokeHex = isDark
    ? hslToHex(h, Math.min(100, s + 8), Math.min(72, l + 34))
    : isVeryLight
      ? hslToHex(h, Math.min(32, s + 8), Math.max(50, l - 25))
      : hslToHex((h + 6) % 360, Math.min(100, s + 6), Math.max(14, l - 24));
  const hiHex = isVeryLight
    ? "#FFFFFF"
    : hslToHex((h - 6 + 360) % 360, Math.max(8, s - 8), Math.min(96, l + 16));
  const sRgb = hexToRgb(strokeHex);
  const shadowHex = isDark
    ? hslToHex(h, s, Math.max(7, l - 6))
    : rgbToHex(
        Math.round(r * 0.62 + sRgb.r * 0.38),
        Math.round(g * 0.62 + sRgb.g * 0.38),
        Math.round(b * 0.62 + sRgb.b * 0.38)
      );

  const profile =
    packProfile ||
    analyzePackAnatomy([originalLottie], {
      setName: "auto_hex",
      title: "Auto Hex",
    });

  const res = recolorLottieWithProfile(originalLottie, profile, {
    body: baseHex,
    stroke: strokeHex,
    shadow: shadowHex,
    highlight: hiHex,
  });
  return { lottie: res.lottie, mutations: res.mutations, hex: baseHex };
}

export function stripThemeCharacterPrefix(name: string, shortLabel?: string): string {
  const cleanShort = (shortLabel || "").trim();
  if (cleanShort) return cleanShort;
  const s = String(name || "").trim();
  if (!s) return "";
  const bulletIdx = s.indexOf("•");
  if (bulletIdx > 0 && bulletIdx < s.length - 1) {
    const before = s.slice(0, bulletIdx).trim();
    const after = s.slice(bulletIdx + 1).trim();
    if (before !== "قرمز" && after.length >= 2) return after;
  }
  return s.replace(/^اردک\s+/u, "").trim() || s;
}

/** Fuzzy Persian/English matcher against global templates & presets for /c <query>. */
export function findBestTemplateMatch(
  templates: GlobalTemplate[],
  rawQuery: string
): GlobalTemplate | null {
  const norm = (s: string | undefined): string =>
    (s || "")
      .toLowerCase()
      .replace(/ي/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/[\u200c\s]+/g, " ")
      .trim();

  const q = norm(rawQuery);
  if (!q) return null;

  for (const t of templates) {
    const sl = norm(t.shortLabel);
    const nm = norm(t.name);
    if (sl === q || nm === q || nm === `اردک ${q}`) return t;
  }
  for (const t of templates) {
    const sl = norm(t.shortLabel);
    const nm = norm(t.name);
    if ((sl && sl.includes(q)) || nm.includes(q)) return t;
  }
  for (const t of templates) {
    const hay = norm(`${t.id} ${t.description}`);
    if (hay.includes(q)) return t;
  }
  return null;
}

export function inferPackAccentLabel(title: string, setName: string): string {
  const hay = `${title || ""} ${setName || ""}`.toLowerCase();
  if (/(duck|utya|bird|goose|chick|اردک|مرغ|پرنده)/.test(hay)) return "نوک";
  if (/(cherry|apple|berry|peach|lemon|fruit|plant|flower|leaf|آلبالو|گیلاس|میوه|سیب|گل|برگ|هلو)/.test(hay)) return "چوب و برگ";
  if (/(cat|kitty|bunny|rabbit|bear|dog|puppy|fox|wolf|panda|گربه|خرگوش|خرس|سگ|روباه|پاندا)/.test(hay)) return "گوش و جزئیات";
  if (/(frog|pepe|turtle|dino|قورباغه|پپه|دایناسور)/.test(hay)) return "لب و جزئیات";
  if (/(ghost|skull|robot|alien|روح|ربات)/.test(hay)) return "اکسنت";
  return "جزئیات فرعی";
}

export interface SpecializedPackRecipe {
  slug: string;
  shortLabel: string;
  accentNote: string;
  body: string;
  stroke: string;
  highlight: string;
  accent: string;
  accentStroke: string;
  accentHighlight: string;
}

/**
 * 12 Curated Dual-Part Art-Direction Recipes applied structurally to ANY learned pack.
 * Example: On UtyaDuck -> Red Body + Blue Beak; on a Cherry pack -> Red Cherry + Blue Stem!
 */
export const PACK_SPECIALIZED_RECIPES: SpecializedPackRecipe[] = [
  {
    slug: "red_blue",
    shortLabel: "قرمز • آبی",
    accentNote: "آبی فیروزه‌ای",
    body: "#DD0412",
    stroke: "#9E0914",
    highlight: "#F5414D",
    accent: "#1DD6D6",
    accentStroke: "#00726F",
    accentHighlight: "#CCFFFF",
  },
  {
    slug: "obsidian_gold",
    shortLabel: "آبسیدین طلایی",
    accentNote: "طلای ۲۴ عیار",
    body: "#171412",
    stroke: "#D4A138",
    highlight: "#9A7730",
    accent: "#F5C443",
    accentStroke: "#9A6B11",
    accentHighlight: "#FFF6C4",
  },
  {
    slug: "iridescent_chrome",
    shortLabel: "کروم یاسی",
    accentNote: "یاسی هولوگرام",
    body: "#CFD9E8",
    stroke: "#463E6B",
    highlight: "#E8FFFE",
    accent: "#C89BFF",
    accentStroke: "#5B3782",
    accentHighlight: "#FFF0FB",
  },
  {
    slug: "pearl_coral",
    shortLabel: "مرواریدی",
    accentNote: "مرجانی زنده",
    body: "#F4F7FA",
    stroke: "#94A3B8",
    highlight: "#FFFFFF",
    accent: "#FF5D1F",
    accentStroke: "#C23608",
    accentHighlight: "#FFB484",
  },
  {
    slug: "cyber_lime",
    shortLabel: "نئون لایم",
    accentNote: "لایم سایبری",
    body: "#A3E635",
    stroke: "#3F6212",
    highlight: "#ECFCCB",
    accent: "#22C55E",
    accentStroke: "#14532D",
    accentHighlight: "#BBF7D0",
  },
  {
    slug: "sakura_mint",
    shortLabel: "ساکورا نعنا",
    accentNote: "نعنایی خنک",
    body: "#FF94DE",
    stroke: "#B8329E",
    highlight: "#FFD6F3",
    accent: "#34D399",
    accentStroke: "#047857",
    accentHighlight: "#D1FAE5",
  },
  {
    slug: "cobalt_gold",
    shortLabel: "کبالت طلایی",
    accentNote: "طلایی روشن",
    body: "#2F6BFF",
    stroke: "#0E2A8A",
    highlight: "#93B8FF",
    accent: "#FACC15",
    accentStroke: "#A16207",
    accentHighlight: "#FEF08A",
  },
  {
    slug: "galaxy_cyan",
    shortLabel: "کهکشانی سیان",
    accentNote: "سیان برقی",
    body: "#6D28D9",
    stroke: "#2E1065",
    highlight: "#C4B5FD",
    accent: "#00E5FF",
    accentStroke: "#0284C7",
    accentHighlight: "#CFFAFE",
  },
  {
    slug: "gold_ruby",
    shortLabel: "طلایی یاقوتی",
    accentNote: "یاقوتی تند",
    body: "#F2C14E",
    stroke: "#7A4B08",
    highlight: "#FFF3B8",
    accent: "#E11D48",
    accentStroke: "#881337",
    accentHighlight: "#FDA4AF",
  },
  {
    slug: "cyberpunk_pink",
    shortLabel: "سایبرپانک",
    accentNote: "سرخابی برقی",
    body: "#FCEE09",
    stroke: "#581C87",
    highlight: "#FEF9C3",
    accent: "#FF007F",
    accentStroke: "#831843",
    accentHighlight: "#FBCFE8",
  },
  {
    slug: "matrix_green",
    shortLabel: "ماتریکس",
    accentNote: "سبز هکری",
    body: "#0B120C",
    stroke: "#22C55E",
    highlight: "#15803D",
    accent: "#4ADE80",
    accentStroke: "#166534",
    accentHighlight: "#BBF7D0",
  },
  {
    slug: "arctic_cobalt",
    shortLabel: "یخی قطبی",
    accentNote: "کبالت سرد",
    body: "#BAE6FD",
    stroke: "#0284C7",
    highlight: "#F0F9FF",
    accent: "#2563EB",
    accentStroke: "#1E3A8A",
    accentHighlight: "#DBEAFE",
  },
];

/**
 * Generates 12 pack-exclusive, exact-mapping templates bound strictly to `profile.setName`.
 * Each template pairs the pack's body/stroke/shadow/highlight AND accent part (e.g., beak or cherry stem)
 * using deliberate dual-part contrast while keeping all protected parts (eyes/glare/mouth) untouched.
 */
export function generateSpecializedTemplatesForPack(
  profile: PackProfile,
  addedBy = "admin"
): GlobalTemplate[] {
  const accentLabel = profile.accentLabel || inferPackAccentLabel(profile.title, profile.setName);
  const shortTitle = (profile.title || profile.setName).trim().slice(0, 26);
  const groupLabel = `${profile.icon || "✨"} ${shortTitle}`;
  const cleanPackSlug = profile.setName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "pack";

  const bodyParts = profile.parts.filter((p) => p.role === "body");
  const primaryBody = bodyParts[0] || null;
  const primaryBodyHsl = primaryBody
    ? rgbToHsl(hexToRgb(primaryBody.hex).r, hexToRgb(primaryBody.hex).g, hexToRgb(primaryBody.hex).b)
    : null;
  const accentParts = profile.parts.filter((p) => p.role === "accent");
  const hasAccentPart = accentParts.length > 0;
  const primaryAccent =
    accentParts.slice().sort((a, b) => (b.fillCount - b.strokeCount) - (a.fillCount - a.strokeCount))[0] || null;
  const primaryAccentHsl = primaryAccent
    ? rgbToHsl(hexToRgb(primaryAccent.hex).r, hexToRgb(primaryAccent.hex).g, hexToRgb(primaryAccent.hex).b)
    : null;
  const now = Date.now();

  return PACK_SPECIALIZED_RECIPES.map((rec, idx) => {
    const bRgb = hexToRgb(rec.body);
    const sRgb = hexToRgb(rec.stroke);
    const bHsl = rgbToHsl(bRgb.r, bRgb.g, bRgb.b);
    const shadowHex =
      bHsl.l < 30
        ? hslToHex(bHsl.h, bHsl.s, Math.max(7, bHsl.l - 6))
        : rgbToHex(
            Math.round(bRgb.r * 0.62 + sRgb.r * 0.38),
            Math.round(bRgb.g * 0.62 + sRgb.g * 0.38),
            Math.round(bRgb.b * 0.62 + sRgb.b * 0.38)
          );

    const mappings: GlobalTemplateMapping[] = [];
    profile.parts.forEach((part, pIdx) => {
      if (part.role === "protected") return;
      let target = rec.body;
      let label = `${part.label || part.role} ← ${rec.shortLabel}`;
      if (part.role === "body") {
        if (primaryBody && primaryBodyHsl && part.hex !== primaryBody.hex) {
          const pRgb = hexToRgb(part.hex);
          const pHsl = rgbToHsl(pRgb.r, pRgb.g, pRgb.b);
          const dL = clamp(pHsl.l - primaryBodyHsl.l, -18, 18);
          target = Math.abs(dL) >= 3 ? hslToHex(bHsl.h, bHsl.s, clamp(bHsl.l + dL * 0.75, 8, 97)) : rec.body;
        } else {
          target = rec.body;
        }
      } else if (part.role === "stroke") {
        target = rec.stroke;
      } else if (part.role === "shadow") {
        target = shadowHex;
      } else if (part.role === "highlight") {
        target = rec.highlight;
      } else if (part.role === "accent") {
        if (accentParts.length >= 2 && primaryAccent && primaryAccentHsl && part.hex !== primaryAccent.hex) {
          const aRgb = hexToRgb(part.hex);
          const aHsl = rgbToHsl(aRgb.r, aRgb.g, aRgb.b);
          const isAccStroke =
            (part.strokeCount > part.fillCount && aHsl.l < primaryAccentHsl.l) ||
            aHsl.l <= primaryAccentHsl.l - 16;
          const isAccHi = aHsl.l >= primaryAccentHsl.l + 12 && part.fillCount >= part.strokeCount;
          if (isAccStroke) {
            target = rec.accentStroke;
            label = `دورخط ${accentLabel} ← ${rec.accentNote}`;
          } else if (isAccHi) {
            target = rec.accentHighlight;
            label = `هایلایت ${accentLabel} ← ${rec.accentNote}`;
          } else {
            target = rec.accent;
            label = `${accentLabel} ← ${rec.accentNote}`;
          }
        } else {
          target = rec.accent;
          label = `${accentLabel} ← ${rec.accentNote}`;
        }
      }

      mappings.push({
        id: `mp_${cleanPackSlug}_${rec.slug}_${pIdx}`.slice(0, 48),
        source: normalizeHex(part.hex),
        target: normalizeHex(target),
        tolerance: 4,
        enabled: true,
        label,
      });
    });

    const accentDesc = hasAccentPart ? ` • ${accentLabel}: ${rec.accentNote}` : "";
    return {
      id: `cpt_pack_${cleanPackSlug}_${rec.slug}`.slice(0, 56),
      name: `${shortTitle} • ${rec.shortLabel}`,
      shortLabel: rec.shortLabel,
      group: groupLabel,
      targetPack: profile.setName,
      description: `قالب تخصصی ${shortTitle} (${rec.shortLabel}${accentDesc}) — چشم‌ها و جزئیات ثابت دست‌نخورده می‌ماند`,
      mode: "exact",
      defaultTolerance: 4,
      previewType: profile.setName.toLowerCase() === "utyaduck" ? "utya_duck" : "pack_custom",
      previewColors: {
        body: rec.body,
        stroke: rec.stroke,
        highlight: rec.highlight,
        beak: rec.accent,
        beakStroke: rec.accentStroke,
        beakHighlight: rec.accentHighlight,
        mouth: "#2B1014",
      },
      mappings,
      palette: [],
      adjustments: {
        hue: 0,
        saturation: 0,
        lightness: 0,
        contrast: 0,
        grayscale: false,
        invert: false,
      },
      isGlobal: true,
      createdAt: now + idx,
      updatedAt: now + idx,
      addedBy,
    };
  });
}

const RECIPE_ALIASES: Record<string, string[]> = {
  red_blue: ["red_blue", "redblue", "red", "قرمز آبی", "قرمز • آبی", "قرمز", "قرمز و آبی"],
  obsidian_gold: ["obsidian_gold", "obsidian", "آبسیدین طلایی", "آبسیدین", "مشکی طلایی", "سیاه طلایی"],
  iridescent_chrome: ["iridescent_chrome", "chrome", "کروم یاسی", "کروم", "کروم هفت رنگ", "آینه ای"],
  pearl_coral: ["pearl_coral", "pearl", "white", "مرواریدی", "سفید", "مرجانی"],
  cyber_lime: ["cyber_lime", "lime", "نئون لایم", "لایم", "نئون سبز"],
  sakura_mint: ["sakura_mint", "sakura", "mint", "ساکورا نعنا", "ساکورا", "صورتی نعنا"],
  cobalt_gold: ["cobalt_gold", "cobalt", "کبالت طلایی", "کبالت", "آبی طلایی"],
  galaxy_cyan: ["galaxy_cyan", "galaxy", "کهکشانی سیان", "کهکشانی", "بنفش سیان"],
  gold_ruby: ["gold_ruby", "gold", "ruby", "طلایی یاقوتی", "طلایی", "یاقوتی"],
  cyberpunk_pink: ["cyberpunk_pink", "cyberpunk", "cyber", "سایبرپانک", "سایبر"],
  matrix_green: ["matrix_green", "matrix", "ماتریکس", "هکری"],
  arctic_cobalt: ["arctic_cobalt", "arctic", "ice", "یخی قطبی", "یخی", "قطبی"],
};

function normThemeQuery(s: string | undefined): string {
  return (s || "")
    .toLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[•·\-_]/g, " ")
    .replace(/[‌\s]+/g, " ")
    .trim();
}

export function findCanonicalRecipeMatch(rawQuery: string): SpecializedPackRecipe | null {
  const q = normThemeQuery(rawQuery);
  if (!q) return null;
  for (const rec of PACK_SPECIALIZED_RECIPES) {
    if (normThemeQuery(rec.slug) === q || normThemeQuery(rec.shortLabel) === q) return rec;
    const aliases = RECIPE_ALIASES[rec.slug] || [];
    if (aliases.some((a) => normThemeQuery(a) === q)) return rec;
  }
  for (const rec of PACK_SPECIALIZED_RECIPES) {
    const sl = normThemeQuery(rec.shortLabel);
    const aliases = RECIPE_ALIASES[rec.slug] || [];
    if (sl.includes(q) || q.includes(sl) || aliases.some((a) => normThemeQuery(a).includes(q))) {
      return rec;
    }
  }
  return null;
}

export function buildSingleSpecializedTemplateForPack(
  profile: PackProfile,
  recipe: SpecializedPackRecipe,
  addedBy = "ai"
): GlobalTemplate {
  const all = generateSpecializedTemplatesForPack(profile, addedBy);
  return all.find((t) => t.id.endsWith(`_${recipe.slug}`)) || all[0];
}
