import { describe, expect, it } from "vitest";
import { mapWithConcurrency, runPublishQueueWorker } from "../src/publish-worker.js";
import type { PublishJob, PublishJobManager } from "../src/publish-job-store.js";
import { createApp } from "../src/app.js";
import * as vercelEntry from "../api/index.js";
import { handleChallengeCallback, tickChallenges, updateRounds, type ChallengeContext } from "../src/challenge.js";
import { updateGame } from "../src/game.js";
import { signInitDataForTest } from "../src/telegram-auth.js";
import { compressLottieToTgs } from "../src/tgs-analyzer.js";
import type { AppEnv } from "../src/types.js";
import type { FetchLike } from "../src/telegram-api.js";

function makeJob(overrides: Partial<PublishJob> = {}): PublishJob {
  const now = Date.now();
  return {
    id: "job_fence_1",
    userId: 5001,
    chatId: 5001,
    title: "Fence Pack",
    stickerType: "regular",
    setName: "fence_pack_by_bot",
    createdOnTelegram: true,
    status: "running",
    cursor: 1,
    total: 1,
    items: [
      {
        index: 0,
        sourceFileId: "Abcdefghijklmnop",
        emoji: "✨",
        recolor: { mode: "random" },
        status: "done",
        attempts: 1,
      },
    ],
    leaseOwner: "worker_a",
    leaseUntil: now + 60_000,
    nextRunAt: now,
    floodCount: 0,
    attemptCount: 0,
    maxAttempts: 3,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("publish-worker lease fencing and persistence", () => {
  it("preserves order when mapping items concurrently", async () => {
    const out = await mapWithConcurrency([10, 20, 30], 2, async (v) => v * 2);
    expect(out).toEqual([20, 40, 60]);
  });

  it("does not mark job completed or notify DM when mutateJob returns persisted: false", async () => {
    let current: PublishJob | null = makeJob();
    const sentMethods: string[] = [];
    const fakeStore = {
      claimNextRunnableJobs: async () => [current!],
      mutateJob: async (_env: AppEnv, _id: string, updater: (cur: PublishJob | null) => PublishJob | null) => {
        current = updater(current);
        return { job: current, persisted: false };
      },
    } as unknown as PublishJobManager;

    const summary = await runPublishQueueWorker(
      { BOT_TOKEN: "123:tok" } as unknown as AppEnv,
      fakeStore,
      async (lottie) => lottie,
      {
        workerId: "worker_a",
        fetchImpl: (async (url: RequestInfo | URL) => {
          sentMethods.push(String(url));
          return Response.json({ ok: true, result: { message_id: 1 } });
        }) as FetchLike,
      }
    );

    expect(summary.completed).toBe(0);
    expect(sentMethods).toHaveLength(0);
  });

  it("refuses to overwrite job when lease was taken over by another worker", async () => {
    const claimedByA = makeJob({ leaseOwner: "worker_a", leaseUntil: Date.now() + 60_000 });
    let stored: PublishJob | null = makeJob({ leaseOwner: "worker_b", leaseUntil: Date.now() + 60_000 });
    const fakeStore = {
      claimNextRunnableJobs: async () => [claimedByA],
      mutateJob: async (_env: AppEnv, _id: string, updater: (cur: PublishJob | null) => PublishJob | null) => {
        const next = updater(stored);
        if (next === stored) return { job: stored, persisted: false };
        stored = next;
        return { job: stored, persisted: true };
      },
    } as unknown as PublishJobManager;

    const summary = await runPublishQueueWorker(
      { BOT_TOKEN: "123:tok" } as unknown as AppEnv,
      fakeStore,
      async (lottie) => lottie,
      {
        workerId: "worker_a",
        fetchImpl: (async () => Response.json({ ok: true, result: {} })) as FetchLike,
      }
    );

    expect(summary.completed).toBe(0);
    expect(stored?.status).toBe("running");
    expect(stored?.leaseOwner).toBe("worker_b");
  });

  it("skips Telegram mutations when local lease is already expired", async () => {
    const expired = makeJob({
      createdOnTelegram: false,
      cursor: 0,
      leaseOwner: "worker_a",
      leaseUntil: Date.now() - 1000,
    });
    let tgCalls = 0;
    const fakeStore = {
      claimNextRunnableJobs: async () => [expired],
      mutateJob: async () => ({ job: expired, persisted: false }),
    } as unknown as PublishJobManager;

    const summary = await runPublishQueueWorker(
      { BOT_TOKEN: "123:tok" } as unknown as AppEnv,
      fakeStore,
      async (lottie) => lottie,
      {
        workerId: "worker_a",
        fetchImpl: (async () => {
          tgCalls++;
          return Response.json({ ok: true, result: {} });
        }) as FetchLike,
      }
    );

    expect(summary.completed).toBe(0);
    expect(tgCalls).toBe(0);
  });

  it("clears dmNotifiedAt when completion Telegram DM fails", async () => {
    let stored: PublishJob | null = makeJob({ dmNotifiedAt: undefined });
    const fakeStore = {
      claimNextRunnableJobs: async () => [stored!],
      mutateJob: async (_env: AppEnv, _id: string, updater: (cur: PublishJob | null) => PublishJob | null) => {
        const next = updater(stored);
        if (next === stored) return { job: stored, persisted: false };
        stored = next;
        return { job: stored, persisted: true };
      },
    } as unknown as PublishJobManager;

    const summary = await runPublishQueueWorker(
      { BOT_TOKEN: "123:tok" } as unknown as AppEnv,
      fakeStore,
      async (lottie) => lottie,
      {
        workerId: "worker_a",
        fetchImpl: (async () =>
          Response.json({ ok: false, error_code: 500, description: "Internal error" }, { status: 500 })) as FetchLike,
      }
    );

    expect(summary.completed).toBe(1);
    expect(stored?.status).toBe("done");
    expect(stored?.dmNotifiedAt).toBeUndefined();
  });
});

describe("challenge rollback and payout idempotency", () => {
  it("rolls phase back to open if reveal fails before vote panel is posted", async () => {
    const tgs = await compressLottieToTgs({
      v: "5.5.2",
      fr: 60,
      ip: 0,
      op: 60,
      w: 512,
      h: 512,
      layers: [{ ty: 4, shapes: [{ ty: "fl", c: { a: 0, k: [1, 0.8, 0.1, 1] } }] }],
    });
    const chatId = -77123;
    const ctx = {
      env: { BOT_TOKEN: "t" },
      fetchImpl: (async (url: string) => {
        if (String(url).includes("/file/")) return new Response(tgs as never);
        const method = String(url).split("/").pop()!;
        if (method === "sendSticker") {
          return Response.json({ ok: false, error_code: 500, description: "tg boom" }, { status: 500 });
        }
        return Response.json({ ok: true, result: method === "getFile" ? { file_path: "a.tgs" } : { message_id: 55 } });
      }) as never,
      partsFor: async () => [],
      sourceFor: () => ({ fileId: "f" }),
      isGroupAdmin: async () => true,
      botUsername: async () => "testbot",
    } as unknown as ChallengeContext;

    await updateRounds(ctx.env, ctx.fetchImpl, (r) => {
      r[String(chatId)] = {
        id: "r_rollback_1",
        chatId,
        title: "Grp",
        topic: "شب",
        source: { fileId: "f" },
        starter: 1,
        phase: "open",
        endsAt: 0,
        entries: [{ userId: 2, name: "u2", themeId: "sea" }],
        messages: [],
        votes: {},
      };
    });

    await expect(tickChallenges(ctx)).rejects.toThrow();
    const after = await updateRounds(ctx.env, ctx.fetchImpl, (r) => r[String(chatId)]);
    expect(after?.phase).toBe("open");
    await updateRounds(ctx.env, ctx.fetchImpl, (r) => {
      delete r[String(chatId)];
    });
  });

  it("does not pay duplicate prizes when finish is triggered twice for the same round", async () => {
    const chatId = -77124;
    const ctx = {
      env: { BOT_TOKEN: "t" },
      fetchImpl: (async () => Response.json({ ok: true, result: { message_id: 99 } })) as never,
      partsFor: async () => [],
      sourceFor: () => ({ fileId: "f" }),
      isGroupAdmin: async () => true,
      botUsername: async () => "testbot",
    } as unknown as ChallengeContext;

    const seedRound = () =>
      updateRounds(ctx.env, ctx.fetchImpl, (r) => {
        r[String(chatId)] = {
          id: "r_idem_1",
          chatId,
          title: "Grp",
          topic: "آبی",
          source: { fileId: "f" },
          starter: 1,
          phase: "voting",
          endsAt: 0,
          cardId: 10,
          voteMessageId: 11,
          entries: [
            { userId: 901, name: "a", themeId: "sea" },
            { userId: 902, name: "b", themeId: "sea" },
            { userId: 903, name: "c", themeId: "sea" },
          ],
          messages: [21, 22, 23],
          votes: { "902": 0, "903": 0 },
        };
      });

    const beforePts = await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players["901"]?.points || 0, false);
    await seedRound();
    await handleChallengeCallback(ctx, {
      id: "cb1",
      data: "cg:r_idem_1:end",
      from: { id: 1, first_name: "adm" },
      message: { message_id: 10, chat: { id: chatId, type: "supergroup" } } as never,
    });
    const afterFirst = await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players["901"]?.points || 0, false);
    expect(afterFirst).toBe(beforePts + 100);

    // Re-seed same round id to simulate retry after partial failure before round deletion
    await seedRound();
    await handleChallengeCallback(ctx, {
      id: "cb2",
      data: "cg:r_idem_1:end",
      from: { id: 1, first_name: "adm" },
      message: { message_id: 10, chat: { id: chatId, type: "supergroup" } } as never,
    });
    const afterSecond = await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players["901"]?.points || 0, false);
    expect(afterSecond).toBe(afterFirst);
    await updateRounds(ctx.env, ctx.fetchImpl, (r) => {
      delete r[String(chatId)];
    });
  });
});

describe("API hardening, cron auth, rate limiting, and Vercel entry exports", () => {
  it("exports DELETE handler from api/index.ts", () => {
    expect(typeof vercelEntry.DELETE).toBe("function");
  });

  it("requires valid cron secret on POST /api/recolor/tick and does not kick pack tick on unauthorized /api/publish-jobs/tick", async () => {
    const fetchCalls: string[] = [];
    const app = createApp({
      fetchImpl: (async (url: RequestInfo | URL) => {
        fetchCalls.push(String(url));
        return Response.json({ ok: true, result: {} });
      }) as FetchLike,
    });
    const env = {
      BOT_TOKEN: "123:tok",
      PUBLISH_CRON_SECRET: "strong-cron-secret",
    } as unknown as AppEnv;

    const unauthRecolor = await app.request("https://api.local/api/recolor/tick", { method: "POST" }, env);
    expect(unauthRecolor.status).toBe(403);

    const authRecolor = await app.request(
      "https://api.local/api/recolor/tick",
      { method: "POST", headers: { "X-Cron-Secret": "strong-cron-secret" } },
      env
    );
    expect(authRecolor.status).toBe(200);

    fetchCalls.length = 0;
    const unauthPublishTick = await app.request("https://api.local/api/publish-jobs/tick", { method: "POST" }, env);
    expect(unauthPublishTick.status).toBe(403);
    expect(fetchCalls.some((u) => u.includes("/api/recolor/tick"))).toBe(false);
  });

  it("rejects oversized POST /api/admin/templates payloads with 413", async () => {
    const token = "123456:ADMIN_TEST_TOKEN";
    const env = {
      BOT_TOKEN: token,
      ADMIN_IDS: "555001",
    } as unknown as AppEnv;
    const initData = await signInitDataForTest(
      {
        auth_date: String(Math.floor(Date.now() / 1000)),
        user: JSON.stringify({ id: 555001, first_name: "Admin" }),
      },
      token
    );
    const app = createApp({ fetchImpl: (async () => Response.json({ ok: true })) as FetchLike });
    const huge = JSON.stringify({ name: "Big", description: "x".repeat(270 * 1024), palette: ["#ffffff"] });
    const res = await app.request(
      "https://api.local/api/admin/templates",
      {
        method: "POST",
        headers: { Authorization: `tma ${initData}`, "Content-Type": "application/json" },
        body: huge,
      },
      env
    );
    expect(res.status).toBe(413);
  });

  it("enforces /api/* rate limiting with 429 and Retry-After header", async () => {
    const app = createApp({
      apiRateLimitMax: 2,
      apiRateLimitWindowMs: 60_000,
      fetchImpl: (async () => Response.json({ version: 1, updatedAt: 0, templates: [] })) as FetchLike,
    });
    const env = { BOT_TOKEN: "123:tok" } as unknown as AppEnv;
    const r1 = await app.request("https://api.local/api/public/templates", { headers: { "x-forwarded-for": "1.2.3.4" } }, env);
    const r2 = await app.request("https://api.local/api/public/templates", { headers: { "x-forwarded-for": "1.2.3.4" } }, env);
    const r3 = await app.request("https://api.local/api/public/templates", { headers: { "x-forwarded-for": "1.2.3.4" } }, env);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    expect(Number(r3.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
  });
});
