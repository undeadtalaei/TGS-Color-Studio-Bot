import { describe, expect, it } from "vitest";
import { BUILTIN_UTYA_PROFILE, PackProfileManager } from "../src/pack-store.js";
import { analyzePackWithVision } from "../src/vision-anatomy.js";

const env = { BOT_TOKEN: "t" } as never;
const offline = (async () => new Response("", { status: 500 })) as typeof fetch;

describe("regressions", () => {
  it("matches a pack by its color fingerprint", async () => {
    const found = await new PackProfileManager().findProfile(env, { stickerHexes: BUILTIN_UTYA_PROFILE.fingerprint }, offline);
    expect(found?.setName).toBe("UtyaDuck");
  });

  it("moves to the next Gemini model when one is rate limited", async () => {
    const asked: string[] = [];
    const fetchImpl = (async (url: string) => {
      asked.push(url.split("/models/")[1].split(":")[0]);
      if (asked.length === 1) return new Response("", { status: 429 });
      const text = JSON.stringify({ parts: [{ hex: "#FFD527", role: "body" }] });
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
    }) as unknown as typeof fetch;
    const res = await analyzePackWithVision({
      env: { GEMINI_API_KEY: "k-regression" } as never,
      profile: { ...BUILTIN_UTYA_PROFILE, setName: "regression_pack" },
      images: [{ mimeType: "image/webp", base64: "A".repeat(64) }],
      fetchImpl,
    });
    expect(res.ok).toBe(true);
    expect(asked).toHaveLength(2);
    expect(asked[1]).not.toBe(asked[0]);
  });
});
