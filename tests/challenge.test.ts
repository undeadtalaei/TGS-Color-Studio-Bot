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
    const tap = (data: string, user: number, chat = { id: -500, type: "supergroup" }, messageId = 1) =>
      handleChallengeCallback(ctx, { id: "c", data, from: { id: user, first_name: `u${user}` }, message: { message_id: messageId, chat } as never });

    await updateRounds(ctx.env, ctx.fetchImpl, (r) => { delete r["-500"]; });
    await tap("cgd:10:k", 1);
    const roundId = await updateRounds(ctx.env, ctx.fetchImpl, (r) => r["-500"].id);
    for (const user of [2, 3, 4]) await tap(`ce:500:${roundId}:sea`, user, { id: user, type: "private" });
    expect(await updateRounds(ctx.env, ctx.fetchImpl, (r) => r["-500"].entries.length)).toBe(3);

    const end = await updateRounds(ctx.env, ctx.fetchImpl, (r) => (r["-500"].endsAt = 0));
    expect(end).toBe(0);
    calls.length = 0;
    await tickChallenges(ctx);
    expect(calls.filter((m) => m === "sendSticker")).toHaveLength(3);

    const voteMessageId = await updateRounds(ctx.env, ctx.fetchImpl, (r) => r["-500"].voteMessageId!);
    const cardId = await updateRounds(ctx.env, ctx.fetchImpl, (r) => r["-500"].cardId!);
    await tap(`cv:${roundId}:1`, 2, { id: -500, type: "supergroup" }, voteMessageId);
    await tap(`cv:${roundId}:0`, 2, { id: -500, type: "supergroup" }, voteMessageId); // a second vote is rejected
    await tap(`cv:${roundId}:1`, 4, { id: -500, type: "supergroup" }, voteMessageId);
    await tap(`cv:${roundId}:1`, 3, { id: -500, type: "supergroup" }, voteMessageId); // own work: ignored
    expect(await updateRounds(ctx.env, ctx.fetchImpl, (r) => r["-500"].votes["2"])).toBe(1);
    await tap(`cg:${roundId}:end`, 1, { id: -500, type: "supergroup" }, cardId);
    expect(calls.filter((m) => m === "deleteMessage")).toHaveLength(2);
    expect(await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players["3"]?.points, false)).toBe(100);

    // Old vote controls must not affect a later round in the same group.
    await tap("cgd:10:k", 1);
    const nextRoundId = await updateRounds(ctx.env, ctx.fetchImpl, (r) => {
      const next = r["-500"];
      next.phase = "voting";
      next.voteMessageId = 777;
      next.entries = [
        { userId: 2, name: "u2", themeId: "sea" },
        { userId: 4, name: "u4", themeId: "sea" },
      ];
      return next.id;
    });
    expect(nextRoundId).not.toBe(roundId);
    await tap(`cv:${roundId}:0`, 3, { id: -500, type: "supergroup" }, 777);
    expect(await updateRounds(ctx.env, ctx.fetchImpl, (r) => Object.keys(r["-500"].votes).length)).toBe(0);
  });
});
