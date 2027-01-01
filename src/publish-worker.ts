import type { AppEnv } from "./types.js";
import {
  addStickerToSet,
  createNewStickerSet,
  escapeHtml,
  fetchTelegramFileStream,
  getFileMeta,
  paceFloodControl,
  sendMessage,
  TelegramApiError,
  type FetchLike,
  type UploadStickerItem,
} from "./telegram-api.js";
import { compressLottieToTgs, decompressTgsToLottie } from "./tgs-analyzer.js";
import type { PublishJob, PublishJobManager } from "./publish-job-store.js";

export interface PublishWorkerOptions {
  workerId?: string;
  maxJobsPerTick?: number;
  appendBatchSize?: number;
  preparationConcurrency?: number;
  stepBudgetMs?: number;
  fetchImpl?: FetchLike;
}

/** Runs independent preparation tasks concurrently while preserving input order. */
export async function mapWithConcurrency<T, R>(values: readonly T[], concurrency: number, mapper: (value: T, index: number) => Promise<R>): Promise<R[]> {
  const limit = Math.max(1, Math.min(values.length || 1, Math.floor(concurrency) || 1));
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= values.length) return;
      results[index] = await mapper(values[index], index);
    }
  }));
  return results;
}

export interface PublishWorkerSummary {
  workerId: string;
  claimed: number;
  progressed: number;
  completed: number;
  waitingFlood: number;
  failed: number;
}

export async function runPublishQueueWorker(
  env: AppEnv,
  jobStore: PublishJobManager,
  recolorItem: (
    lottie: Record<string, unknown>,
    item: PublishJob["items"][number],
    setName: string
  ) => Promise<Record<string, unknown>>,
  opts: PublishWorkerOptions = {}
): Promise<PublishWorkerSummary> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const workerId = opts.workerId || `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const maxJobsPerTick = opts.maxJobsPerTick ?? 3;
  const appendBatchSize = Math.max(1, Math.min(10, opts.appendBatchSize ?? 4));
  const preparationConcurrency = Math.max(1, Math.min(8, opts.preparationConcurrency ?? 4));
  const stepBudgetMs = opts.stepBudgetMs ?? 24_000;

  const jobs = await jobStore.claimNextRunnableJobs(env, workerId, maxJobsPerTick, 90_000, fetchImpl);
  const summary: PublishWorkerSummary = {
    workerId,
    claimed: jobs.length,
    progressed: 0,
    completed: 0,
    waitingFlood: 0,
    failed: 0,
  };

  for (const job of jobs) {
    const startedAt = Date.now();
    let cursor = job.cursor;
    let createdOnTelegram = job.createdOnTelegram;
    const items = job.items.map((it) => ({ ...it }));
    const tmeBase = "https://t.me";
    const packUrl =
      job.stickerType === "custom_emoji"
        ? `${tmeBase}/addemoji/${job.setName}`
        : `${tmeBase}/addstickers/${job.setName}`;

    const buildUploadItems = async (slice: typeof items): Promise<UploadStickerItem[]> =>
      mapWithConcurrency(slice, preparationConcurrency, async (it) => {
        const meta = await getFileMeta(env.BOT_TOKEN, it.sourceFileId, fetchImpl);
        if (!meta.file_path) throw new Error(`Missing file_path for ${it.sourceFileId}`);
        const res = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path, fetchImpl);
        if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
        const raw = new Uint8Array(await res.arrayBuffer());
        const lottie = await decompressTgsToLottie(raw);
        const recolored = await recolorItem(lottie, it, job.setName);
        const bytes = await compressLottieToTgs(recolored);
        if (bytes.byteLength > 64 * 1024) throw new Error(`Sticker #${it.index + 1} exceeds 64KB`);
        return { bytes, fileName: `sticker_${it.index + 1}.tgs`, emoji: it.emoji || "✨" };
      });

    const isLocalLeaseValid = () => (job.leaseUntil || 0) > Date.now() + 1500;
    const hasValidLease = (cur: PublishJob | null): cur is PublishJob =>
      Boolean(
        cur &&
          cur.status === "running" &&
          cur.leaseOwner === workerId &&
          (cur.leaseUntil || 0) > Date.now()
      );

    if (!isLocalLeaseValid()) {
      continue;
    }

    try {
      if (!createdOnTelegram && cursor < items.length) {
        if (!isLocalLeaseValid()) continue;
        const firstSlice = items.slice(0, Math.min(50, items.length));
        const uploadBatch = await buildUploadItems(firstSlice);
        if (!isLocalLeaseValid()) continue;
        await createNewStickerSet(
          env.BOT_TOKEN,
          { userId: job.userId, name: job.setName, title: job.title, stickerType: job.stickerType, items: uploadBatch },
          fetchImpl
        );
        for (let i = 0; i < firstSlice.length; i++) items[i].status = "done";
        cursor = firstSlice.length;
        createdOnTelegram = true;
        summary.progressed++;
      }

      while (cursor < items.length) {
        if (Date.now() - startedAt >= stepBudgetMs || !isLocalLeaseValid()) break;
        const slice = items.slice(cursor, Math.min(items.length, cursor + appendBatchSize));
        const uploadBatch = await buildUploadItems(slice);

        for (let i = 0; i < uploadBatch.length; i++) {
          if (Date.now() - startedAt >= stepBudgetMs || !isLocalLeaseValid()) break;
          if (i > 0) await paceFloodControl(450);
          if (!isLocalLeaseValid()) break;
          const target = items[cursor];
          target.attempts++;
          await addStickerToSet(
            env.BOT_TOKEN,
            { userId: job.userId, name: job.setName, item: uploadBatch[i] },
            fetchImpl
          );
          target.status = "done";
          target.lastError = undefined;
          cursor++;
          summary.progressed++;
        }
      }

      const isDone = createdOnTelegram && cursor >= items.length;
      if (isDone) {
        let notifiedAt: number | undefined;
        let transitioned = false;
        const { job: savedJob, persisted } = await jobStore.mutateJob(
          env,
          job.id,
          (cur) => {
            if (!hasValidLease(cur)) return cur;
            transitioned = true;
            notifiedAt = cur.dmNotifiedAt || Date.now();
            return {
              ...cur,
              status: "done",
              cursor,
              items,
              createdOnTelegram: true,
              packUrl,
              leaseOwner: undefined,
              leaseUntil: undefined,
              dmNotifiedAt: notifiedAt,
              lastError: undefined,
            };
          },
          `feat(queue): complete publish job ${job.id}`,
          fetchImpl
        );
        if (!persisted || !transitioned || !savedJob || savedJob.status !== "done") {
          continue;
        }
        summary.completed++;

        if (!job.dmNotifiedAt && notifiedAt) {
          const sent = await sendMessage(
            env.BOT_TOKEN,
            job.chatId,
            [
              "🎉 <b>پک استیکر شما در پس‌زمینه ساخته شد!</b>",
              "",
              `📦 عنوان: <b>${escapeHtml(job.title)}</b>`,
              `🧩 تعداد ثبت‌شده: <b>${cursor}</b> از <b>${job.total}</b>`,
              `🔗 ${packUrl}`,
            ].join("\n"),
            { inline_keyboard: [[{ text: "➕ افزودن پک به تلگرام", url: packUrl }]] },
            fetchImpl
          )
            .then(() => true)
            .catch(() => false);
          if (!sent) {
            await jobStore.mutateJob(
              env,
              job.id,
              (cur) => (cur && cur.status === "done" ? { ...cur, dmNotifiedAt: undefined } : cur),
              `chore(queue): clear dmNotifiedAt after send failure for ${job.id}`,
              fetchImpl
            ).catch(() => undefined);
          }
        }
      } else {
        const { persisted } = await jobStore.mutateJob(
          env,
          job.id,
          (cur) => {
            if (!hasValidLease(cur)) return cur;
            return {
              ...cur,
              status: "queued",
              cursor,
              items,
              createdOnTelegram,
              packUrl,
              leaseOwner: undefined,
              leaseUntil: undefined,
              nextRunAt: Date.now() + 2500,
            };
          },
          `chore(queue): checkpoint publish job ${job.id} at ${cursor}/${job.total}`,
          fetchImpl
        );
        if (!persisted) continue;
      }
    } catch (err) {
      const isTg = err instanceof TelegramApiError;
      const retryAfterSec = isTg ? err.retryAfter || 0 : 0;
      const isFlood = isTg && (err.status === 429 || err.errorCode === 429);
      const isPermanent = isTg && err.status >= 400 && err.status < 500 && !isFlood;
      const nextAttempts = job.attemptCount + 1;
      const errMsg = err instanceof Error ? err.message : "Unknown worker error";

      if (isFlood) {
        const waitSec = Math.max(5, retryAfterSec || 30) + 2;
        let transitioned = false;
        const { persisted: floodPersisted } = await jobStore.mutateJob(
          env,
          job.id,
          (cur) => {
            if (!hasValidLease(cur)) return cur;
            transitioned = true;
            return {
              ...cur,
              status: "waiting_flood",
              cursor,
              items,
              createdOnTelegram,
              packUrl,
              leaseOwner: undefined,
              leaseUntil: undefined,
              floodCount: cur.floodCount + 1,
              nextRunAt: Date.now() + waitSec * 1000,
              lastError: `FloodWait ${waitSec}s`,
            };
          },
          `chore(queue): floodwait job ${job.id} for ${waitSec}s`,
          fetchImpl
        );
        if (floodPersisted && transitioned) summary.waitingFlood++;
        continue;
      }

      const terminal = isPermanent || nextAttempts >= job.maxAttempts;
      let transitioned = false;
      const { persisted: errPersisted } = await jobStore.mutateJob(
        env,
        job.id,
        (cur) => {
          if (!hasValidLease(cur)) return cur;
          transitioned = true;
          return {
            ...cur,
            status: terminal ? "failed" : "partial_retry",
            cursor,
            items,
            createdOnTelegram,
            attemptCount: nextAttempts,
            leaseOwner: undefined,
            leaseUntil: undefined,
            nextRunAt: Date.now() + Math.min(300_000, 15_000 * 2 ** Math.min(4, nextAttempts)),
            lastError: errMsg.slice(0, 240),
          };
        },
        `chore(queue): ${terminal ? "fail" : "retry"} job ${job.id}`,
        fetchImpl
      );

      if (terminal && errPersisted && transitioned && !job.dmNotifiedAt) {
        summary.failed++;
        await sendMessage(
          env.BOT_TOKEN,
          job.chatId,
          `⚠️ ساخت پک <b>${escapeHtml(job.title)}</b> در صف متوقف شد (${cursor}/${job.total} ثبت شد).\n<code>${escapeHtml(errMsg.slice(0, 180))}</code>`,
          undefined,
          fetchImpl
        ).catch(() => undefined);
      }
    }
  }

  return summary;
}
