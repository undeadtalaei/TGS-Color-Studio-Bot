/**
 * Whole-pack recolor as a resumable job. Telegram limits how fast stickers can be added,
 * so the job waits out each flood timer and carries on by itself until the pack is complete.
 */
import { makeRainbowLottie, type FxStyle, type VibePalette } from "./fx.js";
import { openJson, sealJson } from "./private-store.js";
import { compressLottieToTgs, decompressTgsToLottie } from "./tgs-analyzer.js";
import {
  addStickerToSet,
  createNewStickerSet,
  editMessageText,
  escapeHtml,
  fetchTelegramFileStream,
  getFileMeta,
  getStickerSet,
  sendMessage,
  type FetchLike,
} from "./telegram-api.js";
import type { AppEnv } from "./types.js";

export type PackJob = {
  userId: number;
  chatId: number;
  threadId?: number;
  messageId?: number;
  source: string;
  name: string;
  title: string;
  palette?: VibePalette;
  style?: FxStyle;
  skipped: number;
  nextAt: number;
  leaseOwner?: string;
  leaseUntil: number;
};
type Jobs = Record<string, PackJob>; // user id -> job
type Parts = Array<{ hex: string; role: string; label?: string }>;

const FILE = "assets/recolor-jobs.json";
const PACK_LIMIT = 50;
const FIRST_BATCH = 10;
// Waiting plus working must stay well under the 60 s serverless limit.
const MAX_WAIT_MS = 30_000;
const WORK_MS = 40_000;
let memory: Jobs = {};

/** Reads, changes and saves the job list; retries when another instance saved first. */
export async function updateJobs<T>(env: AppEnv, fetchImpl: FetchLike, change: (jobs: Jobs) => T, write = true): Promise<T> {
  const repo = (env.GITHUB_REPO || "undeadtalaei/TGS-Color-Studio").trim();
  const branch = (env.GITHUB_BRANCH || "main").trim();
  const url = `https://api.github.com/repos/${repo}/contents/${FILE}`;
  const headers = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "tgs-color-studio-bot",
  };
  for (let attempt = 0; ; attempt++) {
    let jobs = memory;
    let sha: string | undefined;
    if (env.GITHUB_TOKEN) {
      const res = await fetchImpl(`${url}?ref=${encodeURIComponent(branch)}`, { headers, cache: "no-store" });
      if (res.ok) {
        const file = (await res.json()) as { sha: string; content: string };
        sha = file.sha;
        jobs = (await openJson(JSON.parse(atob(file.content.replace(/\s/g, ""))), env.BOT_TOKEN)) as Jobs;
      } else if (res.status !== 404) {
        throw new Error("job store unavailable");
      }
    }
    const result = change(jobs);
    memory = jobs;
    if (!write || !env.GITHUB_TOKEN) return result;
    const content = btoa(await sealJson(jobs, env.BOT_TOKEN));
    const res = await fetchImpl(url, {
      method: "PUT",
      headers,
      body: JSON.stringify({ message: "chore(bot): update recolor jobs", content, branch, sha }),
    });
    if (res.ok) return result;
    if (attempt >= 3 || (res.status !== 409 && res.status !== 422)) throw new Error("job not saved");
  }
}

const resumeKeyboard = { inline_keyboard: [[{ text: "▶️ ادامه", callback_data: "pkr:go" }]] };

type Deps = { env: AppEnv; fetchImpl: FetchLike; partsFor: (setName: string) => Promise<Parts>; sleep?: (ms: number) => Promise<void> };

async function report(deps: Deps, job: PackJob, text: string, resumable = false) {
  const { env, fetchImpl } = deps;
  if (!job.messageId) return;
  await editMessageText(
    env.BOT_TOKEN,
    { chatId: job.chatId, messageId: job.messageId, text, replyMarkup: resumable ? resumeKeyboard : undefined },
    fetchImpl
  ).catch(() => false);
}

/** Adds as many stickers as time and Telegram allow. Returns true when the job is over. */
async function work(deps: Deps, job: PackJob, deadline: number): Promise<boolean> {
  const { env, fetchImpl } = deps;
  const sleep = deps.sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let sourceSet;
  try {
    sourceSet = await getStickerSet(env.BOT_TOKEN, job.source, fetchImpl);
  } catch (err) {
    if (!/STICKERSET_INVALID/i.test(String(err))) throw err;
    await report(deps, job, "⚠️ پک اصلی دیگه پیدا نشد.");
    return true;
  }
  const stickers = sourceSet.stickers.filter((s) => s.is_animated).slice(0, PACK_LIMIT);
  // The new pack itself says how far we got, so a crash never adds a sticker twice.
  let made = 0;
  try {
    made = (await getStickerSet(env.BOT_TOKEN, job.name, fetchImpl)).stickers.length;
  } catch (err) {
    // Only "no such set" means nothing was made yet; anything else is retried on the next slice.
    if (!/STICKERSET_INVALID|not found/i.test(String(err))) throw err;
  }
  const parts = await deps.partsFor(job.source);
  const recolor = async (index: number) => {
    const sticker = stickers[index];
    const meta = await getFileMeta(env.BOT_TOKEN, sticker.file_id, fetchImpl);
    const res = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path || "", fetchImpl);
    if (!res.ok) throw new Error("download failed");
    const lottie = decompressTgsToLottie(new Uint8Array(await res.arrayBuffer()));
    const style = job.style || { palette: job.palette };
    let bytes = await compressLottieToTgs(makeRainbowLottie(await lottie, parts, style).lottie);
    if (bytes.byteLength > 64 * 1024) bytes = await compressLottieToTgs(makeRainbowLottie(await lottie, parts, { ...style, lite: true }).lottie);
    if (bytes.byteLength > 64 * 1024) throw new Error("too large");
    return { bytes, fileName: `s${index}.tgs`, emoji: sticker.emoji || "✨" };
  };
  const progress = () => report(deps, job, `📦 ${made} از ${stickers.length - job.skipped} استیکر آماده شد… خودم ادامه می‌دم.`, true);

  try {
    while (made + job.skipped < stickers.length && Date.now() < deadline && (!job.leaseUntil || job.leaseUntil > Date.now() + 2000)) {
      if (!made) {
        const items = [];
        const batch = stickers.slice(job.skipped, job.skipped + FIRST_BATCH).length;
        for (let i = 0; i < batch; i++) {
          try {
            items.push(await recolor(job.skipped + i));
          } catch {
            /* unusable sticker: counted as skipped below */
          }
        }
        if (!items.length) {
          job.skipped += batch;
          continue;
        }
        await createNewStickerSet(env.BOT_TOKEN, { userId: job.userId, name: job.name, title: job.title, stickerType: "regular", items }, fetchImpl);
        made = items.length;
        job.skipped += batch - items.length;
        await progress();
        continue;
      }
      let item;
      try {
        item = await recolor(made + job.skipped);
      } catch {
        job.skipped++;
        continue;
      }
      await addStickerToSet(env.BOT_TOKEN, { userId: job.userId, name: job.name, item }, fetchImpl);
      made++;
      if (made % 5 === 0) await progress();
      await sleep(1000);
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : "";
    const flood = /retry after (\d+)/i.exec(raw);
    if (flood) {
      const seconds = Number(flood[1]) + 3;
      job.nextAt = Date.now() + seconds * 1000;
      await report(deps, job, `⏳ ${made} از ${stickers.length} استیکر ساخته شده. تلگرام ${Math.ceil(seconds / 60)} دقیقه وقفه خواسته؛ بعدش خودم ادامه می‌دم.`, true);
      return false;
    }
    const hint = /PEER_ID_INVALID|user not found|blocked/i.test(raw)
      ? "اول در پیوی ربات Start را بزن و دوباره امتحان کن."
      : `<code>${escapeHtml(raw.slice(0, 150))}</code>`;
    await report(deps, job, `⚠️ ساخت پک متوقف شد: ${hint}`);
    return true;
  }
  if (made + job.skipped < stickers.length) {
    await progress();
    return false;
  }
  const link = made ? `https://t.me/addstickers/${job.name}` : "";
  await report(deps, job, made ? `✅ ${made} استیکر آماده شد.` : "⚠️ هیچ استیکری قابل ساخت نبود.");
  if (made) {
    await sendMessage(env.BOT_TOKEN, job.chatId, `🎉 <b>پک جدیدت کامل شد</b>\n${link}`, undefined, fetchImpl, { messageThreadId: job.threadId });
  }
  return true;
}

/**
 * Runs one time slice: waits for the nearest timer, works on that job and tells the caller
 * whether another slice is needed.
 */
export async function runPackTick(deps: Deps): Promise<{ pending: boolean }> {
  const { env, fetchImpl } = deps;
  const sleep = deps.sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const next = await updateJobs(env, fetchImpl, (jobs) => {
    const free = Object.entries(jobs).filter(([, j]) => j.leaseUntil < Date.now()).sort(([, a], [, b]) => a.nextAt - b.nextAt)[0];
    return free ? { id: free[0], nextAt: free[1].nextAt } : null;
  }, false);
  if (!next) {
    // Either nothing is queued, or another instance holds every job: the driver should check back.
    const queued = await updateJobs(env, fetchImpl, (jobs) => Object.keys(jobs).length > 0, false);
    if (queued) await sleep(15_000);
    return { pending: queued };
  }
  const wait = next.nextAt - Date.now();
  if (wait > MAX_WAIT_MS) {
    await sleep(MAX_WAIT_MS);
    return { pending: true };
  }
  if (wait > 0) await sleep(wait);
  const workerId = `pk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const job = await updateJobs(env, fetchImpl, (jobs) => {
    const found = jobs[next.id];
    if (!found || found.leaseUntil >= Date.now()) return null;
    found.leaseOwner = workerId;
    found.leaseUntil = Date.now() + 65_000;
    return { ...found };
  });
  if (!job) return { pending: true };
  let done = false;
  try {
    done = await work(deps, job, Date.now() + Math.max(5000, WORK_MS - Math.max(0, wait)));
  } finally {
    await updateJobs(env, fetchImpl, (jobs) => {
      const current = jobs[next.id];
      if (!current) return;
      if (current.leaseOwner && current.leaseOwner !== workerId) return;
      if (done) delete jobs[next.id];
      else jobs[next.id] = { ...job, leaseOwner: undefined, leaseUntil: 0 };
    });
  }
  return { pending: await updateJobs(env, fetchImpl, (jobs) => Object.keys(jobs).length > 0, false) };
}
