import assert from "node:assert/strict";
import { runPublishQueueWorker } from "../src/publish-worker.js";
import type { AppEnv } from "../src/types.js";
import type { PublishJob, PublishJobManager } from "../src/publish-job-store.js";

function makeJob(overrides: Partial<PublishJob> = {}): PublishJob {
  const now = Date.now();
  return {
    id: "job_lease_1",
    userId: 500,
    chatId: 500,
    title: "Test Pack",
    stickerType: "regular",
    setName: "test_pack_by_bot",
    createdOnTelegram: true,
    status: "running",
    cursor: 1,
    total: 1,
    items: [
      {
        index: 0,
        sourceFileId: "f1",
        emoji: "✨",
        recolor: { mode: "random" },
        status: "pending",
        attempts: 0,
      },
    ],
    leaseOwner: "worker_old",
    leaseUntil: now - 10_000,
    nextRunAt: now,
    floodCount: 0,
    attemptCount: 0,
    maxAttempts: 3,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

// Verify worker does not overwrite state when persisted is false
{
  let current: PublishJob | null = makeJob({ status: "running", leaseOwner: "worker_a", leaseUntil: Date.now() + 60_000 });
  const fakeStore = {
    claimNextRunnableJobs: async () => [current!],
    mutateJob: async (_env: AppEnv, _id: string, updater: (cur: PublishJob | null) => PublishJob | null) => {
      current = updater(current);
      return { job: current, persisted: false };
    },
  } as unknown as PublishJobManager;

  const summary = await runPublishQueueWorker(
    { BOT_TOKEN: "test-token" } as unknown as AppEnv,
    fakeStore,
    async (lottie) => lottie,
    {
      workerId: "worker_a",
      fetchImpl: async () =>
        new Response(JSON.stringify({ ok: true, result: {} }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    }
  );
  assert.equal(summary.completed, 0);
}
