import { describe, expect, it } from "vitest";
import { buildVisionCacheKey } from "./vision-anatomy.js";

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
