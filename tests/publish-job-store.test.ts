import { describe, expect, it } from "vitest";
import { PublishJobManager, type PublishJob } from "../src/publish-job-store.js";
import { openJson, sealJson } from "../src/private-store.js";
import { fromBase64Utf8, toBase64Utf8 } from "../src/store-utils.js";
import type { AppEnv } from "../src/types.js";
import type { FetchLike } from "../src/telegram-api.js";

type Store = { version: 1; updatedAt: number; jobs: Record<string, PublishJob> };

function makeJob(id: string, userId: number, idempotencyKey?: string): PublishJob {
  const now = Date.now();
  return {
    id,
    userId,
    chatId: userId,
    idempotencyKey,
    title: id,
    stickerType: "regular",
    setName: `${id}_by_testbot`,
    createdOnTelegram: false,
    status: "queued",
    cursor: 0,
    total: 1,
    items: [{
      index: 0,
      sourceFileId: "Abcdefghijklmnop",
      emoji: "✨",
      recolor: { mode: "random" },
      status: "pending",
      attempts: 0,
    }],
    nextRunAt: now,
    floodCount: 0,
    attemptCount: 0,
    maxAttempts: 5,
    createdAt: now,
    updatedAt: now,
  };
}

function createRemoteStore() {
  const env = {
    BOT_TOKEN: "123:token",
    GITHUB_TOKEN: "github-token",
    GITHUB_REPO: "owner/repo",
    GITHUB_BRANCH: "main",
  } as unknown as AppEnv;
  let sha = "sha-1";
  let revision = 1;
  let store: Store = { version: 1, updatedAt: Date.now(), jobs: {} };
  let writeQueue: Promise<unknown> = Promise.resolve();

  const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as { sha?: string; content: string };
      const operation = writeQueue.then(async () => {
        if (body.sha !== sha) return new Response("sha conflict", { status: 409 });
        const sealed = JSON.parse(fromBase64Utf8(body.content));
        store = await openJson(sealed, env.BOT_TOKEN) as Store;
        sha = `sha-${++revision}`;
        return Response.json({ content: { sha } });
      });
      writeQueue = operation.then(() => undefined, () => undefined);
      return operation;
    }
    return Response.json({
      sha,
      content: toBase64Utf8(await sealJson(store, env.BOT_TOKEN)),
    });
  }) as FetchLike;

  return { env, fetchImpl, read: () => store };
}

describe("publish job persistence", () => {
  it("deduplicates concurrent enqueues with the same idempotency key", async () => {
    const remote = createRemoteStore();
    const manager = new PublishJobManager();
    const first = makeJob("job_one", 1001, "same-request");
    const second = makeJob("job_two", 1001, "same-request");

    const results = await Promise.all([
      manager.enqueueJob(remote.env, first, remote.fetchImpl),
      manager.enqueueJob(remote.env, second, remote.fetchImpl),
    ]);

    expect(Object.keys(remote.read().jobs)).toHaveLength(1);
    expect(["job_one", "job_two"]).toContain(Object.keys(remote.read().jobs)[0]);
    expect(results.filter((result) => result.deduplicated)).toHaveLength(1);
    expect(results.every((result) => result.persisted)).toBe(true);
  });

  it("does not claim another queued job while the same user already has an active lease", async () => {
    const remote = createRemoteStore();
    const manager = new PublishJobManager();
    const running = makeJob("job_running", 1001);
    const queuedSameUser = makeJob("job_same_user", 1001);
    const queuedOtherUser = makeJob("job_other_user", 2002);

    await manager.enqueueJob(remote.env, running, remote.fetchImpl);
    await manager.enqueueJob(remote.env, queuedSameUser, remote.fetchImpl);
    await manager.enqueueJob(remote.env, queuedOtherUser, remote.fetchImpl);
    await manager.mutateJob(remote.env, running.id, (current) => ({
      ...current!,
      status: "running",
      leaseOwner: "other-worker",
      leaseUntil: Date.now() + 60_000,
    }), "test: hold active lease", remote.fetchImpl);

    const claimed = await manager.claimNextRunnableJobs(remote.env, "worker", 3, 90_000, remote.fetchImpl);

    expect(claimed.map((job) => job.id)).toEqual(["job_other_user"]);
  });
});
