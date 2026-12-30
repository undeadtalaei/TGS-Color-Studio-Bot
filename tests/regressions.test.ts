import { describe, expect, it } from "vitest";
import { BUILTIN_UTYA_PROFILE, PackProfileManager } from "../src/pack-store.js";
import { analyzePackWithVision } from "../src/vision-anatomy.js";
import { recolorLottieRandom, recolorLottieWithHex } from "../src/tgs-analyzer.js";
import { GroupSettingsManager } from "../src/group-store.js";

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

describe("group data privacy", () => {
  it("encrypts group data and never writes it in clear text", async () => {
    let content = Buffer.from(JSON.stringify({ groups: { "-100": { chatId: -100, title: "Secret Group", cooldownSec: 0 } } })).toString("base64");
    const github = (async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") content = JSON.parse(String(init.body)).content;
      return Response.json({ content, sha: "abc" });
    }) as unknown as typeof fetch;
    const ghEnv = { BOT_TOKEN: "123:secret", GITHUB_TOKEN: "g" } as never;

    await new GroupSettingsManager().getSettings(ghEnv, -100, undefined, github);
    const stored = Buffer.from(content, "base64").toString("utf8");
    expect(stored).not.toContain("Secret Group");

    const reread = await new GroupSettingsManager().getSettings(ghEnv, -100, undefined, github);
    expect(reread.title).toBe("Secret Group");
    expect(reread.cooldownSec).toBe(0);
  });
});

describe("locked face colors", () => {
  const colorsAfter = (parts: Array<[string, string]>, inputs: string[]) => {
    const shapes = inputs.map((hex) => ({
      ty: "fl",
      c: { k: [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).concat(1) },
    }));
    const out = recolorLottieWithHex({ layers: [{ shapes }] }, "#FF2E63", {
      ...BUILTIN_UTYA_PROFILE,
      parts: parts.map(([hex, role]) => ({ hex, role: role as never, coverage: 1, fillCount: 3, strokeCount: 0 })),
    }).lottie as { layers: Array<{ shapes: Array<{ c: { k: number[] } }> }> };
    return out.layers[0].shapes.map((s) => s.c.k.slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join(""));
  };

  it("keeps eye whites and pupils even if the profile marks them recolorable", () => {
    const out = colorsAfter([["#FFD527", "body"], ["#FFFFFF", "highlight"], ["#000000", "stroke"]], ["#FFD527", "#FFFFFF", "#000000"]);
    expect(out[0]).not.toBe("ffd527");
    expect(out.slice(1)).toEqual(["ffffff", "000000"]);
  });

  it("still recolors a white character", () => {
    expect(colorsAfter([["#FFFFFF", "body"]], ["#FFFFFF"])[0]).not.toBe("ffffff");
  });
});

describe("beak colors", () => {
  it("recolors the outline and inside of the beak together with the beak", () => {
    const inputs = ["#FF5D1F", "#CF3502", "#7D0909"];
    const shapes = inputs.map((hex) => ({
      ty: "fl",
      c: { k: [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).concat(1) },
    }));
    const out = recolorLottieRandom({ layers: [{ shapes }] }, 100, BUILTIN_UTYA_PROFILE).lottie as {
      layers: Array<{ shapes: Array<{ c: { k: number[] } }> }>;
    };
    const hues = out.layers[0].shapes.map((s) => {
      const [r, g, b] = s.c.k;
      const max = Math.max(r, g, b);
      const d = max - Math.min(r, g, b);
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return (h * 60 + 360) % 360;
    });
    expect(Math.abs(hues[0] - 15)).toBeGreaterThan(30);
    for (const h of hues.slice(1)) expect(Math.abs(h - hues[0])).toBeLessThan(4);
  });
});
