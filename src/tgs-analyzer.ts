import type { DuckPreviewColors, GlobalTemplate, GlobalTemplateMapping } from "./types.js";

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

export async function decompressTgsToLottie(bytes: Uint8Array): Promise<Record<string, unknown>> {
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  let jsonText: string;

  if (isGzip) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("DecompressionStream is unavailable in this runtime");
    }
    const ds = new DecompressionStream("gzip");
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(ds);
    jsonText = await new Response(stream).text();
  } else {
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
  const writer = cs.writable.getWriter();
  await writer.write(jsonBytes as BufferSource);
  await writer.close();
  const ab = await new Response(cs.readable).arrayBuffer();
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

/**
 * Recolors a Lottie document using a GlobalTemplate (exact mappings or luminance-sorted palette).
 * Returns a deep-cloned recolored Lottie plus the number of mutated color nodes.
 */
export function recolorLottieWithTemplate(
  originalLottie: Record<string, unknown>,
  template: GlobalTemplate
): { lottie: Record<string, unknown>; mutations: number } {
  const cloned = JSON.parse(JSON.stringify(originalLottie)) as Record<string, unknown>;
  const enabledRules = (template.mappings || [])
    .filter((m) => m.enabled !== false && isValidHex(m.source) && isValidHex(m.target))
    .map((m) => ({
      srcRgb: hexToRgb(m.source),
      target: normalizeHex(m.target),
      // Convert Delta-E tolerance (~3-12) to perceptual RGB threshold
      maxDist: Math.max(18, Math.min(120, Number(m.tolerance || 3) * 8.5)),
    }));

  if (template.mode === "exact" && enabledRules.length > 0) {
    const mutations = walkAndMutateLottieColors(cloned, (origHex) => {
      const rgb = hexToRgb(origHex);
      let bestTarget: string | null = null;
      let bestD = Infinity;
      for (const r of enabledRules) {
        const d = rgbDist(rgb, r.srcRgb);
        if (d <= r.maxDist && d < bestD) {
          bestD = d;
          bestTarget = r.target;
        }
      }
      return bestTarget;
    });
    if (mutations > 0) return { lottie: cloned, mutations };
  }

  // Fallback / palette mode: luminance-sorted remap (preserves pure black/white eyes & outlines)
  const targetPalette = (
    template.palette && template.palette.length > 0
      ? template.palette
      : enabledRules.map((r) => r.target)
  )
    .filter((h) => isValidHex(h))
    .map((h) => normalizeHex(h));

  if (targetPalette.length === 0) return { lottie: cloned, mutations: 0 };

  const lum = (hex: string): number => {
    const { r, g, b } = hexToRgb(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const sortedTargets = [...targetPalette].sort((a, b) => lum(a) - lum(b));
  const stats = extractLottieColorStats(cloned);
  const chromaticHexes = stats
    .filter((s) => {
      const { r, g, b } = hexToRgb(s.hex);
      const { s: sat, l } = rgbToHsl(r, g, b);
      // Keep pure black eyes/lines and near-pure white sclera untouched
      return !(sat < 10 && (l < 14 || l > 95));
    })
    .map((s) => s.hex)
    .sort((a, b) => lum(a) - lum(b));

  const lookup = new Map<string, string>();
  chromaticHexes.forEach((srcHex, idx) => {
    const pos = chromaticHexes.length <= 1 ? 0.5 : idx / (chromaticHexes.length - 1);
    const tIdx = Math.min(sortedTargets.length - 1, Math.round(pos * (sortedTargets.length - 1)));
    lookup.set(srcHex, sortedTargets[tIdx]);
  });

  const mutations = walkAndMutateLottieColors(cloned, (origHex) => lookup.get(origHex) || null);
  return { lottie: cloned, mutations };
}

/** Shifts all chromatic colors in a Lottie by a vibrant random hue offset while protecting eyes/outlines. */
export function recolorLottieRandom(
  originalLottie: Record<string, unknown>,
  hueShift?: number
): { lottie: Record<string, unknown>; mutations: number; hueShift: number } {
  const cloned = JSON.parse(JSON.stringify(originalLottie)) as Record<string, unknown>;
  const shift = typeof hueShift === "number" ? hueShift : 35 + Math.floor(Math.random() * 290);
  const mutations = walkAndMutateLottieColors(cloned, (origHex) => {
    const { r, g, b } = hexToRgb(origHex);
    const { h, s, l } = rgbToHsl(r, g, b);
    if (s < 10 && (l < 14 || l > 95)) return null;
    return hslToHex((h + shift) % 360, Math.min(100, Math.max(s, 36)), l);
  });
  return { lottie: cloned, mutations, hueShift: shift };
}

/**
 * Recolors a Lottie document cleanly around a single user-supplied Hex color (e.g. /c #FF2E63).
 * Preserves Utya Duck beak/eyes when detected, or maps chromatic tones along a contrast-safe ramp.
 */
export function recolorLottieWithHex(
  originalLottie: Record<string, unknown>,
  rawHex: string
): { lottie: Record<string, unknown>; mutations: number; hex: string } {
  const baseHex = normalizeHex(rawHex);
  const { r, g, b } = hexToRgb(baseHex);
  const { h, s, l } = rgbToHsl(r, g, b);

  const isDark = l < 32;
  const isVeryLight = l > 86;
  const strokeHex = isDark
    ? hslToHex(h, Math.min(100, s + 8), Math.min(72, l + 34))
    : isVeryLight
      ? hslToHex(h, Math.min(35, s + 8), Math.max(48, l - 26))
      : hslToHex((h + 6) % 360, Math.min(100, s + 6), Math.max(14, l - 24));
  const shadowHex = isDark
    ? hslToHex(h, s, Math.max(8, l - 8))
    : hslToHex((h + 10) % 360, Math.min(100, s + 4), Math.max(18, l - 13));
  const hiHex = isVeryLight
    ? "#FFFFFF"
    : hslToHex((h - 6 + 360) % 360, Math.max(8, s - 8), Math.min(96, l + 16));

  const stats = extractLottieColorStats(originalLottie);
  const hasDuckYellow = Boolean(findNearColor(stats, UTYA_SOURCE.body, 22));

  const syntheticTemplate: GlobalTemplate = {
    id: `hex_${baseHex.slice(1).toLowerCase()}`,
    name: `رنگ ${baseHex}`,
    group: "Custom Hex",
    description: `تغییر رنگ فوری با کد ${baseHex}`,
    mode: hasDuckYellow ? "exact" : "palette",
    defaultTolerance: 3,
    mappings: hasDuckYellow
      ? [
          { id: "hx_body", source: UTYA_SOURCE.body, target: baseHex, tolerance: 3, enabled: true },
          { id: "hx_stroke", source: UTYA_SOURCE.stroke, target: strokeHex, tolerance: 3, enabled: true },
          { id: "hx_hi", source: UTYA_SOURCE.highlight, target: hiHex, tolerance: 3, enabled: true },
        ]
      : [],
    palette: [strokeHex, shadowHex, baseHex, hiHex],
    isGlobal: true,
    createdAt: Date.now(),
  };

  const res = recolorLottieWithTemplate(originalLottie, syntheticTemplate);
  return { lottie: res.lottie, mutations: res.mutations, hex: baseHex };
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
