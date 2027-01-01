import { describe, expect, it } from "vitest";
import { handleChallengeCallback, tickChallenges, updateRounds, type ChallengeContext } from "../src/challenge.js";
import { updateGame } from "../src/game.js";
import { compressLottieToTgs } from "../src/tgs-analyzer.js";

describe("challenge round", () => {
  it("runs from secret entries to reveal, votes and prizes", async () => {
    const tgs = await compressLottieToTgs({ v: "5.5.2", fr: 60, ip: 0, op: 60, w: 512, h: 512, layers: [{ ty: 4, shapes: [{ ty: "fl", c: { a: 0, k: [1, 0.8, 0.1, 1] } }] }] });
    const calls: string[] = [];
    let id = 10;
    const ctx = {
      env: { BOT_TOKEN: "t" },
      fetchImpl: (async (url: string) => {
        if (String(url).includes("/file/")) return new Response(tgs as never);
        const method = String(url).split("/").pop()!;
        calls.push(method);
        return Response.json({ ok: true, result: method === "getFile" ? { file_path: "a.tgs" } : { message_id: ++id } });
      }) as never,
      partsFor: async () => [],
      sourceFor: () => ({ fileId: "f" }),
      isGroupAdmin: async (_c: number, user: number) => user === 1,
      botUsername: async () => "testbot",
    } as unknown as ChallengeContext;
    const tap = (data: string, user: number, chat = { id: -500, type: "supergroup" }) =>
      handleChallengeCallback(ctx, { id: "c", data, from: { id: user, first_name: `u${user}` }, message: { message_id: 1, chat } as never });

    await tap("cgd:10:k", 1);
    for (const user of [2, 3, 4]) await tap("ce:500:sea", user, { id: user, type: "private" });
    expect(await updateRounds(ctx.env, ctx.fetchImpl, (r) => r["-500"].entries.length)).toBe(3);

    const end = await updateRounds(ctx.env, ctx.fetchImpl, (r) => (r["-500"].endsAt = 0));
    expect(end).toBe(0);
    calls.length = 0;
    await tickChallenges(ctx);
    expect(calls.filter((m) => m === "sendSticker")).toHaveLength(3);

    await tap("cv:1", 2);
    await tap("cv:1", 4);
    await tap("cv:1", 3); // own work: ignored
    await tap("cg:end", 1);
    expect(calls.filter((m) => m === "deleteMessage")).toHaveLength(2);
    expect(await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players["3"]?.points, false)).toBe(100);
  });
});
