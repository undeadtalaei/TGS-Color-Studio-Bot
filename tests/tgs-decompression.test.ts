import { describe, expect, it } from "vitest";
import { decompressTgsToLottie } from "../src/tgs-analyzer.js";

describe("TGS decompression limits", () => {
  it("rejects a small gzip that expands beyond the safety cap", async () => {
    const json = JSON.stringify({
      v: "5.5.2",
      ip: 0,
      op: 1,
      layers: [],
      padding: "x".repeat(8 * 1024 * 1024),
    });
    const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());

    expect(compressed.byteLength).toBeLessThan(64 * 1024);
    await expect(decompressTgsToLottie(compressed)).rejects.toThrow(/8 MB safety limit/);
  });

  it("rejects oversized uncompressed JSON before parsing", async () => {
    const json = JSON.stringify({
      v: "5.5.2",
      ip: 0,
      op: 1,
      layers: [],
      padding: "x".repeat(8 * 1024 * 1024),
    });
    await expect(decompressTgsToLottie(new TextEncoder().encode(json))).rejects.toThrow(/8 MB safety limit/);
  });
});
