import { describe, expect, it } from "vitest";
import { BUILTIN_UTYA_PROFILE, PackProfileManager } from "../src/pack-store.js";
import { analyzePackWithVision } from "../src/vision-anatomy.js";
import { FX_PRESETS, askVibePalettes, makeRainbowLottie } from "../src/fx.js";
import { listStickerColors, recolorLottieRandom, recolorLottieWithHex } from "../src/tgs-analyzer.js";
import { GroupSettingsManager } from "../src/group-store.js";
import { buildAiKnownPackPickerScreen } from "../src/bot-ui.js";

const env = { BOT_TOKEN: "t" } as never;
const offline = (async () => new Response("", { status: 500 })) as typeof fetch;

describe("regressions", () => {
  it("matches a pack by its color fingerprint", async () => {
    const found = await new PackProfileManager().findProfile(env, { stickerHexes: BUILTIN_UTYA_PROFILE.fingerprint }, offline);
    expect(found?.setName).toBe("UtyaDuck");
  });

  it("shows a text-correction action on a newly learned AI result", () => {
    const screen = buildAiKnownPackPickerScreen({
      profile: BUILTIN_UTYA_PROFILE,
      originKey: "origin_feedback_test",
      studioUrl: "https://example.com/studio",
      isGroup: true,
      justLearned: true,
    });
    const markup = JSON.stringify(screen.replyMarkup);
    expect(markup).toContain("ai:feedback:origin_feedback_test");
  });

  it("sends user feedback to Vision and bypasses the previous analysis cache", async () => {
    const prompts: string[] = [];
    const profile = { ...BUILTIN_UTYA_PROFILE, setName: "feedback_text_regression" };
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || "{}")) as { contents?: Array<{ parts?: Array<{ text?: string }> }> };
      prompts.push(body.contents?.[0]?.parts?.find((part) => typeof part.text === "string")?.text || "");
      const text = JSON.stringify({ parts: [{ hex: profile.parts[0].hex, role: "accent", labelFa: "نوک" }] });
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
    }) as unknown as typeof fetch;
    const params = {
      env: { GEMINI_API_KEY: "k-feedback-regression" } as never,
      profile,
      images: [{ mimeType: "image/webp", base64: "F".repeat(64) }],
      fetchImpl,
    };
    const first = await analyzePackWithVision(params);
    const feedback = "این رنگ مربوط به نوک است، نه بدنه.";
    const corrected = await analyzePackWithVision({ ...params, correctionText: feedback });
    expect(first.ok).toBe(true);
    expect(corrected.ok).toBe(true);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain(feedback);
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
    const inputs = ["#FF5D1F", "#CF3502", "#7D0909", "#FF9D6B"];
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

describe("color report", () => {
  it("lists each sticker color once without changing the sticker", () => {
    const fill = { ty: "fl", c: { k: [1, 0, 0, 1] } };
    const lottie = { layers: [{ shapes: [fill, structuredClone(fill)] }] };
    const before = JSON.stringify(lottie);
    expect(listStickerColors(lottie)).toEqual(["#FF0000"]);
    expect(JSON.stringify(lottie)).toBe(before);
  });
});

describe("rainbow", () => {
  it("animates colored shapes, loops seamlessly and leaves eye whites alone", () => {
    const fill = (k: number[]) => ({ ty: "fl", c: { a: 0, k } });
    const input = { ip: 0, op: 180, layers: [{ shapes: [fill([1, 0, 0, 1]), fill([1, 1, 1, 1])] }] };
    const out = makeRainbowLottie(input).lottie as { layers: Array<{ shapes: Array<{ c: { a: number; k: any[] } }> }> };
    const [red, white] = out.layers[0].shapes;
    expect(red.c.a).toBe(1);
    expect(red.c.k[12].s).toEqual(red.c.k[0].s);
    expect(red.c.k[4].s).toEqual([0, 1, 0, 1]);
    expect(white.c.a).toBe(0);
  });
});

describe("rainbow body", () => {
  it("also animates gradient fills and already animated colors", () => {
    const gradient = { ty: "gf", g: { p: 2, k: { a: 0, k: [0, 1, 0, 0, 1, 1, 0.5, 0] } } };
    const animated = { ty: "fl", c: { a: 1, k: [{ t: 0, s: [1, 0.69, 0.09, 1] }, { t: 90, s: [1, 0.73, 0.21, 1] }] } };
    const out = makeRainbowLottie({ ip: 0, op: 180, layers: [{ shapes: [gradient, animated] }] });
    const [g, a] = (out.lottie as any).layers[0].shapes;
    expect(out.mutations).toBe(2);
    expect(g.g.k.a).toBe(1);
    expect(g.g.k.k[4].s.slice(1, 4)).toEqual([0, 1, 0]);
    expect(a.c.k.length).toBeGreaterThan(2);
    expect(a.c.k[4].s).not.toEqual(a.c.k[0].s);
  });
});

describe("rainbow sync", () => {
  it("gives different colors the same hue at every moment, also inside precompositions", () => {
    const fill = (k: number[]) => ({ ty: "fl", c: { a: 0, k } });
    const out = makeRainbowLottie({
      ip: 0,
      op: 180,
      layers: [{ shapes: [fill([0, 0, 1, 1])] }, { refId: "c", st: 30 }],
      assets: [{ id: "c", layers: [{ shapes: [fill([0, 1, 0, 1])] }] }],
    }).lottie as any;
    const top = out.layers[0].shapes[0].c.k;
    const nested = out.assets[0].layers[0].shapes[0].c.k;
    // local frame 0 of the precomposition is main frame 30
    expect(nested[0].t).toBe(-30);
    for (const frame of nested) {
      const same = top.find((f: any) => f.t === frame.t + 30);
      if (same) expect(frame.s).toEqual(same.s);
    }
  });
});

describe("rainbow outline", () => {
  it("keeps the outline darker than the body in the same hue", () => {
    const paint = (ty: string, k: number[]) => ({ ty, c: { a: 0, k } });
    const out = makeRainbowLottie({
      ip: 0,
      op: 180,
      layers: [{ shapes: [paint("fl", [1, 0.69, 0.09, 1]), paint("st", [1, 0.07, 0, 1])] }],
    }).lottie as any;
    const [fill, stroke] = out.layers[0].shapes;
    for (const i of [0, 4, 8]) {
      expect(Math.max(...stroke.c.k[i].s.slice(0, 3))).toBeLessThan(Math.max(...fill.c.k[i].s.slice(0, 3)) * 0.85);
    }
  });
});

describe("vibe and disco", () => {
  const fill = (k: number[]) => ({ ty: "fl", c: { a: 0, k } });
  const sticker = () => ({ ip: 0, op: 180, layers: [{ shapes: [fill([1, 0.69, 0.09, 1]), fill([1, 1, 1, 1])] }] });

  it("applies a static palette and leaves eye whites alone", () => {
    const palette = { name: "x", body: "#0000FF", outline: "#000066", accent: "#00FF00", light: "#CCCCFF" };
    const [body, white] = (makeRainbowLottie(sticker(), [], { palette }).lottie as any).layers[0].shapes;
    expect(body.c.a).toBe(0);
    expect(body.c.k[2]).toBeGreaterThan(body.c.k[0]);
    expect(white.c.k).toEqual([1, 1, 1, 1]);
  });

  it("uses hold keyframes for disco", () => {
    const [body] = (makeRainbowLottie(sticker(), [], { disco: true }).lottie as any).layers[0].shapes;
    expect(body.c.k).toHaveLength(7);
    expect(body.c.k[0].h).toBe(1);
  });

  it("falls back to built-in palettes without any AI key", async () => {
    const found = await askVibePalettes({} as never, "غروب کنار دریا", (async () => new Response("", { status: 500 })) as never);
    expect(found.length).toBeGreaterThan(0);
  });
});

describe("fx presets", () => {
  it("all produce a changed sticker and keep callback ids short", () => {
    const sticker = { ip: 0, op: 180, layers: [{ shapes: [{ ty: "fl", c: { a: 0, k: [1, 0.69, 0.09, 1] } }] }] };
    for (const preset of FX_PRESETS) {
      expect(makeRainbowLottie(sticker, [], preset.style).mutations).toBe(1);
      expect(preset.id.length).toBeLessThan(10);
    }
  });
});
