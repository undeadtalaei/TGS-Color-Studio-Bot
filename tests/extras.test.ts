import { describe, expect, it } from "vitest";
import { ChallengeStore } from "../src/challenge-store.js";
import { buildGridLottie, challengeDay, handleExtrasCallback, handleExtrasMessage, type ExtrasContext } from "../src/extras.js";
import { runPackTick } from "../src/pack-jobs.js";
import { compressLottieToTgs } from "../src/tgs-analyzer.js";

const lottie = { v: "5.5.2", fr: 60, ip: 0, op: 60, w: 512, h: 512, assets: [{ id: "a", layers: [] }], layers: [{ ty: 0, refId: "a", ind: 1 }] };

function setup(stickers = 3) {
  const calls: Array<{ method: string; body: any }> = [];
  let tgs: Uint8Array;
  const fetchImpl = (async (url: string, init?: any) => {
    const method = String(url).split("/").pop()!.split("?")[0];
    if (String(url).includes("/file/")) return new Response(tgs as never);
    calls.push({ method, body: init?.body });
    const result =
      method === "getFile" ? { file_path: "f.tgs" }
      : method === "getStickerSet" ? { name: "src", title: "Src", stickers: Array.from({ length: stickers }, (_, i) => ({ file_id: `f${i}`, is_animated: true, emoji: "🔥" })) }
      : { message_id: 50 };
    return Response.json({ ok: true, result });
  }) as unknown as typeof fetch;
  const ctx: ExtrasContext = {
    env: { BOT_TOKEN: "t" } as never,
    fetchImpl,
    partsFor: async () => [],
    sourceFor: () => ({ fileId: "f0", setName: "src" }),
    keyFor: () => "k1",
    groupEnabled: async () => true,
    mayUseAi: async () => false,
    botUsername: async () => "testbot",
    kick: async () => undefined,
  };
  const ready = compressLottieToTgs({ ...lottie, assets: [], layers: [{ ty: 4, shapes: [{ ty: "fl", c: { a: 0, k: [1, 0.6, 0, 1] } }] }] }).then((b) => (tgs = b));
  return { ctx, calls, ready };
}

describe("extras", () => {
  it("builds a 2x2 grid with unique precomposition ids", () => {
    const grid = buildGridLottie([lottie, lottie, lottie, lottie]) as any;
    expect(grid.layers).toHaveLength(4);
    expect(new Set(grid.assets.map((a: any) => a.id)).size).toBe(8);
    expect(grid.layers[3].ks.p.k).toEqual([256, 256, 0]);
  });

  it("stays silent for plain photos in groups", async () => {
    const { ctx } = setup();
    const res = await handleExtrasMessage(ctx, {
      message_id: 2, chat: { id: -1, type: "supergroup" }, from: { id: 5 } as never,
      photo: [{ file_id: "p", width: 320, height: 320 }],
      reply_to_message: { message_id: 1, chat: { id: -1, type: "supergroup" }, sticker: { is_animated: true } as never },
    });
    expect(res).toBeNull();
  });

  it("keeps votes per day and chat", async () => {
    const store = new ChallengeStore();
    const env = { BOT_TOKEN: "t" } as never;
    const { day } = challengeDay();
    await store.update(env, day, -1, (b) => void (b["9"] = { userId: 1, name: "a", voters: [2] }), fetch);
    expect(await store.update(env, day, -1, (b) => b["9"].voters.length, fetch)).toBe(1);
    expect(await store.update(env, day, -2, (b) => Object.keys(b).length, fetch)).toBe(0);
  });
});

describe("preview", () => {
  it("sends one grid sticker with apply buttons", async () => {
    const { ctx, calls, ready } = setup();
    await ready;
    const res = await handleExtrasCallback(ctx, { id: "c", data: "pv:k1:0", from: { id: 7 }, message: { message_id: 3, chat: { id: 7, type: "private" } } });
    expect(res?.handled).toBe("preview");
    expect(calls.filter((c) => c.method === "sendSticker")).toHaveLength(1);
    expect(String(calls.find((c) => c.method === "sendMessage")?.body)).toContain("fxr:k1:");
  });
});


describe("whole pack job", () => {
  it("waits out a flood limit and finishes by itself", async () => {
    const { ctx, calls, ready } = setup(12);
    await ready;
    const normal = ctx.fetchImpl;
    let made = 0;
    let flooded = false;
    ctx.fetchImpl = (async (url: string, init?: any) => {
      const method = String(url).split("/").pop()!.split("?")[0];
      if (method === "createNewStickerSet") made = 10;
      if (method === "addStickerToSet") {
        if (!flooded) {
          flooded = true;
          return Response.json({ ok: false, error_code: 429, description: "Too Many Requests: retry after 30" }, { status: 429 });
        }
        made++;
      }
      if (method === "getStickerSet" && String(init?.body).includes("_by_testbot")) {
        return Response.json({ ok: true, result: { name: "n", title: "n", stickers: Array(made).fill({}) } });
      }
      return normal(url, init);
    }) as unknown as typeof fetch;
    await handleExtrasCallback(ctx, { id: "c", data: "pk:k1:sea", from: { id: 5 }, message: { message_id: 1, chat: { id: 5, type: "private" } } });
    let clock = Date.now();
    const realNow = Date.now;
    Date.now = () => clock;
    try {
      const deps = { env: ctx.env, fetchImpl: ctx.fetchImpl, partsFor: ctx.partsFor, sleep: async (ms: number) => void (clock += ms) };
      let pending = true;
      for (let i = 0; i < 5 && pending; i++) pending = (await runPackTick(deps)).pending;
      expect(pending).toBe(false);
    } finally {
      Date.now = realNow;
    }
    expect(made).toBe(12);
    expect(String(calls.filter((c) => c.method === "sendMessage").pop()?.body)).toContain("t.me/addstickers/");
  });
});
