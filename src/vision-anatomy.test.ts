import { describe, expect, it } from "vitest";
import { buildVisionCacheKey, isValidVisionImageInput } from "./vision-anatomy.js";

const emptyParts = [];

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
