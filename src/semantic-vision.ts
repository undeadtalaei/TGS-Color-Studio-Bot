import type { AppEnv } from "./types.js";
import type { FetchLike } from "./telegram-api.js";
import type { VisionImageInput } from "./vision-anatomy.js";
import type { LottieColorOccurrence } from "./semantic-tgs-edit.js";
import { collectGeminiApiKeys } from "./vision-anatomy.js";

export interface SemanticSelection {
  targetPaths: string[];
  confidence: number;
  explanationFa?: string;
}

export async function selectSemanticLottiePaths(params: {
  env: AppEnv;
  instruction: string;
  image: VisionImageInput;
  occurrences: LottieColorOccurrence[];
  fetchImpl?: FetchLike;
}): Promise<{ ok: true; selection: SemanticSelection; model: string } | { ok: false; reason: string }> {
  const keys = collectGeminiApiKeys(params.env);
  if (!keys.length) return { ok: false, reason: "کلید Gemini برای تشخیص اجزای استیکر تنظیم نشده است." };
  if (!params.occurrences.length) return { ok: false, reason: "رنگ قابل‌تغییری در ساختار استیکر پیدا نشد." };

  const candidates = params.occurrences.slice(0, 180).map((item) => ({
    path: item.path,
    color: item.hex,
    property: item.property,
    layer: item.layerName || null,
    shape: item.shapeName || null,
  }));
  const prompt = [
    "You are a careful vector sticker editing assistant.",
    "Look at the attached sticker thumbnail and identify only the exact visual part requested by the user.",
    "Choose ONLY candidate paths that belong to that part. Do not choose other parts even if they share the same color.",
    "Candidate paths point to Lottie color arrays. Layer and shape names are hints, not guaranteed labels.",
    "If the target part cannot be identified confidently from the image and candidate metadata, return an empty targetPaths array.",
    "Never select eyes, pupils, mouth, teeth, tongue, blush, or unrelated accessories unless the user explicitly names that exact part.",
    "User instruction: " + JSON.stringify(params.instruction.slice(0, 300)),
    "Candidates JSON: " + JSON.stringify(candidates),
    "Return ONLY JSON: { \"targetPaths\": [\"/layers/0/...\"], \"confidence\": 0.0, \"explanationFa\": \"short Persian explanation\" }",
    "Only include paths exactly copied from Candidates JSON. Confidence must be between 0 and 1. Require confidence >= 0.82 to select paths.",
  ].join("\n");

  const fetchImpl = params.fetchImpl || fetch;
  // Try an explicitly configured model first, then maintained stable vision-capable models.
  // The old gemini-2.0-flash default is retired and can return HTTP 404.
  const models = Array.from(new Set([
    params.env.GEMINI_VISION_MODEL?.trim(),
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
  ].filter((value): value is string => Boolean(value))));
  let lastReason = "تحلیل تصویری ناموفق بود.";
  for (const model of models) {
    for (const key of keys.slice(0, 2)) {
      try {
        const response = await fetchImpl(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{
                role: "user",
                parts: [
                  { inline_data: { mime_type: params.image.mimeType || "image/webp", data: params.image.base64 } },
                  { text: prompt },
                ],
              }],
              generationConfig: { temperature: 0.05, responseMimeType: "application/json" },
            }),
            signal: AbortSignal.timeout(14000),
          }
        );
        if (response.status === 429) { lastReason = "سهمیه سرویس تشخیص تصویر فعلاً تکمیل است."; continue; }
        if (response.status === 404) {
          lastReason = `مدل تشخیص تصویر ${model} در دسترس نیست؛ مدل جایگزین امتحان می‌شود.`;
          break;
        }
        if (!response.ok) { lastReason = `سرویس تشخیص تصویر پاسخ HTTP ${response.status} داد.`; continue; }
        const data = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        const raw = data.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "";
        const parsed = JSON.parse(raw.replace(/^```json\s*/i, "").replace(/\s*```$/, "")) as Partial<SemanticSelection>;
        const confidence = typeof parsed.confidence === "number" ? parsed.confidence : Number.NaN;
        const allowed = new Set(candidates.map((candidate) => candidate.path));
        const rawPaths = Array.isArray(parsed.targetPaths) ? parsed.targetPaths : [];
        const targetPaths = Array.from(new Set(
          rawPaths.filter((path): path is string => typeof path === "string" && allowed.has(path))
        ));
        // Reject malformed model output rather than allowing NaN, Infinity, or
        // out-of-range confidence values to pass the safety threshold.
        const validConfidence = Number.isFinite(confidence) && confidence >= 0 && confidence <= 1;
        if (!validConfidence || confidence < 0.82 || !targetPaths.length) {
          return { ok: false, reason: typeof parsed.explanationFa === "string" && parsed.explanationFa.trim()
            ? parsed.explanationFa.trim().slice(0, 180)
            : "بخش موردنظر با اطمینان کافی از بقیه اجزای استیکر قابل تفکیک نبود." };
        }
        return {
          ok: true,
          model,
          selection: {
            targetPaths,
            confidence,
            explanationFa: typeof parsed.explanationFa === "string" ? parsed.explanationFa.slice(0, 180) : undefined,
          },
        };
      } catch {
        lastReason = "پاسخ معتبر از سرویس تشخیص تصویر دریافت نشد.";
      }
    }
  }
  return { ok: false, reason: lastReason };
}
