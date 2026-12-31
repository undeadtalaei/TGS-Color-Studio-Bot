import { describe, expect, it, vi } from "vitest";
import { selectSemanticLottiePaths } from "./semantic-vision.js";
import type { AppEnv } from "./types.js";

const env: AppEnv = { BOT_TOKEN: "test", GEMINI_API_KEY: "test-key", GEMINI_VISION_MODEL: "test-model" };
const image = { mimeType: "image/webp", base64: "dGVzdA==" };
const occurrences = [
  { path: "/layers/0/shapes/0/c/k", hex: "#FF0000", property: "fill" as const, layerIndex: 0 },
];

function mockFetch(payload: unknown) {
  return vi.fn(async () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
  }), { status: 200, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;
}

describe("selectSemanticLottiePaths", () => {
  it("accepts only a known candidate path with finite in-range confidence", async () => {
    const fetchImpl = mockFetch({
      targetPaths: [occurrences[0].path, "/not/a/candidate"],
      confidence: 0.91,
      explanationFa: "بخش موردنظر مشخص است.",
    });
    const result = await selectSemanticLottiePaths({ env, instruction: "موها", image, occurrences, fetchImpl });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.selection.targetPaths).toEqual([occurrences[0].path]);
      expect(result.selection.confidence).toBe(0.91);
    }
  });

  it.each([NaN, Infinity, -0.1, 1.01, "0.99", undefined])(
    "rejects invalid confidence value: %s",
    async (confidence) => {
      const fetchImpl = mockFetch({ targetPaths: [occurrences[0].path], confidence });
      const result = await selectSemanticLottiePaths({ env, instruction: "موها", image, occurrences, fetchImpl });
      expect(result.ok).toBe(false);
    }
  );

  it("rejects a high-confidence response when it selects no known candidate", async () => {
    const fetchImpl = mockFetch({ targetPaths: ["/unknown"], confidence: 0.99 });
    const result = await selectSemanticLottiePaths({ env, instruction: "موها", image, occurrences, fetchImpl });
    expect(result.ok).toBe(false);
  });
});
