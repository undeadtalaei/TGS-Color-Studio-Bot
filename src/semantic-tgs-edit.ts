import { normalizeHex } from "./tgs-analyzer.js";

export interface SemanticColorMapping {
  from: string;
  to: string;
}

export interface SemanticRecolorResult {
  lottie: Record<string, unknown>;
  changedColorValues: number;
  matchedSourceColors: string[];
}

function hexToLottieColor(hex: string): [number, number, number] {
  const normalized = normalizeHex(hex).slice(1);
  return [
    Number.parseInt(normalized.slice(0, 2), 16) / 255,
    Number.parseInt(normalized.slice(2, 4), 16) / 255,
    Number.parseInt(normalized.slice(4, 6), 16) / 255,
  ];
}

function colorArrayToHex(value: unknown): string | null {
  if (!Array.isArray(value) || value.length < 3) return null;
  const channels = value.slice(0, 3).map(Number);
  if (channels.some((channel) => !Number.isFinite(channel))) return null;
  const scaled = channels.map((channel) => Math.max(0, Math.min(1, channel)));
  const hex = scaled
    .map((channel) => Math.round(channel * 255).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `#${hex}`;
}

/**
 * Recolors exact Lottie solid-fill/stroke color values without changing layer
 * transforms, timing, keyframes, masks, or animation structure.
 *
 * The caller is responsible for selecting semantically correct source colors.
 * This deliberately does not guess which shapes represent a requested body part.
 */
export function recolorLottieSemanticColors(
  source: Record<string, unknown>,
  mappings: SemanticColorMapping[]
): SemanticRecolorResult {
  const normalizedMappings = new Map<string, [number, number, number]>();
  for (const mapping of mappings) {
    const from = normalizeHex(mapping.from);
    const to = normalizeHex(mapping.to);
    if (from === "#000000" && !/^#?0{3}(?:0{3})?$/i.test(mapping.from.trim())) continue;
    normalizedMappings.set(from, hexToLottieColor(to));
  }

  const matched = new Set<string>();
  let changedColorValues = 0;

  const visit = (value: unknown, inColorProperty = false): unknown => {
    if (Array.isArray(value)) {
      if (inColorProperty) {
        const hex = colorArrayToHex(value);
        const replacement = hex ? normalizedMappings.get(hex) : undefined;
        if (hex && replacement) {
          matched.add(hex);
          changedColorValues++;
          return [replacement[0], replacement[1], replacement[2], ...value.slice(3)];
        }
      }
      return value.map((item) => visit(item, inColorProperty));
    }
    if (!value || typeof value !== "object") return value;

    const output: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      output[key] = visit(child, inColorProperty || key === "c");
    }
    return output;
  };

  return {
    lottie: visit(source) as Record<string, unknown>,
    changedColorValues,
    matchedSourceColors: Array.from(matched),
  };
}
