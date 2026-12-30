/** Extras: animated rainbow recoloring and "describe a mood, get a color". */
import { isFaceLabel, lockedToneChecker } from "./locked-colors.js";
import { collectGeminiApiKeys } from "./vision-anatomy.js";
import type { AppEnv } from "./types.js";
import type { FetchLike } from "./telegram-api.js";

type Part = { hex: string; role: string; label?: string };

const toHex = (c: number[]) =>
  "#" + c.slice(0, 3).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();

const dist = (a: string, b: string) =>
  Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));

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
export function makeRainbowLottie(
  lottie: unknown,
  parts: Part[] = []
): { lottie: Record<string, unknown>; mutations: number } {
  const out = structuredClone(lottie) as Record<string, unknown>;
  const start = Number(out.ip) || 0;
  const end = Number(out.op) || 180;
  const locked = lockedToneChecker(parts);
  let mutations = 0;

  const keeps = (rgb: number[]): boolean => {
    const hex = toHex(rgb);
    const part = parts.find((p) => dist(p.hex, hex) <= 12);
    const grey = Math.max(...rgb.slice(0, 3)) - Math.min(...rgb.slice(0, 3)) < 0.12;
    return (
      grey ||
      locked(hex) ||
      (part?.role === "protected" && !/نوک|beak/i.test(part.label || "")) ||
      isFaceLabel(part?.label)
    );
  };
  const unit = (v: number[]) => (Math.max(...v.slice(0, 3)) > 1 ? v.map((x, i) => (i < 3 ? x / 255 : x)) : v);
  const span = end - start;
  const body = parts.find((p) => p.role === "body" && !isFaceLabel(p.label));
  const baseHue = body ? hueOf([1, 3, 5].map((i) => parseInt(body.hex.slice(i, i + 2), 16) / 255)) : 0;
  const offsets = compOffsets(out);
  let offset = 0; // start time of the composition being visited
  const spin = (rgb: number[], t: number) => rotate(rgb, baseHue + (360 * (t + offset - start)) / span - hueOf(rgb));

  /** Re-keys a static or already animated value so that its colors cycle over the loop. */
  const cycle = (k: unknown[], recolor: (value: number[], t: number) => number[]) => {
    const animated = typeof k[0] === "object";
    const source = animated ? (k as Array<{ t: number; s?: number[]; e?: number[]; h?: number }>) : [];
    const valueAt = (t: number): number[] => {
      if (!animated) return k as number[];
      let i = 0;
      while (i + 1 < source.length && source[i + 1].t <= t) i++;
      const from = source[i].s || source[i - 1]?.e || source[i - 1]?.s || [];
      const next = source[i + 1];
      const to = source[i].e || next?.s;
      if (!next || !to || source[i].h === 1 || t <= source[i].t) return from;
      const mix = (t - source[i].t) / (next.t - source[i].t);
      return from.map((v, j) => v + ((to[j] ?? v) - v) * mix);
    };
    const times = new Set(Array.from({ length: 13 }, (_, i) => Math.round(start - offset + (span * i) / 12)));
    for (const kf of source) if (kf.t > start - offset && kf.t < end - offset) times.add(kf.t);
    const ordered = [...times].sort((x, y) => x - y);
    return ordered.map((t, i) => ({
      t,
      s: recolor(valueAt(t), t),
      ...(i < ordered.length - 1 ? { i: { x: [1], y: [1] }, o: { x: [0], y: [0] } } : {}),
    }));
  };

  const firstValue = (k: unknown[]): number[] =>
    typeof k[0] === "object" ? (k[0] as { s?: number[] }).s || [] : (k as number[]);

  // Outlines stay visibly darker than the body, even when their original lightness is about the same.
  const lightness = (c: number[]) => (Math.max(...c.slice(0, 3)) + Math.min(...c.slice(0, 3))) / 2;
  const bodyLightness = body
    ? lightness([1, 3, 5].map((i) => parseInt(body.hex.slice(i, i + 2), 16) / 255))
    : 0.55;
  const paint = (rgb: number[], t: number, isStroke: boolean): number[] => {
    const part = parts.find((p) => dist(p.hex, toHex(rgb)) <= 12);
    const outline = part?.role === "stroke" || /خط دور|دورخط/.test(part?.label || "") || (isStroke && part?.role !== "body");
    const factor = outline ? Math.min(1, (bodyLightness * 0.68) / (lightness(rgb) || 1)) : 1;
    return spin(rgb, t).map((v) => Math.round(v * factor * 1000) / 1000);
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
        shape.c = { a: 1, k: frames };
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
        shape.g!.k = { a: 1, k: frames };
        mutations++;
      }
    }
    Object.values(node).forEach(visit);
    offset = outer;
  };
  visit(out);
  return { lottie: out, mutations };
}

/** Asks the configured AI for one theme color matching a described mood. Returns null when unavailable. */
export async function askVibeColor(env: AppEnv, mood: string, fetchImpl: FetchLike): Promise<string | null> {
  const prompt = `Pick ONE vivid, mid-lightness HEX color for a sticker character that evokes this mood or scene: "${mood.slice(0, 200)}". Reply with the HEX code only.`;
  const pick = (text?: string) => {
    const hex = /#[0-9a-fA-F]{6}\b/.exec(text || "")?.[0];
    return hex ? hex.toUpperCase() : null;
  };
  const deadline = Date.now() + 15000;
  const post = async (url: string, headers: Record<string, string>, body: unknown): Promise<any> => {
    const left = deadline - Date.now();
    if (left < 1500) return null;
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.min(7000, left)),
      });
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  };

  for (const key of collectGeminiApiKeys(env).slice(0, 2)) {
    for (const model of ["gemini-3.5-flash-lite", "gemini-helium"]) {
      const data = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { "x-goog-api-key": key },
        { contents: [{ parts: [{ text: prompt }] }] }
      );
      const hex = pick(data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join(""));
      if (hex) return hex;
    }
  }
  const orKey = (env.OPENROUTER_API_KEY || "").trim();
  if (!orKey) return null;
  const data = await post(
    "https://openrouter.ai/api/v1/chat/completions",
    { Authorization: `Bearer ${orKey}` },
    { model: "openrouter/free", messages: [{ role: "user", content: prompt }] }
  );
  return pick(data?.choices?.[0]?.message?.content);
}
