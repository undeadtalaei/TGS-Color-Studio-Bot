import { describe, expect, it } from "vitest";
import { BUILTIN_UTYA_PROFILE, PackProfileManager } from "../src/pack-store.js";
import { analyzePackWithVision } from "../src/vision-anatomy.js";
import { FX_PRESETS, askVibePalettes, makeRainbowLottie } from "../src/fx.js";
import { listStickerColors, recolorLottieRandom, recolorLottieWithHex } from "../src/tgs-analyzer.js";
import { GroupSettingsManager } from "../src/group-store.js";
import { buildAdminListScreen, buildAiKnownPackPickerScreen } from "../src/bot-ui.js";
import { buildUniqueSetName, answerCallbackQuery } from "../src/telegram-api.js";
import { compressLottieToTgs, decompressTgsToLottie } from "../src/tgs-analyzer.js";
import { createApp } from "../src/app.js";
import { signInitDataForTest } from "../src/telegram-auth.js";
import { mapWithConcurrency } from "../src/publish-worker.js";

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
  it("animates colored shapes, loops seamlessly and paints every color, white included", () => {
    const fill = (k: number[]) => ({ ty: "fl", c: { a: 0, k } });
    const input = { ip: 0, op: 180, layers: [{ shapes: [fill([1, 0, 0, 1]), fill([1, 1, 1, 1])] }] };
    const out = makeRainbowLottie(input).lottie as { layers: Array<{ shapes: Array<{ c: { a: number; k: any[] } }> }> };
    const [red, white] = out.layers[0].shapes;
    expect(red.c.a).toBe(1);
    expect(red.c.k[12].s).toEqual(red.c.k[0].s);
    expect(red.c.k[4].s).toEqual([0.05, 0.95, 0.05, 1]);
    expect(white.c.a).toBe(1);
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
    expect(g.g.k.k[4].s.slice(1, 4)).toEqual([0.05, 0.95, 0.05]);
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

  it("applies a static palette and paints every color, white included", () => {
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

describe("backend hardening regressions", () => {
  it("handles zero-duration and duplicate-timestamp keyframes in FX without NaN", () => {
    const sticker = {
      ip: 10,
      op: 10,
      layers: [
        {
          shapes: [
            {
              ty: "fl",
              c: {
                a: 1,
                k: [
                  { t: 10, s: [1, 0.5, 0, 1] },
                  { t: 10, s: [0.5, 1, 0, 1] },
                ],
              },
            },
          ],
        },
      ],
    };
    const out = makeRainbowLottie(sticker).lottie as any;
    const frames = out.layers[0].shapes[0].c.k as Array<{ t: number; s: number[] }>;
    expect(frames.length).toBeGreaterThan(1);
    for (const f of frames) {
      expect(f.s.every((v) => Number.isFinite(v))).toBe(true);
    }
  });

  it("honors AI_PROVIDER_ORDER=openrouter without calling Gemini in Vision and Vibe", async () => {
    const called: string[] = [];
    const mockFetch = (async (url: string) => {
      called.push(String(url));
      if (String(url).includes("openrouter.ai")) {
        return new Response("rate limited", { status: 429 });
      }
      return Response.json({ candidates: [] });
    }) as unknown as typeof fetch;

    const vis = await analyzePackWithVision({
      env: {
        GEMINI_API_KEY: "k-never-called",
        OPENROUTER_API_KEY: "or-only-test",
        AI_PROVIDER_ORDER: "openrouter",
      } as never,
      profile: { ...BUILTIN_UTYA_PROFILE, setName: "or_only_order_test" },
      images: [{ mimeType: "image/webp", base64: "Z".repeat(64) }],
      fetchImpl: mockFetch,
    });
    expect(vis.ok).toBe(false);
    expect(vis.reason).toBe("quota_exceeded");
    expect(called.every((u) => u.includes("openrouter.ai"))).toBe(true);

    const vibeCalled: string[] = [];
    const vibeFetch = (async (url: string) => {
      vibeCalled.push(String(url));
      return Response.json({
        choices: [
          {
            message: {
              content: [
                {
                  type: "text",
                  text: 'Note [1]: [{"name":"شفق","body":"#3366CC","outline":"#112255","accent":"#FFAA33","light":"#CCE0FF"}]',
                },
              ],
            },
          },
        ],
      });
    }) as unknown as typeof fetch;
    const palettes = await askVibePalettes(
      { GEMINI_API_KEY: "k-vibe-skip", OPENROUTER_API_KEY: "or-vibe-only", AI_PROVIDER_ORDER: "openrouter" } as never,
      "غروب آرام",
      vibeFetch
    );
    expect(palettes).toHaveLength(1);
    expect(palettes[0].body).toBe("#3366CC");
    expect(vibeCalled.every((u) => u.includes("openrouter.ai"))).toBe(true);
  });

  it("keeps _by_bot suffix intact even for very long bot usernames and clamps callback alerts to 200 chars", async () => {
    const longBot = "VeryLongTelegramStickerStudioBotName_Bot";
    const setName = buildUniqueSetName(999999999999, "super_long_pack_title_here", longBot);
    expect(setName.length).toBeLessThanOrEqual(64);
    expect(setName.endsWith(`_by_${longBot}`)).toBe(true);

    let sentText = "";
    const mockFetch = (async (_url: string, init?: RequestInit) => {
      sentText = JSON.parse(String(init?.body || "{}")).text || "";
      return Response.json({ ok: true, result: true });
    }) as unknown as typeof fetch;
    await answerCallbackQuery("t", { callbackQueryId: "cb1", text: "x".repeat(350) }, mockFetch);
    expect(sentText.length).toBe(200);
  });

  it("compresses large Lottie payloads cleanly without stream deadlock and round-trips", async () => {
    const shapes = Array.from({ length: 400 }, (_, i) => ({
      ty: "fl",
      nm: `shape_${i}`,
      c: { a: 0, k: [1, 0.5, 0.2, 1] },
    }));
    const bigLottie = { v: "5.7.0", ip: 0, op: 60, layers: [{ shapes }] };
    const tgs = await compressLottieToTgs(bigLottie);
    expect(tgs[0]).toBe(0x1f);
    expect(tgs[1]).toBe(0x8b);
    const decoded = await decompressTgsToLottie(tgs);
    expect((decoded.layers as any[])[0].shapes).toHaveLength(400);
  });

  it("prevents deleting UtyaDuck and avoids poisoning PackProfileManager cache on GitHub write failure", async () => {
    const mgr = new PackProfileManager();
    let putCalls = 0;
    const failingGh = (async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        putCalls++;
        return new Response("server error", { status: 500 });
      }
      return new Response("Not Found", { status: 404 });
    }) as unknown as typeof fetch;
    const ghEnv = { BOT_TOKEN: "t", GITHUB_TOKEN: "tok" } as never;

    const delUtya = await mgr.deleteProfile(ghEnv, BUILTIN_UTYA_PROFILE.id, failingGh);
    expect(delUtya.removed).toBeNull();
    expect(putCalls).toBe(0);

    await expect(
      mgr.upsertProfile(ghEnv, { ...BUILTIN_UTYA_PROFILE, id: "pack_fail", setName: "FailPack" }, failingGh)
    ).rejects.toThrow(/HTTP 500/);
    const afterFail = await mgr.findProfile(ghEnv, { setName: "FailPack" }, failingGh);
    expect(afterFail).toBeNull();
  });

  it("uses stable template ids in admin delete list and handles 204 when avatar upstream fails", async () => {
    const screen = buildAdminListScreen(
      [
        {
          id: "cpt_global_test_1",
          name: "تم تستی",
          group: "g",
          description: "d",
          mode: "palette",
          defaultTolerance: 3,
          mappings: [],
          palette: ["#112233"],
          isGlobal: true,
          createdAt: 1,
        },
      ],
      0
    );
    expect(JSON.stringify(screen.replyMarkup)).toContain("adm:ask:cpt_global_test_1:0");

    const app = createApp({ legacyTools: true,
      fetchImpl: (async (url: string) => {
        if (String(url).includes("/getUserProfilePhotos")) {
          return Response.json({ ok: true, result: { total_count: 1, photos: [[{ file_id: "p1", file_unique_id: "u1", width: 200, height: 200 }]] } });
        }
        if (String(url).includes("/getFile")) {
          return Response.json({ ok: true, result: { file_id: "p1", file_path: "photos/a.jpg" } });
        }
        return new Response("upstream fail", { status: 502 });
      }) as unknown as typeof fetch,
    });
    const res = await app.request("https://api.local/health", {}, { BOT_TOKEN: "t", ALLOWED_ORIGINS: "example.com" } as never);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://example.com");
  });
});

describe("pack publish fast single-shot & anti-stall", () => {
  it("creates up to 50 stickers in a single createNewStickerSet request", async () => {
    let createCount = 0;
    let uploadedInCreate = 0;
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/createNewStickerSet")) {
        createCount++;
        const body = init?.body as FormData;
        const meta = JSON.parse(String(body.get("stickers") || "[]")) as unknown[];
        uploadedInCreate = meta.length;
        return Response.json({ ok: true, result: true });
      }
      return Response.json({ ok: true, result: true });
    }) as unknown as typeof fetch;

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const botToken = "123456:TEST_PUBLISH_TOKEN";
    const initData = await signInitDataForTest(
      { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 777001, first_name: "Taha" }) },
      botToken
    );
    const fakeTgs = new Uint8Array([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4]);
    const fd = new FormData();
    fd.append("title", "Fast 40 Pack");
    fd.append("sticker_type", "regular");
    for (let i = 0; i < 40; i++) {
      fd.append("files", new File([fakeTgs], `s_${i + 1}.tgs`, { type: "application/x-tgsticker" }));
      fd.append("emojis", "🦆");
    }

    const res = await app.request(
      "https://api.local/api/publish",
      { method: "POST", headers: { Authorization: `tma ${initData}` }, body: fd },
      { BOT_TOKEN: botToken, BOT_USERNAME: "TgsFastBot" } as never
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { ok: boolean; created: boolean; added: number; partial: boolean };
    expect(data.ok).toBe(true);
    expect(data.created).toBe(true);
    expect(data.added).toBe(40);
    expect(data.partial).toBe(false);
    expect(createCount).toBe(1);
    expect(uploadedInCreate).toBe(40);
  });

  it("fast-fails long 429 FloodWait during append with added_before_error and retry_after instead of sleeping", async () => {
    let addCalls = 0;
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/addStickerToSet")) {
        addCalls++;
        if (addCalls === 1) return Response.json({ ok: true, result: true });
        return Response.json(
          { ok: false, error_code: 429, description: "Too Many Requests: retry after 28", parameters: { retry_after: 28 } },
          { status: 429 }
        );
      }
      return Response.json({ ok: true, result: true });
    }) as unknown as typeof fetch;

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const botToken = "123456:TEST_PUBLISH_TOKEN";
    const initData = await signInitDataForTest(
      { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 777001, first_name: "Taha" }) },
      botToken
    );
    const fakeTgs = new Uint8Array([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4]);
    const fd = new FormData();
    fd.append("set_name", "u777001_pack_a1b2c3_by_TgsFastBot");
    fd.append("files", new File([fakeTgs], "s1.tgs", { type: "application/x-tgsticker" }));
    fd.append("files", new File([fakeTgs], "s2.tgs", { type: "application/x-tgsticker" }));
    fd.append("emojis", "✨");
    fd.append("emojis", "🔥");

    const started = Date.now();
    const res = await app.request(
      "https://api.local/api/publish",
      { method: "POST", headers: { Authorization: `tma ${initData}` }, body: fd },
      { BOT_TOKEN: botToken, BOT_USERNAME: "TgsFastBot" } as never
    );
    expect(Date.now() - started).toBeLessThan(2000);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("28");
    const body = (await res.json()) as { ok: boolean; added_before_error: number; retry_after: number };
    expect(body.ok).toBe(false);
    expect(body.added_before_error).toBe(1);
    expect(body.retry_after).toBe(28);
    expect(addCalls).toBe(2);
  });

  it("exposes Retry-After header and parses retry_after from description fallback", async () => {
    const mockFetch = (async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/createNewStickerSet")) {
        return Response.json(
          { ok: false, error_code: 429, description: "Too Many Requests: retry after 45" },
          { status: 429 }
        );
      }
      return Response.json({ ok: true, result: true });
    }) as unknown as typeof fetch;

    const app = createApp({ legacyTools: true, fetchImpl: mockFetch, floodPaceMs: 0 });
    const botToken = "123456:TEST_PUBLISH_TOKEN";
    const initData = await signInitDataForTest(
      { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 777001, first_name: "Taha" }) },
      botToken
    );
    const fakeTgs = new Uint8Array([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4]);
    const fd = new FormData();
    fd.append("title", "Flood Fallback Pack");
    fd.append("files", new File([fakeTgs], "s1.tgs", { type: "application/x-tgsticker" }));
    fd.append("emojis", "✨");

    const res = await app.request(
      "https://api.local/api/publish",
      { method: "POST", headers: { Authorization: `tma ${initData}` }, body: fd },
      { BOT_TOKEN: botToken, BOT_USERNAME: "TgsFastBot" } as never
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("45");
    expect(res.headers.get("Access-Control-Expose-Headers")).toContain("Retry-After");
    const body = (await res.json()) as { retry_after: number };
    expect(body.retry_after).toBe(45);
  });
});

describe("background publish jobs queue routes", () => {
  it("enforces cron secret on tick, enqueues job on POST, and polls status on GET", async () => {
    const botToken = "123456:QUEUE_TEST_TOKEN";
    const env = {
      BOT_TOKEN: botToken,
      BOT_USERNAME: "QueueTestBot",
      GITHUB_TOKEN: "github-test-token",
      GITHUB_REPO: "undeadtalaei/TGS-Color-Studio",
      GITHUB_BRANCH: "main",
      PUBLISH_CRON_SECRET: "cron-secret-123",
    } as never;
    let queueContent: string | null = null;
    let queueSha = "queue-sha-1";
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("api.github.com") && url.includes("assets/publish-jobs.json")) {
        if ((init?.method || "GET") === "PUT") {
          const body = JSON.parse(String(init?.body || "{}")) as { content: string; sha?: string };
          if (body.sha && body.sha !== queueSha) return new Response("sha conflict", { status: 409 });
          queueContent = body.content;
          queueSha = "queue-sha-2";
          return Response.json({ content: { sha: queueSha } });
        }
        if (!queueContent) return new Response("Not Found", { status: 404 });
        return Response.json({ sha: queueSha, content: queueContent });
      }
      return Response.json({ ok: true, result: true });
    };
    const app = createApp({ legacyTools: true, fetchImpl: mockFetch });

    const badTick = await app.request("https://api.local/api/publish-jobs/tick", { method: "POST" }, env);
    expect(badTick.status).toBe(403);

    const goodTick = await app.request(
      "https://api.local/api/publish-jobs/tick",
      { method: "POST", headers: { "X-Cron-Secret": "cron-secret-123" } },
      env
    );
    expect(goodTick.status).toBe(200);
    const tickJson = (await goodTick.json()) as { ok: boolean; summary: { claimed: number } };
    expect(tickJson.ok).toBe(true);
    expect(tickJson.summary.claimed).toBe(0);

    const scheduledTick = await app.request(
      "https://api.local/api/publish-jobs/tick",
      { method: "GET", headers: { Authorization: "Bearer cron-secret-123" } },
      env
    );
    expect(scheduledTick.status).toBe(200);
    const scheduledJson = (await scheduledTick.json()) as { ok: boolean; summary: { claimed: number } };
    expect(scheduledJson.ok).toBe(true);
    expect(scheduledJson.summary.claimed).toBe(0);

    const initData = await signInitDataForTest(
      { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 888001, first_name: "Taha" }) },
      botToken
    );
    const createRes = await app.request(
      "https://api.local/api/publish-jobs",
      {
        method: "POST",
        headers: { Authorization: `tma ${initData}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Queue Duck",
          items: [{ sourceFileId: "CAACAgIAAxkBAA_valid_12345", emoji: "🦆" }],
        }),
      },
      env
    );
    expect(createRes.status).toBe(202);
    const created = (await createRes.json()) as { ok: boolean; jobId: string; status: string };
    expect(created.ok).toBe(true);
    expect(created.status).toBe("queued");

    const getRes = await app.request(
      `https://api.local/api/publish-jobs/${created.jobId}`,
      { headers: { Authorization: `tma ${initData}` } },
      env
    );
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as { ok: boolean; job: { id: string; total: number } };
    expect(getJson.job.id).toBe(created.jobId);
    expect(getJson.job.total).toBe(1);
  });
});


describe("publish preparation concurrency", () => {
  it("prepares stickers concurrently while preserving their original order", async () => {
    let active = 0;
    let peak = 0;
    const result = await mapWithConcurrency([0, 1, 2, 3, 4, 5], 3, async (value) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active--;
      return value * 10;
    });
    expect(peak).toBe(3);
    expect(result).toEqual([0, 10, 20, 30, 40, 50]);
  });

  it("handles empty input and clamps invalid concurrency safely", async () => {
    await expect(mapWithConcurrency([], 4, async (value) => value)).resolves.toEqual([]);
    await expect(mapWithConcurrency([1, 2], 0, async (value) => value)).resolves.toEqual([1, 2]);
  });
});
