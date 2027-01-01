import { describe, expect, it } from "vitest";
import { handleGameCallback, handleGameMessage, profileText, rankOf, rollRarity, spin, updateGame } from "../src/game.js";
import type { ExtrasContext } from "../src/extras.js";
import { compressLottieToTgs } from "../src/tgs-analyzer.js";

async function setup(broken = false) {
  const sent: string[] = [];
  const tgs = await compressLottieToTgs({ v: "5.5.2", fr: 60, ip: 0, op: 60, w: 512, h: 512, layers: [{ ty: 4, shapes: [{ ty: "fl", c: { a: 0, k: [1, 0.6, 0, 1] } }] }] });
  const fetchImpl = (async (url: string) => {
    if (String(url).includes("/file/")) return broken ? new Response("", { status: 500 }) : new Response(tgs as never);
    const method = String(url).split("/").pop()!;
    sent.push(method);
    return Response.json({ ok: true, result: method === "getFile" ? { file_path: "a.tgs" } : { message_id: 9 } });
  }) as unknown as typeof fetch;
  const ctx = { env: { BOT_TOKEN: "t" }, fetchImpl, partsFor: async () => [], groupEnabled: async () => true } as unknown as ExtrasContext;
  return { ctx, sent };
}
const chat = { id: -5, type: "supergroup" };

describe("color workshop", () => {
  it("rolls rarities by their odds and ranks by points", () => {
    expect([rollRarity(0.01), rollRarity(0.05), rollRarity(0.3), rollRarity(0.9)]).toEqual([3, 2, 1, 0]);
    expect(rankOf(0).title).toContain("تازه‌کار");
    expect(rankOf(1200).bar).toBe("▰".repeat(10));
  });

  it("allows one spin a day and records the score", async () => {
    const { ctx, sent } = await setup();
    const source = { fileId: "f", setName: "s" };
    expect(await spin(ctx, chat, undefined, { id: 11, first_name: "Ali" }, "k", source, () => 0.01)).toBe("spun");
    expect(await spin(ctx, chat, undefined, { id: 11, first_name: "Ali" }, "k", source)).toBe("already");
    expect(sent.filter((m) => m === "sendSticker")).toHaveLength(1);
    expect(await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players["11"], false)).toMatchObject({ points: 150, streak: 1, chats: [-5] });
  });

  it("gives the spin back when the sticker cannot be made", async () => {
    const { ctx } = await setup(true);
    expect(await spin(ctx, chat, undefined, { id: 12 }, "k", { fileId: "f" })).toBe("failed");
    expect(await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players["12"], false)).toMatchObject({ points: 0, last: "" });
  });

  it("ignores other commands", async () => {
    const { ctx } = await setup();
    expect(await handleGameMessage(ctx, { message_id: 1, chat, from: { id: 1 }, text: "/menu" } as never)).toBeNull();
  });
});

describe("theme buttons", () => {
  const tap = (data: string) => ({ id: "c", data, from: { id: 77 }, message: { message_id: 3, chat } as never });

  it("applies free themes, refuses locked ones and opens the list from old effect buttons", async () => {
    const { ctx, sent } = await setup();
    ctx.sourceFor = () => ({ fileId: "f" });
    expect((await handleGameCallback(ctx, tap("tu:k:t50")))?.handled).toBe("theme_locked");
    expect(sent).not.toContain("sendSticker");
    expect((await handleGameCallback(ctx, tap("tu:k:sea")))?.handled).toBe("theme_applied");
    expect(sent).toContain("sendSticker");
    expect((await handleGameCallback(ctx, tap("fxr:k:neon")))?.handled).toBe("themes_list");
    expect((await handleGameCallback(ctx, tap("tu:k:rainbow")))?.handled).toBe("theme_locked");
  });
});

describe("/me profile accuracy and completeness", () => {
  it("shows accurate owned rarity breakdown, streak, ranks, personal pack, and challenge winners without retired /vibe copy", async () => {
    const { ctx } = await setup();
    ctx.personalPackFor = async () => ({ name: "my_pack_by_bot", title: "پک من", count: 7 });

    // Seed a challenge winner who never ran /spin (last === "")
    await updateGame(ctx.env, ctx.fetchImpl, (d) => {
      d.players["501"] = {
        name: "ChallengeWinner",
        points: 100,
        streak: 0,
        last: "",
        counts: [0, 0, 0, 0],
        best: 2,
        bestName: "شفق یاقوتی",
        chats: [-5],
        owned: ["t161", "t1", "t2"], // 1 epic + 2 common + 4 free = 7 owned
        challengeWins: 1,
      };
      d.players["502"] = {
        name: "TopPlayer",
        points: 250,
        streak: 4,
        last: "2020-01-01", // stale streak -> must show 0 active streak
        counts: [2, 1, 0, 0],
        best: 1,
        bestName: "🌈 رنگین‌کمون",
        chats: [-5],
        owned: ["rainbow"],
      };
    });

    const winnerCard = await profileText(ctx, { id: 501, first_name: "Sara" }, chat);
    expect(winnerCard).toContain("Sara");
    expect(winnerCard).not.toContain("هنوز کارتی نداری");
    expect(winnerCard).not.toContain("/vibe");
    expect(winnerCard).toContain("📚 کلکسیون تم‌ها: <b>7</b> از 200");
    expect(winnerCard).toContain("🟣 حماسی: 1 از 28");
    expect(winnerCard).toContain("⚪️ معمولی: 6 از 110");
    expect(winnerCard).toContain("🥇 برد چالش: 1");
    expect(winnerCard).toContain("🏆 رتبه در این گروه:");
    expect(winnerCard).toContain("🌍 رتبه کل:");
    expect(winnerCard).toContain("📦 پک شخصی:");
    expect(winnerCard).toContain("7 استیکر");
    expect(winnerCard).toContain("چرخش امروزت آماده است");

    const staleStreakCard = await profileText(ctx, { id: 502, first_name: "Reza" }, chat);
    expect(staleStreakCard).toContain("🔥 استریک فعال: 0 روز");
    expect(staleStreakCard).toContain("🎰 کل چرخش‌ها: 3");
  });
});
