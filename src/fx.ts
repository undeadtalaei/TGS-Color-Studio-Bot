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

/** Every unlocked color cycles through the whole hue wheel once per loop. */
export function makeRainbowLottie(
  lottie: unknown,
  parts: Part[] = []
): { lottie: Record<string, unknown>; mutations: number } {
  const out = structuredClone(lottie) as Record<string, unknown>;
  const start = Number(out.ip) || 0;
  const end = Number(out.op) || 180;
  const locked = lockedToneChecker(parts);
  let mutations = 0;

  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const shape = node as { ty?: unknown; c?: { a?: number; k?: unknown } };
    const k = shape.c?.k;
    if ((shape.ty === "fl" || shape.ty === "st") && shape.c && Array.isArray(k) && typeof k[0] === "number") {
      const rgb = k as number[];
      const hex = toHex(rgb);
      const part = parts.find((p) => dist(p.hex, hex) <= 12);
      const grey = Math.max(...rgb.slice(0, 3)) - Math.min(...rgb.slice(0, 3)) < 0.12;
      const keep = grey || locked(hex) || part?.role === "protected" && !/نوک|beak/i.test(part.label || "") || isFaceLabel(part?.label);
      if (!keep) {
        const frames = Array.from({ length: 7 }, (_, i) => ({
          t: Math.round(start + ((end - start) * i) / 6),
          s: [...rotate(rgb, i * 60), rgb[3] ?? 1],
          ...(i < 6 ? { i: { x: [1], y: [1] }, o: { x: [0], y: [0] } } : {}),
        }));
        shape.c = { a: 1, k: frames };
        mutations++;
      }
    }
    Object.values(node).forEach(visit);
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
