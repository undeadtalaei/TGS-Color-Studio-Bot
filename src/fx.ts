/** Extras: animated rainbow recoloring and "describe a mood, get a color". */
import { isFaceLabel, lockedToneChecker } from "./locked-colors.js";
import { collectGeminiApiKeys } from "./vision-anatomy.js";
import type { AppEnv } from "./types.js";
import type { FetchLike } from "./telegram-api.js";

type Part = { hex: string; role: string; label?: string };

const toHex = (c: number[]) =>
  "#" + c.slice(0, 3).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();

const parseHex255 = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16) || 0,
  parseInt(hex.slice(3, 5), 16) || 0,
  parseInt(hex.slice(5, 7), 16) || 0,
];

/** Rotates the hue of an RGB color (0..1 channels), keeping lightness and saturation. */
function rotate([r, g, b]: number[], degrees: number): number[] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (!d) return [r, g, b];
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + degrees + 720) % 360;
  const x = d * (1 - Math.abs(((h / 60) % 2) - 1));
  const [a, b2, c2] =
    h < 60 ? [d, x, 0] : h < 120 ? [x, d, 0] : h < 180 ? [0, d, x] : h < 240 ? [0, x, d] : h < 300 ? [x, 0, d] : [d, 0, x];
  return [a + min, b2 + min, c2 + min].map((v) => Math.round(v * 1000) / 1000);
}

function hueOf([r, g, b]: number[]): number {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** Local time of each precomposition relative to the main timeline (from its layer's start time). */
function compOffsets(root: any): Map<unknown, number> {
  const offsets = new Map<unknown, number>();
  const assets = new Map<string, any>((root.assets || []).map((a: any) => [a.id, a]));
  const walk = (layers: any[] | undefined, offset: number, depth: number) => {
    for (const layer of layers || []) {
      const asset = layer?.refId ? assets.get(layer.refId) : undefined;
      if (!asset || offsets.has(asset) || depth > 8) continue;
      const next = offset + (Number(layer.st) || 0);
      offsets.set(asset, next);
      walk(asset.layers, next, depth + 1);
    }
  };
  walk(root.layers, 0, 0);
  return offsets;
}

/**
 * All unlocked colors share one hue at any moment and travel the whole wheel once per loop;
 * each keeps its own lightness and saturation, so shading and outlines stay readable.
 */
export type VibePalette = { name: string; body: string; outline: string; accent: string; light: string };

export type FxStyle = { swing?: boolean; disco?: boolean; pulse?: boolean; lite?: boolean; palette?: VibePalette };

export function makeRainbowLottie(
  lottie: unknown,
  parts: Part[] = [],
  style: FxStyle = {}
): { lottie: Record<string, unknown>; mutations: number } {
  const out = structuredClone(lottie) as Record<string, unknown>;
  const start = Number(out.ip) || 0;
  const end = Number(out.op) || 180;
  const locked = lockedToneChecker(parts);
  let mutations = 0;

  const parsedParts = parts.map((p) => {
    const [r, g, b] = parseHex255(p.hex);
    const label = p.label || "";
    return {
      ...p,
      r,
      g,
      b,
      isProtectedNonBeak: p.role === "protected" && !/نوک|beak/i.test(label),
      isFace: isFaceLabel(label),
      isOutline: p.role === "stroke" || /خط دور|دورخط/.test(label),
    };
  });

  const findPart = (rgb: number[]) => {
    const r = Math.round(Math.min(1, Math.max(0, rgb[0] ?? 0)) * 255);
    const g = Math.round(Math.min(1, Math.max(0, rgb[1] ?? 0)) * 255);
    const b = Math.round(Math.min(1, Math.max(0, rgb[2] ?? 0)) * 255);
    for (const p of parsedParts) {
      const dr = p.r - r;
      const dg = p.g - g;
      const db = p.b - b;
      if (dr * dr + dg * dg + db * db <= 144) return p;
    }
    return undefined;
  };

  // Rainbow and disco paint every single color, whatever the pack analysis says.
  const everything = !style.palette && !style.pulse;
  const keeps = (rgb: number[]): boolean => {
    if (everything) return false;
    const hex = toHex(rgb);
    const part = findPart(rgb);
    const grey = Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2]) < 0.12;
    return grey || locked(hex) || Boolean(part?.isProtectedNonBeak) || Boolean(part?.isFace);
  };
  const unit = (v: number[]) => (Math.max(...v.slice(0, 3)) > 1 ? v.map((x, i) => (i < 3 ? x / 255 : x)) : v);
  const span = end > start ? end - start : 180;
  const body = parsedParts.find((p) => p.role === "body" && !p.isFace);
  const baseHue = body ? hueOf([body.r / 255, body.g / 255, body.b / 255]) : 0;
  const offsets = compOffsets(out);
  let offset = 0; // start time of the composition being visited
  const spin = (rgb: number[], t: number) => rotate(rgb, baseHue + (360 * (t + offset - start)) / span - hueOf(rgb));

  /** Re-keys a static or already animated value so that its colors cycle over the loop. */
  const cycle = (k: unknown[], recolor: (value: number[], t: number) => number[]) => {
    const animated = typeof k[0] === "object";
    const source = animated ? (k as Array<{ t: number; s?: number[]; e?: number[]; h?: number }>) : [];
    if (style.palette && !style.pulse && !style.swing && !style.disco) {
      if (!animated) return recolor(k as number[], 0) as unknown[];
      return source.map((f) => ({
        ...f,
        ...(f.s ? { s: recolor(f.s, f.t) } : {}),
        ...(f.e ? { e: recolor(f.e, f.t) } : {}),
      }));
    }
    const valueAt = (t: number): number[] => {
      if (!animated) return k as number[];
      let i = 0;
      while (i + 1 < source.length && source[i + 1].t <= t) i++;
      const from = source[i].s || source[i - 1]?.e || source[i - 1]?.s || [];
      const next = source[i + 1];
      const to = source[i].e || next?.s;
      if (!next || !to || source[i].h === 1 || t <= source[i].t || next.t <= source[i].t) return from;
      const mix = (t - source[i].t) / (next.t - source[i].t);
      return from.map((v, j) => v + ((to[j] ?? v) - v) * mix);
    };
    const steps = style.disco || style.lite ? 6 : 12;
    const times = new Set(Array.from({ length: steps + 1 }, (_, i) => Math.round(start - offset + (span * i) / steps)));
    for (const kf of source) if (kf.t > start - offset && kf.t < end - offset) times.add(kf.t);
    const ordered = [...times].sort((x, y) => x - y);
    return ordered.map((t, i) => ({
      t,
      s: recolor(valueAt(t), t),
      ...(i < ordered.length - 1 ? (style.disco ? { h: 1 } : { i: { x: [1], y: [1] }, o: { x: [0], y: [0] } }) : {}),
    }));
  };

  const firstValue = (k: unknown[]): number[] =>
    typeof k[0] === "object" ? (k[0] as { s?: number[] }).s || [] : (k as number[]);

  // Outlines stay visibly darker than the body, even when their original lightness is about the same.
  const lightness = (c: number[]) => (Math.max(...c.slice(0, 3)) + Math.min(...c.slice(0, 3))) / 2;
  const bodyLightness = body
    ? lightness([body.r / 255, body.g / 255, body.b / 255])
    : 0.55;
  const paletteTargets = style.palette
    ? {
        body: parseHex255(style.palette.body).map((v) => v / 255),
        outline: parseHex255(style.palette.outline).map((v) => v / 255),
        accent: parseHex255(style.palette.accent).map((v) => v / 255),
        light: parseHex255(style.palette.light).map((v) => v / 255),
      }
    : null;
  const paint = (rgb: number[], t: number, isStroke: boolean): number[] => {
    if (everything) {
      const at = style.disco ? Math.floor(((t + offset - start) / span) * 6) / 6 : (t + offset - start) / span;
      // One shared hue; white, black and grey get color too, and outlines stay darker.
      const level = Math.min(0.72, Math.max(0.22, lightness(rgb))) * (isStroke ? 0.65 : 1);
      const chroma = 0.9 * Math.min(level, 1 - level);
      return rotate([level + chroma, level - chroma, level - chroma], 360 * at);
    }
    const part = findPart(rgb);
    const outline = Boolean(part?.isOutline) || (isStroke && part?.role !== "body");
    const factor = outline ? Math.min(1, (bodyLightness * 0.68) / (lightness(rgb) || 1)) : 1;
    if (style.palette) {
      const color = fromPalette(rgb, part?.role, outline);
      const phase = (t + offset - start) / span;
      if (style.pulse) {
        const glow = 0.4 * Math.sin(Math.PI * phase) ** 2;
        return color.map((v) => Math.round((v + (1 - v) * glow) * 1000) / 1000);
      }
      if (style.swing) return rotate(color, 40 * Math.sin(2 * Math.PI * phase));
      if (style.disco) return rotate(color, Math.floor(phase * 6) * 60);
      return color;
    }
    if (style.pulse) {
      // A soft breathing glow: the original color swells towards white and back.
      const glow = 0.45 * Math.sin((Math.PI * (t + offset - start)) / span) ** 2;
      return rgb.slice(0, 3).map((v) => Math.round((v + (1 - v) * glow) * 1000) / 1000);
    }
    // Disco jumps between six colors instead of gliding.
    const at = style.disco ? start + Math.floor(((t + offset - start) / span) * 6) * (span / 6) - offset : t;
    return spin(rgb, at).map((v) => Math.round(v * factor * 1000) / 1000);
  };

  // Palette mode: the role picks the color, the original shade relative to the body keeps the depth.
  const fromPalette = (rgb: number[], role: string | undefined, outline: boolean): number[] => {
    const pt = paletteTargets!;
    const target = outline ? pt.outline : role === "accent" ? pt.accent : role === "highlight" ? pt.light : pt.body;
    if (outline || role === "accent" || role === "highlight") return target;
    const shift = Math.max(-0.22, Math.min(0.22, lightness(rgb) - bodyLightness));
    return target.map((v) => Math.round(Math.min(1, Math.max(0, v + shift)) * 1000) / 1000);
  };

  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const outer = offset;
    offset = offsets.get(node) ?? offset;
    const shape = node as {
      ty?: unknown;
      c?: { a?: number; k?: unknown };
      g?: { p?: number; k?: { a?: number; k?: unknown } };
    };

    const solid = shape.c?.k;
    if ((shape.ty === "fl" || shape.ty === "st") && Array.isArray(solid) && solid.length) {
      const samples = typeof solid[0] === "object" ? (solid as Array<{ s?: number[] }>).map((f) => f.s) : [solid as number[]];
      if (samples.some((v) => v && !keeps(unit(v)))) {
        const frames = cycle(solid, (v, t) => {
          const rgb = unit(v);
          return keeps(rgb) ? rgb : [...paint(rgb, t, shape.ty === "st"), rgb[3] ?? 1];
        });
        shape.c = { a: typeof frames[0] === "object" ? 1 : 0, k: frames };
        mutations++;
      }
    }

    // Gradients store their color stops as [offset, r, g, b, ...], often followed by alpha stops.
    const stops = shape.g?.k?.k;
    const count = Number(shape.g?.p || 0);
    if ((shape.ty === "gf" || shape.ty === "gs") && count > 0 && Array.isArray(stops) && stops.length) {
      const colorsOf = (v: number[]) =>
        Array.from({ length: Math.min(count, Math.floor(v.length / 4)) }, (_, i) => v.slice(i * 4 + 1, i * 4 + 4));
      if (colorsOf(firstValue(stops)).some((c) => !keeps(unit(c)))) {
        const frames = cycle(stops, (v, t) => {
          const next = [...v];
          colorsOf(v).forEach((c, i) => {
            const rgb = unit(c);
            next.splice(i * 4 + 1, 3, ...(keeps(rgb) ? rgb : paint(rgb, t, shape.ty === "gs")));
          });
          return next;
        });
        shape.g!.k = { a: typeof frames[0] === "object" ? 1 : 0, k: frames };
        mutations++;
      }
    }
    Object.values(node).forEach(visit);
    offset = outer;
  };
  visit(out);
  return { lottie: out, mutations };
}

const palette = (name: string, body: string, outline: string, accent: string, light: string): VibePalette => ({
  name,
  body,
  outline,
  accent,
  light,
});

/** Used when no AI is reachable, so common moods always work. */
const BUILTIN_VIBES: Array<[RegExp, VibePalette[]]> = [
  [/غروب|طلوع|sunset|کویر/i, [palette("آسمان نارنجی", "#FF7A3D", "#8A2C4A", "#FFD166", "#FFE8B0"), palette("ارغوان عصر", "#B45CC8", "#4A2272", "#FF8C69", "#FFD0E0")]],
  [/دریا|اقیانوس|آب|ocean|sea/i, [palette("موج فیروزه‌ای", "#21C1C9", "#0B4F71", "#FFD27F", "#C8F7F5"), palette("اعماق", "#2F6FD6", "#132A63", "#5EF2D6", "#A9D4FF")]],
  [/جنگل|طبیعت|بهار|forest/i, [palette("برگ تازه", "#5DBB4F", "#1F5A32", "#FFC94A", "#DDF7B5"), palette("خزه و مه", "#6E9F86", "#2C4A41", "#E8A15A", "#D6EFE2")]],
  [/شب|کهکشان|فضا|night|space/i, [palette("کهکشان", "#5B4BD6", "#1B1446", "#FF5FA2", "#9FE8FF"), palette("نیمه‌شب", "#2E4272", "#0E1533", "#F5D76E", "#AFC3FF")]],
  [/آتش|جهنم|خشم|fire|lava/i, [palette("گدازه", "#FF4B1F", "#6E0F0F", "#FFC300", "#FFE29A"), palette("آتش آبی", "#2D9CFF", "#10307A", "#8EF6FF", "#E0FBFF")]],
  [/عشق|صورتی|رمانتیک|love/i, [palette("آب‌نبات", "#FF6FA5", "#9B1F5A", "#FFB3C7", "#FFE3EC"), palette("رز", "#D93A5E", "#6B1230", "#FFC2A1", "#FFD9DF")]],
  [/یخ|برف|زمستان|ice|winter/i, [palette("یخچال", "#8ED6FF", "#2B6C99", "#E6FBFF", "#FFFFFF"), palette("شفق", "#55E0B0", "#1C4E6E", "#B58CFF", "#DFFFF4")]],
  [/سایبر|نئون|cyber|neon/i, [palette("نئون", "#FF2BD6", "#3A0CA3", "#00F5D4", "#FDFF6B"), palette("ماتریکس", "#1FE06B", "#063B22", "#00C2FF", "#C9FFD9")]],
];

const builtinVibe = (mood: string): VibePalette[] => BUILTIN_VIBES.find(([re]) => re.test(mood))?.[1] || [];

function extractJsonArrayCandidates(raw: string): string[] {
  const candidates: string[] = [];
  const fenced = (raw || "").match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1].trim());
  const text = raw || "";
  for (let start = text.indexOf("["); start >= 0; start = text.indexOf("[", start + 1)) {
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === "[") depth++;
        else if (ch === "]") {
          depth--;
          if (depth === 0) {
            candidates.push(text.slice(start, i + 1));
            break;
          }
        }
      }
    }
  }
  return candidates;
}

/** Reads AI output defensively: only complete palettes with valid HEX colors are used. */
function parsePalettes(raw?: string | Array<{ type?: string; text?: string }>): VibePalette[] {
  const text = Array.isArray(raw) ? raw.map((c) => c?.text || "").join("") : String(raw || "");
  const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
  for (const candidate of extractJsonArrayCandidates(text)) {
    try {
      const parsed = JSON.parse(candidate.replace(/,\s*([}\]])/g, "$1"));
      if (!Array.isArray(parsed)) continue;
      const valid = (parsed as Array<Partial<VibePalette>>)
        .filter((p) => p && isHex(p.body) && isHex(p.outline) && isHex(p.accent) && isHex(p.light))
        .slice(0, 3)
        .map((p) => palette(String(p.name || "وایب").slice(0, 32), p.body!, p.outline!, p.accent!, p.light!));
      if (valid.length) return valid;
    } catch {
      // Try next balanced candidate
    }
  }
  return [];
}

const vibeQuotaCooldown = new Map<string, number>();

/** Three art-directed palettes for a described mood; empty when neither AI nor a built-in matches. */
export async function askVibePalettes(
  env: AppEnv,
  mood: string,
  fetchImpl: FetchLike,
  image?: { mimeType: string; base64: string }
): Promise<VibePalette[]> {
  const prompt = [
    "You are a color art director for animated sticker characters.",
    `Mood or scene (may be Persian): "${mood.slice(0, 200)}"`,
    "Create 3 clearly different palettes. Each needs: name (short, poetic, in Persian), body (main color),",
    "outline (same family, much darker), accent (contrasting details), light (pale glow). Keep the body mid-lightness.",
    image ? "Base every palette on the dominant colors of the attached photo." : "",
    'Reply ONLY with a JSON array: [{"name":"","body":"#RRGGBB","outline":"#RRGGBB","accent":"#RRGGBB","light":"#RRGGBB"}]',
  ].join("\n");
  const deadline = Date.now() + 15000;
  const post = async (
    url: string,
    headers: Record<string, string>,
    body: unknown,
    cooldownId: string,
    capDeadline: number
  ): Promise<any> => {
    const now = Date.now();
    if ((vibeQuotaCooldown.get(cooldownId) || 0) > now) return null;
    const left = capDeadline - now;
    if (left < 1500) return null;
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(Math.min(7000, left))
          : undefined,
      });
      if (res.status === 429) {
        if (vibeQuotaCooldown.size > 64) vibeQuotaCooldown.clear();
        vibeQuotaCooldown.set(cooldownId, Date.now() + 5 * 60_000);
        return null;
      }
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  };

  const providerOrder = (env.AI_PROVIDER_ORDER || "gemini,openrouter")
    .toLowerCase()
    .split(/[,\s]+/)
    .filter(Boolean);
  const allowGemini = providerOrder.includes("gemini");
  const allowOpenRouter = providerOrder.includes("openrouter");
  const geminiKeys = allowGemini ? collectGeminiApiKeys(env).slice(0, 2) : [];
  const orKey = allowOpenRouter ? (env.OPENROUTER_API_KEY || "").trim() : "";

  const tryGemini = async (cap: number): Promise<VibePalette[]> => {
    for (const key of geminiKeys) {
      for (const model of ["gemini-3.5-flash-lite", "gemini-helium"]) {
        if (cap - Date.now() < 1500) return [];
        const data = await post(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          { "x-goog-api-key": key },
          { contents: [{ parts: [{ text: prompt }, ...(image ? [{ inline_data: { mime_type: image.mimeType, data: image.base64 } }] : [])] }] },
          `g:${key.slice(-6)}:${model}`,
          cap
        );
        const found = parsePalettes(data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join(""));
        if (found.length) return found;
      }
    }
    return [];
  };

  const tryOpenRouter = async (cap: number): Promise<VibePalette[]> => {
    if (!orKey) return [];
    const data = await post(
      "https://openrouter.ai/api/v1/chat/completions",
      { Authorization: `Bearer ${orKey}`, "X-Title": "TGS Color Studio" },
      {
        model: "openrouter/free",
        messages: [{
          role: "user",
          content: image
            ? [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: `data:${image.mimeType};base64,${image.base64}` } }]
            : prompt,
        }],
      },
      `or:${orKey.slice(-6)}:free`,
      cap
    );
    return parsePalettes(data?.choices?.[0]?.message?.content);
  };

  if (providerOrder[0] === "openrouter" && orKey) {
    const orFirstCap = geminiKeys.length > 0 ? deadline - 6000 : deadline;
    const orFound = await tryOpenRouter(orFirstCap);
    if (orFound.length) return orFound;
    const gemFound = await tryGemini(deadline);
    if (gemFound.length) return gemFound;
  } else {
    const gemCap = orKey ? deadline - 5000 : deadline;
    const gemFound = await tryGemini(gemCap);
    if (gemFound.length) return gemFound;
    const orFound = await tryOpenRouter(deadline);
    if (orFound.length) return orFound;
  }

  return (image ? [] : builtinVibe(mood));
}

/** One-tap effects shown in the FX menu; none of them needs AI. */
export const FX_PRESETS: Array<{ id: string; label: string; style: FxStyle }> = [
  { id: "rainbow", label: "🌈 رنگین‌کمون", style: {} },
  { id: "disco", label: "🪩 دیسکو", style: { disco: true } },
  { id: "pulse", label: "💫 نبض نور", style: { pulse: true } },
  ...(
    [
      ["sunset", "🌇 غروب", "غروب"],
      ["sea", "🌊 دریا", "دریا"],
      ["forest", "🌿 جنگل", "جنگل"],
      ["night", "🌌 کهکشان", "کهکشان"],
      ["fire", "🔥 گدازه", "آتش"],
      ["neon", "⚡ نئون", "نئون"],
      ["love", "🍭 آب‌نبات", "عشق"],
      ["ice", "❄️ یخی", "یخ"],
    ] as const
  ).map(([id, label, word]) => ({ id, label, style: { palette: builtinVibe(word)[0] } })),
];
