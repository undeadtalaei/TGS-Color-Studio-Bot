import type { AppEnv } from "./types.js";
import type { FetchLike } from "./telegram-api.js";
import { openJson, sealJson } from "./private-store.js";
import { fromBase64Utf8, GITHUB_STORE_TIMEOUT_MS, toBase64Utf8, withTimeoutSignal } from "./store-utils.js";

export type PublishJobStatus =
  | "queued"
  | "running"
  | "waiting_flood"
  | "partial_retry"
  | "done"
  | "failed"
  | "cancelled";

export interface PublishJobItem {
  index: number;
  sourceFileId: string;
  emoji: string;
  recolor: {
    mode: "random" | "hex" | "template" | "recipe" | "rainbow";
    query?: string;
    profileSetName?: string;
    fx?: { disco?: boolean; pulse?: boolean; lite?: boolean };
  };
  status: "pending" | "done" | "error";
  attempts: number;
  lastError?: string;
}

export interface PublishJob {
  id: string;
  userId: number;
  chatId: number;
  idempotencyKey?: string;
  title: string;
  stickerType: "regular" | "custom_emoji";
  setName: string;
  createdOnTelegram: boolean;
  status: PublishJobStatus;
  cursor: number;
  total: number;
  items: PublishJobItem[];
  leaseOwner?: string;
  leaseUntil?: number;
  nextRunAt: number;
  floodCount: number;
  attemptCount: number;
  maxAttempts: number;
  packUrl?: string;
  dmNotifiedAt?: number;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
}

interface PublishJobStore {
  version: 1;
  updatedAt: number;
  jobs: Record<string, PublishJob>;
}

const DEFAULT_REPO = "undeadtalaei/TGS-Color-Studio";
const DEFAULT_BRANCH = "main";
const STORE_PATH = "assets/publish-jobs.json";
const GH_API = "https://api.github.com";
const CACHE_TTL_MS = 10_000;

function emptyStore(): PublishJobStore {
  return { version: 1, updatedAt: Date.now(), jobs: {} };
}

export class PublishJobManager {
  private cache: PublishJobStore | null = null;
  private cacheLoadedAt = 0;
  private lastSha: string | null = null;

  private async readStore(
    env: AppEnv,
    fetchImpl: FetchLike,
    force = false
  ): Promise<{ store: PublishJobStore; sha: string | null }> {
    const now = Date.now();
    if (!force && this.cache && now - this.cacheLoadedAt < CACHE_TTL_MS) {
      return { store: this.cache, sha: this.lastSha };
    }
    if (!env.GITHUB_TOKEN) {
      const fallback = this.cache || emptyStore();
      return { store: fallback, sha: this.lastSha };
    }

    const repo = (env.GITHUB_REPO || DEFAULT_REPO).trim();
    const branch = (env.GITHUB_BRANCH || DEFAULT_BRANCH).trim();
    const url = `${GH_API}/repos/${repo}/contents/${STORE_PATH}?ref=${encodeURIComponent(branch)}`;

    try {
      const res = await fetchImpl(url, {
        headers: {
          Authorization: `Bearer ${env.GITHUB_TOKEN}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "tgs-color-studio-bot",
        },
        signal: withTimeoutSignal(GITHUB_STORE_TIMEOUT_MS),
      });
      if (res.status === 404) {
        const empty = this.cache || emptyStore();
        this.cache = empty;
        this.cacheLoadedAt = now;
        this.lastSha = null;
        return { store: empty, sha: null };
      }
      if (!res.ok) throw new Error(`Job store read failed (HTTP ${res.status})`);
      const data = (await res.json()) as { content?: string; sha?: string };
      const sealed = data.content ? JSON.parse(fromBase64Utf8(data.content)) : {};
      const opened = (await openJson(sealed, env.BOT_TOKEN)) as Partial<PublishJobStore>;
      const store: PublishJobStore = {
        version: 1,
        updatedAt: Number(opened?.updatedAt) || now,
        jobs: opened?.jobs && typeof opened.jobs === "object" ? opened.jobs : {},
      };
      this.cache = store;
      this.cacheLoadedAt = now;
      this.lastSha = data.sha || null;
      return { store, sha: this.lastSha };
    } catch (error) {
      if (this.cache) return { store: this.cache, sha: this.lastSha };
      throw new Error("Publish job store unavailable; refusing to report an empty queue", { cause: error });
    }
  }

  private async writeStore(
    env: AppEnv,
    fetchImpl: FetchLike,
    store: PublishJobStore,
    sha: string | null,
    message: string
  ): Promise<boolean | number> {
    if (!env.GITHUB_TOKEN) return false;
    const repo = (env.GITHUB_REPO || DEFAULT_REPO).trim();
    const branch = (env.GITHUB_BRANCH || DEFAULT_BRANCH).trim();
    const url = `${GH_API}/repos/${repo}/contents/${STORE_PATH}`;
    const body: Record<string, unknown> = {
      message,
      content: toBase64Utf8(await sealJson(store, env.BOT_TOKEN)),
      branch,
    };
    if (sha) body.sha = sha;

    const res = await fetchImpl(url, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "tgs-color-studio-bot",
      },
      body: JSON.stringify(body),
      signal: withTimeoutSignal(GITHUB_STORE_TIMEOUT_MS),
    });
    if (!res.ok) return res.status;
    const saved = (await res.json().catch(() => null)) as { content?: { sha?: string } } | null;
    if (saved?.content?.sha) this.lastSha = saved.content.sha;
    this.cache = store;
    this.cacheLoadedAt = Date.now();
    return true;
  }

  async mutateJob(
    env: AppEnv,
    jobId: string,
    updater: (cur: PublishJob | null) => PublishJob | null,
    commitMessage: string,
    fetchImpl: FetchLike = fetch,
    attempt = 0
  ): Promise<{ job: PublishJob | null; persisted: boolean }> {
    const { store, sha } = await this.readStore(env, fetchImpl, true);
    const existing = store.jobs[jobId] || null;
    const nextJob = updater(existing);
    if (nextJob === existing) {
      return { job: existing, persisted: false };
    }
    const nextJobs = { ...store.jobs };
    if (nextJob) nextJobs[jobId] = { ...nextJob, updatedAt: Date.now() };
    else delete nextJobs[jobId];

    const nextStore: PublishJobStore = { version: 1, updatedAt: Date.now(), jobs: nextJobs };
    if (!env.GITHUB_TOKEN) {
      this.cache = nextStore;
      this.cacheLoadedAt = Date.now();
      return { job: nextJob, persisted: false };
    }

    try {
      const status = await this.writeStore(env, fetchImpl, nextStore, sha, commitMessage);
      if (status === true) return { job: nextJob, persisted: true };
      if ((status === 409 || status === 422) && attempt < 3) {
        return this.mutateJob(env, jobId, updater, commitMessage, fetchImpl, attempt + 1);
      }
    } catch {
      // Transient remote write failure
    }
    return { job: nextJob, persisted: false };
  }

  /** Atomically checks the idempotency key and inserts a job in the same GitHub SHA-guarded write. */
  async enqueueJob(
    env: AppEnv,
    job: PublishJob,
    fetchImpl: FetchLike = fetch,
    attempt = 0
  ): Promise<{ job: PublishJob; persisted: boolean; deduplicated: boolean }> {
    if (!env.GITHUB_TOKEN) return { job, persisted: false, deduplicated: false };

    const { store, sha } = await this.readStore(env, fetchImpl, true);
    const existingById = store.jobs[job.id];
    if (existingById) return { job: existingById, persisted: true, deduplicated: true };

    if (job.idempotencyKey) {
      const existing = Object.values(store.jobs).find(
        (candidate) =>
          candidate.userId === job.userId &&
          candidate.idempotencyKey === job.idempotencyKey &&
          candidate.status !== "cancelled" &&
          candidate.status !== "failed"
      );
      if (existing) return { job: existing, persisted: true, deduplicated: true };
    }

    const nextStore: PublishJobStore = {
      version: 1,
      updatedAt: Date.now(),
      jobs: { ...store.jobs, [job.id]: { ...job, updatedAt: Date.now() } },
    };
    try {
      const status = await this.writeStore(
        env,
        fetchImpl,
        nextStore,
        sha,
        `feat(queue): enqueue publish job ${job.id} (${job.items.length} items)`
      );
      if (status === true) return { job, persisted: true, deduplicated: false };
      if ((status === 409 || status === 422) && attempt < 3) {
        return this.enqueueJob(env, job, fetchImpl, attempt + 1);
      }
      throw new Error(`Publish job store write failed (HTTP ${status})`);
    } catch (error) {
      if (attempt < 3) return this.enqueueJob(env, job, fetchImpl, attempt + 1);
      throw new Error("Publish job could not be persisted", { cause: error });
    }
  }

  async findByIdempotency(
    env: AppEnv,
    userId: number,
    idempotencyKey: string,
    fetchImpl: FetchLike = fetch
  ): Promise<PublishJob | null> {
    const { store } = await this.readStore(env, fetchImpl, false);
    return (
      Object.values(store.jobs).find(
        (j) =>
          j.userId === userId &&
          j.idempotencyKey === idempotencyKey &&
          j.status !== "cancelled" &&
          j.status !== "failed"
      ) || null
    );
  }

  async listJobs(env: AppEnv, fetchImpl: FetchLike = fetch): Promise<PublishJob[]> {
    const { store } = await this.readStore(env, fetchImpl, false);
    return Object.values(store.jobs);
  }

  async getJob(env: AppEnv, jobId: string, fetchImpl: FetchLike = fetch): Promise<PublishJob | null> {
    const { store } = await this.readStore(env, fetchImpl, false);
    return store.jobs[jobId] || null;
  }

  async claimNextRunnableJobs(
    env: AppEnv,
    workerId: string,
    limit = 3,
    leaseMs = 90_000,
    fetchImpl: FetchLike = fetch,
    attempt = 0
  ): Promise<PublishJob[]> {
    const now = Date.now();
    const { store, sha } = await this.readStore(env, fetchImpl, true);
    const activeUsers = new Set<number>(
      Object.values(store.jobs)
        .filter((job) => job.status === "running" && (job.leaseUntil || 0) > now)
        .map((job) => job.userId)
    );
    const claimed: PublishJob[] = [];

    const candidates = Object.values(store.jobs)
      .filter((job) => {
        if (job.status === "done" || job.status === "failed" || job.status === "cancelled") return false;
        if (job.status === "running") {
          return (job.leaseUntil || 0) <= now;
        }
        return job.nextRunAt <= now;
      })
      .sort((a, b) => a.nextRunAt - b.nextRunAt || a.createdAt - b.createdAt);

    const nextJobs = { ...store.jobs };
    for (const job of candidates) {
      if (claimed.length >= limit) break;
      if (activeUsers.has(job.userId)) continue;
      const leased: PublishJob = {
        ...job,
        status: "running",
        leaseOwner: workerId,
        leaseUntil: now + leaseMs,
        updatedAt: now,
      };
      nextJobs[job.id] = leased;
      activeUsers.add(job.userId);
      claimed.push(leased);
    }

    if (claimed.length === 0) return [];
    const nextStore: PublishJobStore = { version: 1, updatedAt: now, jobs: nextJobs };

    if (!env.GITHUB_TOKEN) {
      this.cache = nextStore;
      this.cacheLoadedAt = now;
      return claimed;
    }

    const written = await this.writeStore(
      env,
      fetchImpl,
      nextStore,
      sha,
      `chore(queue): claim ${claimed.length} publish job(s) by ${workerId}`
    );
    if (written === true) return claimed;
    if ((written === 409 || written === 422) && attempt < 3) {
      return this.claimNextRunnableJobs(env, workerId, limit, leaseMs, fetchImpl, attempt + 1);
    }
    return [];
  }
}
