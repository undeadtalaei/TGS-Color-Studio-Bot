import type { AnatomyRole, AppEnv, PackColorPart, PackProfile } from "./types.js";
import type { FetchLike } from "./telegram-api.js";
import { normalizeHex } from "./tgs-analyzer.js";

const DEFAULT_GEMINI_MODEL = "gemini-flash-latest";
const VALID_ROLES = new Set<AnatomyRole>([
  "body",
  "stroke",
  "shadow",
  "highlight",
  "accent",
  "protected",
]);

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

/**
 * Uses Gemini Vision (default: gemini-2.5-flash) to visually inspect sticker renders
 * and assign accurate anatomical roles + Persian labels to every extracted HEX color.
 */
export async function analyzePackWithVision(params: {
  env: AppEnv;
  profile: PackProfile;
  images: VisionImageInput[];
  isIsolatedColorMap?: boolean;
  fetchImpl?: FetchLike;
}): Promise<VisionAnatomyResult> {
  const apiKey = (params.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return {
      ok: false,
      profile: params.profile,
      reason: "missing_key",
      error: "GEMINI_API_KEY در تنظیمات Vercel ثبت نشده است",
    };
  }
  const validImages = (params.images || []).filter((img) => img && img.base64 && img.base64.length > 20).slice(0, 3);
  if (validImages.length === 0) {
    return {
      ok: false,
      profile: params.profile,
      reason: "no_images",
      error: "تصویر پیش‌نمایش برای تحلیل بینایی در دسترس نبود",
    };
  }

  const model = (params.env.GEMINI_VISION_MODEL || DEFAULT_GEMINI_MODEL).trim();
  const fetchImpl = params.fetchImpl || fetch;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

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

  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: requestParts }],
        generationConfig: {
          temperature: 0.15,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      if (res.status === 404 && !params.env.GEMINI_VISION_MODEL && model !== "gemini-2.5-flash-lite") {
        const fbModel = "gemini-2.5-flash-lite";
        const fbEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${fbModel}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const fbRes = await fetchImpl(fbEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: requestParts }],
            generationConfig: { temperature: 0.15, responseMimeType: "application/json" },
          }),
        });
        if (fbRes.ok) {
          const fbPayload = (await fbRes.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const fbRaw = fbPayload?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
          const fbParsed = JSON.parse(extractJsonText(fbRaw)) as RawGeminiAnatomyJson;
          if (fbParsed && typeof fbParsed === "object") {
            const byHexFb = new Map<string, { role: AnatomyRole; labelFa?: string }>();
            for (const item of Array.isArray(fbParsed.parts) ? fbParsed.parts : []) {
              if (!item?.hex || !item?.role) continue;
              const roleClean = String(item.role).trim().toLowerCase() as AnatomyRole;
              if (!VALID_ROLES.has(roleClean)) continue;
              byHexFb.set(normalizeHex(item.hex), {
                role: roleClean,
                labelFa: typeof item.labelFa === "string" && item.labelFa.trim() ? item.labelFa.trim().slice(0, 28) : undefined,
              });
            }
            const updatedPartsFb = params.profile.parts.map((part) => {
              const hit = byHexFb.get(normalizeHex(part.hex));
              return hit ? { ...part, role: hit.role, label: hit.labelFa || part.label } : part;
            });
            return {
              ok: true,
              profile: {
                ...params.profile,
                title: fbParsed.characterNameFa?.trim() || params.profile.title,
                icon: fbParsed.icon?.trim() || params.profile.icon,
                accentLabel: fbParsed.accentLabelFa?.trim() || params.profile.accentLabel,
                parts: updatedPartsFb,
                visionAnalyzed: true,
                visionSummary: fbParsed.summaryFa?.trim() || undefined,
                updatedAt: Date.now(),
              },
              model: fbModel,
            };
          }
        }
      }
      return {
        ok: false,
        profile: params.profile,
        reason: "api_error",
        error: `Gemini Vision HTTP ${res.status}: ${errBody.slice(0, 140)}`,
        model,
      };
    }

    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = payload?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    const parsed = JSON.parse(extractJsonText(rawText)) as RawGeminiAnatomyJson;

    if (!parsed || typeof parsed !== "object") {
      return {
        ok: false,
        profile: params.profile,
        reason: "parse_error",
        error: "پاسخ بینایی ساختار JSON معتبر نداشت",
        model,
      };
    }

    const byHex = new Map<string, { role: AnatomyRole; labelFa?: string }>();
    for (const item of Array.isArray(parsed.parts) ? parsed.parts : []) {
      if (!item?.hex || !item?.role) continue;
      const roleClean = String(item.role).trim().toLowerCase() as AnatomyRole;
      if (!VALID_ROLES.has(roleClean)) continue;
      byHex.set(normalizeHex(item.hex), {
        role: roleClean,
        labelFa: typeof item.labelFa === "string" && item.labelFa.trim() ? item.labelFa.trim().slice(0, 28) : undefined,
      });
    }

    const updatedParts: PackColorPart[] = params.profile.parts.map((part) => {
      const hit = byHex.get(normalizeHex(part.hex));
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

    const updatedProfile: PackProfile = {
      ...params.profile,
      title:
        typeof parsed.characterNameFa === "string" && parsed.characterNameFa.trim()
          ? parsed.characterNameFa.trim().slice(0, 40)
          : params.profile.title,
      icon:
        typeof parsed.icon === "string" && parsed.icon.trim()
          ? parsed.icon.trim().slice(0, 4)
          : params.profile.icon,
      accentLabel:
        typeof parsed.accentLabelFa === "string" && parsed.accentLabelFa.trim()
          ? parsed.accentLabelFa.trim().slice(0, 28)
          : params.profile.accentLabel,
      parts: updatedParts,
      fingerprint: fingerprint.length >= 2 ? fingerprint : params.profile.fingerprint,
      visionAnalyzed: true,
      visionSummary:
        typeof parsed.summaryFa === "string" && parsed.summaryFa.trim()
          ? parsed.summaryFa.trim().slice(0, 220)
          : undefined,
      updatedAt: Date.now(),
    };

    return { ok: true, profile: updatedProfile, model };
  } catch (err) {
    return {
      ok: false,
      profile: params.profile,
      reason: "api_error",
      error: err instanceof Error ? err.message : "Vision request failed",
      model,
    };
  }
}
