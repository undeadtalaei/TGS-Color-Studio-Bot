import { normalizeHex } from "./tgs-analyzer.js";

export interface SemanticColorMapping {
  from: string;
  to: string;
  /** Optional JSON-style paths returned by collectLottieColorOccurrences. */
  targetPaths?: string[];
}

export interface SemanticRecolorResult {
  lottie: Record<string, unknown>;
  changedColorValues: number;
  matchedSourceColors: string[];
}

export interface LottieColorOccurrence {
  path: string;
  hex: string;
  property: "fill" | "stroke" | "unknown";
  layerIndex: number | null;
  layerName?: string;
  shapeName?: string;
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
  const hex = channels
    .map((channel) => Math.round(Math.max(0, Math.min(1, channel)) * 255).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `#${hex}`;
}

function pointer(path: Array<string | number>): string {
  return "/" + path.map((part) => String(part).replace(/~/g, "~0").replace(/\//g, "~1")).join("/");
}

/** Enumerates solid fill/stroke color values, including animated keyframe values. */
export function collectLottieColorOccurrences(source: Record<string, unknown>): LottieColorOccurrence[] {
  const occurrences: LottieColorOccurrence[] = [];
  const walk = (
    value: unknown,
    path: Array<string | number>,
    layerIndex: number | null,
    layerName?: string,
    shapeName?: string,
    property: "fill" | "stroke" | "unknown" = "unknown",
    inColorValue = false
  ): void => {
    if (Array.isArray(value)) {
      if (inColorValue) {
        const hex = colorArrayToHex(value);
        if (hex) occurrences.push({ path: pointer(path), hex, property, layerIndex, layerName, shapeName });
      }
      value.forEach((child, index) => walk(child, [...path, index], layerIndex, layerName, shapeName, property, inColorValue));
      return;
    }
    if (!value || typeof value !== "object") return;
    const obj = value as Record<string, unknown>;
    const ty = String(obj.ty || "").toLowerCase();
    const nextProperty: "fill" | "stroke" | "unknown" =
      ty === "fl" || ty === "gf" ? "fill" : ty === "st" || ty === "gs" ? "stroke" : property;
    const nextShapeName = typeof obj.nm === "string" ? obj.nm : shapeName;
    for (const [key, child] of Object.entries(obj)) {
      const isColorProperty = key === "c" && (ty === "fl" || ty === "st" || ty === "gf" || ty === "gs");
      walk(child, [...path, key], layerIndex, layerName, nextShapeName, nextProperty, isColorProperty || (inColorValue && key !== "a"));
    }
  };

  const visitLayerList = (layersValue: unknown, prefix: Array<string | number>): void => {
    if (!Array.isArray(layersValue)) return;
    layersValue.forEach((layer, index) => {
      const obj = layer && typeof layer === "object" ? (layer as Record<string, unknown>) : {};
      walk(layer, [...prefix, index], index, typeof obj.nm === "string" ? obj.nm : undefined);
    });
  };

  visitLayerList(source.layers, ["layers"]);
  // Lottie pre-compositions store their own layers under assets[].layers.
  // Keep the exact asset path so recoloring can safely target those shapes too.
  if (Array.isArray(source.assets)) {
    source.assets.forEach((asset, assetIndex) => {
      if (asset && typeof asset === "object") {
        visitLayerList((asset as Record<string, unknown>).layers, ["assets", assetIndex, "layers"]);
      }
    });
  }
  return occurrences;
}

/**
 * Recolors selected Lottie solid-fill/stroke color values without changing layer
 * transforms, timing, keyframes, masks, or animation structure.
 *
 * targetPaths scopes a mapping to exact color-value paths, preventing an equal
 * color used by an unrelated shape from being changed accidentally.
 */
export function recolorLottieSemanticColors(
  source: Record<string, unknown>,
  mappings: SemanticColorMapping[]
): SemanticRecolorResult {
  const normalizedMappings = mappings.map((mapping) => ({
    from: normalizeHex(mapping.from),
    to: hexToLottieColor(normalizeHex(mapping.to)),
    targetPaths: mapping.targetPaths ? new Set(mapping.targetPaths) : null,
  }));
  const matched = new Set<string>();
  let changedColorValues = 0;

  const visit = (value: unknown, path: Array<string | number>, inColorProperty = false): unknown => {
    if (Array.isArray(value)) {
      if (inColorProperty) {
        const hex = colorArrayToHex(value);
        const match = hex
          ? normalizedMappings.find((mapping) =>
              mapping.from === hex && (!mapping.targetPaths || mapping.targetPaths.has(pointer(path)))
            )
          : undefined;
        if (hex && match) {
          matched.add(hex);
          changedColorValues++;
          return [match.to[0], match.to[1], match.to[2], ...value.slice(3)];
        }
      }
      return value.map((item, index) => visit(item, [...path, index], inColorProperty));
    }
    if (!value || typeof value !== "object") return value;

    const obj = value as Record<string, unknown>;
    const ty = String(obj.ty || "").toLowerCase();
    const output: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(obj)) {
      const isColorProperty = key === "c" && (ty === "fl" || ty === "st" || ty === "gf" || ty === "gs");
      output[key] = visit(child, [...path, key], isColorProperty || (inColorProperty && key !== "a"));
    }
    return output;
  };

  return {
    lottie: visit(source, []) as Record<string, unknown>,
    changedColorValues,
    matchedSourceColors: Array.from(matched),
  };
}
