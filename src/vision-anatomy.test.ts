import { describe, expect, it } from "vitest";
import {
  analyzePackWithVision,
  buildVisionCacheKey,
  fetchWithTimeout,
  isValidVisionImageInput,
} from "./vision-anatomy.js";
import type { FetchLike } from "./telegram-api.js";
import type { AppEnv, PackProfile } from "./types.js";

const emptyParts: Parameters<typeof buildVisionCacheKey>[3] = [];

describe("buildVisionCacheKey", () => {
  it("changes when image content differs only in the middle", () => {
    const prefix = "A".repeat(1100);
    const suffix = "Z".repeat(1100);
    const first = prefix + "B".repeat(1200) + suffix;
    const second = prefix + "C".repeat(1200) + suffix;

    expect(buildVisionCacheKey("model", "pack", [{ mimeType: "image/png", base64: first }], emptyParts))
      .not.toBe(buildVisionCacheKey("model", "pack", [{ mimeType: "image/png", base64: second }], emptyParts));
  });

  it("keeps identical image inputs deterministic", () => {
    const image = { mimeType: "image/webp", base64: "same-image-payload" };
    expect(buildVisionCacheKey("model", "pack", [image], emptyParts))
      .toBe(buildVisionCacheKey("model", "pack", [image], emptyParts));
  });

  it("includes the image MIME type in the fingerprint", () => {
    const base64 = "same-image-payload";
    expect(buildVisionCacheKey("model", "pack", [{ mimeType: "image/png", base64 }], emptyParts))
      .not.toBe(buildVisionCacheKey("model", "pack", [{ mimeType: "image/webp", base64 }], emptyParts));
  });
});

describe("isValidVisionImageInput", () => {
  it("accepts supported MIME types with valid base64 payloads", () => {
    for (const mimeType of ["image/png", "image/jpeg", "image/webp", "image/gif"]) {
      expect(isValidVisionImageInput({ mimeType, base64: "QUJDREVGR0hJSktMTU5PUFFS" })).toBe(true);
    }
  });

  it("rejects unsupported or malformed MIME types", () => {
    expect(isValidVisionImageInput({ mimeType: "text/html", base64: "QUJDREVGR0hJSktMTU5PUFFS" })).toBe(false);
    expect(isValidVisionImageInput({ mimeType: "image/png; charset=utf-8", base64: "QUJDREVGR0hJSktMTU5PUFFS" })).toBe(false);
  });

  it("rejects malformed, empty, and oversized base64 payloads", () => {
    expect(isValidVisionImageInput({ mimeType: "image/png", base64: "not base64 payload!" })).toBe(false);
    expect(isValidVisionImageInput({ mimeType: "image/png", base64: "short" })).toBe(false);
    expect(isValidVisionImageInput({ mimeType: "image/png", base64: "A".repeat(1_400_004) })).toBe(false);
  });

  it("rejects non-object and incomplete inputs", () => {
    expect(isValidVisionImageInput(null)).toBe(false);
    expect(isValidVisionImageInput({ mimeType: "image/png" })).toBe(false);
  });
});

describe("fetchWithTimeout", () => {
  it("aborts when response headers are delayed beyond the timeout", async () => {
    const fetchImpl = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("The operation was aborted", "AbortError")),
          { once: true }
        );
      })) as FetchLike;

    await expect(
      fetchWithTimeout(fetchImpl, "https://example.test", {}, 30, (response) => response.text())
    ).rejects.toThrow(/abort/i);
  });

  it("keeps the timeout active while a stalled response body is consumed", async () => {
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) =>
      new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          init?.signal?.addEventListener(
            "abort",
            () => controller.error(new DOMException("The operation was aborted", "AbortError")),
            { once: true }
          );
        },
      }))) as FetchLike;

    await expect(
      fetchWithTimeout(fetchImpl, "https://example.test", {}, 30, (response) => response.text())
    ).rejects.toThrow(/abort/i);
  });
});

const visionJson = JSON.stringify({
  characterNameFa: "کاراکتر آزمایشی",
  parts: [{ hex: "#112233", role: "body", labelFa: "بدن" }],
});

function makeProfile(setName: string): PackProfile {
  return {
    id: setName,
    setName,
    title: "Test pack",
    icon: "🧪",
    sampleCount: 1,
    parts: [{ hex: "#112233", role: "body", coverage: 1, fillCount: 1, strokeCount: 0 }],
    fingerprint: ["#112233"],
    preserveProps: true,
    updatedAt: Date.now(),
  };
}

function makeEnv(overrides: Partial<AppEnv> = {}): AppEnv {
  return {
    BOT_TOKEN: "test-token",
    GEMINI_API_KEY: "gemini-test-key",
    OPENROUTER_API_KEY: "openrouter-test-key",
    ...overrides,
  };
}

function geminiResponse(rawText = visionJson, status = 200): Response {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: rawText }] } }],
  }), { status });
}

function openRouterResponse(rawText = visionJson, status = 200): Response {
  return new Response(JSON.stringify({
    choices: [{ message: { content: rawText } }],
  }), { status });
}

const validImage = [{ mimeType: "image/png", base64: "QUJDREVGR0hJSktMTU5PUFFS" }];

describe("analyzePackWithVision provider selection and fallback", () => {
  it("uses OpenRouter first when the provider order explicitly requests it", async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      calls.push(url);
      return openRouterResponse();
    };

    const result = await analyzePackWithVision({
      env: makeEnv({ AI_PROVIDER_ORDER: "openrouter,gemini" }),
      profile: makeProfile("provider-order-openrouter-first"),
      images: validImage,
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    expect(result.model).toMatch(/^openrouter:/);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("openrouter.ai");
  });

  it("falls back from Gemini to OpenRouter when Gemini requests fail", async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      calls.push(url);
      return url.includes("generativelanguage.googleapis.com")
        ? new Response("temporary failure", { status: 503 })
        : openRouterResponse();
    };

    const result = await analyzePackWithVision({
      env: makeEnv({ AI_PROVIDER_ORDER: "gemini,openrouter" }),
      profile: makeProfile("fallback-gemini-to-openrouter"),
      images: validImage,
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    expect(result.model).toMatch(/^openrouter:/);
    expect(calls[0]).toContain("generativelanguage.googleapis.com");
    expect(calls.some((url) => url.includes("openrouter.ai"))).toBe(true);
  });

  it("falls back from OpenRouter to Gemini when OpenRouter requests fail", async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      calls.push(url);
      return url.includes("openrouter.ai")
        ? new Response("temporary failure", { status: 503 })
        : geminiResponse();
    };

    const result = await analyzePackWithVision({
      env: makeEnv({ AI_PROVIDER_ORDER: "openrouter,gemini" }),
      profile: makeProfile("fallback-openrouter-to-gemini"),
      images: validImage,
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    expect(result.model).toBe("gemini-helium");
    expect(calls[0]).toContain("openrouter.ai");
    expect(calls.some((url) => url.includes("generativelanguage.googleapis.com"))).toBe(true);
  });

  it("classifies exhausted Gemini quota separately from general API errors", async () => {
    const fetchImpl: FetchLike = async () => new Response("quota exceeded", { status: 429 });

    const result = await analyzePackWithVision({
      env: makeEnv({ OPENROUTER_API_KEY: "", AI_PROVIDER_ORDER: "gemini" }),
      profile: makeProfile("failure-classification-quota"),
      images: validImage,
      fetchImpl,
    });

    expect(result.ok).toBe(false);
    expect(result.reason).toBe("quota_exceeded");
  });

  it("classifies malformed provider JSON as a parse error", async () => {
    const fetchImpl: FetchLike = async () => geminiResponse("not valid JSON");

    const result = await analyzePackWithVision({
      env: makeEnv({ GEMINI_API_KEY: "gemini-parse-test-key", OPENROUTER_API_KEY: "", AI_PROVIDER_ORDER: "gemini" }),
      profile: makeProfile("failure-classification-parse"),
      images: validImage,
      fetchImpl,
    });

    expect(result.ok).toBe(false);
    expect(result.reason).toBe("parse_error");
  });
});
