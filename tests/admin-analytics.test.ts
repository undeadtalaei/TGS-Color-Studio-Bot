import { it } from "vitest";
import assert from "node:assert/strict";
import {
  isBotAdminUser,
  buildAdminAnalyticsReport,
  formatAdminSectionHtml,
  buildAdminAnalyticsKeyboard,
} from "../src/admin-analytics.js";
import type { AppEnv } from "../src/types.js";
import type { PublishJob } from "../src/publish-job-store.js";

const mockEnv = {
  BOT_TOKEN: "tok",
  GITHUB_TOKEN: "ghp_test",
  PUBLISH_CRON_SECRET: "secret_123",
  ADMIN_IDS: "1001, 2002",
} as unknown as AppEnv;

assert.equal(isBotAdminUser(mockEnv, 1001), true);
assert.equal(isBotAdminUser(mockEnv, 9999), false);

const now = Date.parse("2027-01-01T07:00:00.000Z");
const jobs: PublishJob[] = [
  {
    id: "j1",
    userId: 1001,
    chatId: -100555,
    title: "Pack A",
    stickerType: "regular",
    setName: "pack_a",
    createdOnTelegram: true,
    status: "done",
    cursor: 5,
    total: 5,
    items: [],
    nextRunAt: 0,
    floodCount: 1,
    attemptCount: 1,
    maxAttempts: 5,
    createdAt: now,
    updatedAt: now,
  },
  {
    id: "j2",
    userId: 1002,
    chatId: -100555,
    title: "Pack B",
    stickerType: "regular",
    setName: "pack_b",
    createdOnTelegram: false,
    status: "failed",
    cursor: 1,
    total: 5,
    items: [],
    nextRunAt: 0,
    floodCount: 0,
    attemptCount: 3,
    maxAttempts: 5,
    lastError: "FloodWait",
    createdAt: now,
    updatedAt: now,
  },
  {
    id: "j3",
    userId: 1003,
    chatId: 1003,
    title: "Private pack",
    stickerType: "regular",
    setName: "private_pack",
    createdOnTelegram: false,
    status: "queued",
    cursor: 0,
    total: 1,
    items: [],
    nextRunAt: now,
    floodCount: 0,
    attemptCount: 0,
    maxAttempts: 5,
    createdAt: now,
    updatedAt: now,
  },
];

const report = buildAdminAnalyticsReport({
  env: mockEnv,
  gameData: {
    serial: 2,
    players: {
      "1001": {
        name: "Taha",
        points: 500,
        streak: 4,
        last: "2027-01-01T05:00:00.000Z",
        counts: [1, 1, 1, 1],
        best: 500,
        bestName: "Taha",
        chats: [-100555],
        owned: ["t1", "t2"],
      },
      "1002": {
        name: "Ali",
        points: 20,
        streak: 1,
        last: "2026-12-20T05:00:00.000Z",
        counts: [1, 0, 0, 0],
        best: 20,
        bestName: "Ali",
        chats: [-100555, -100777],
        owned: [],
      },
      "1003": {
        name: "Future timestamp",
        points: 0,
        streak: 0,
        last: "2027-01-02T05:00:00.000Z",
        counts: [0, 0, 0, 0],
        best: 0,
        bestName: "Future timestamp",
        chats: [1003],
        owned: [],
      },
    },
  },
  jobs,
  learnedPacksCount: 12,
  knownPacksCount: 30,
  webhookActive: true,
  webhookStatusKnown: true,
  cronConfigured: true,
  nowMs: now,
});

assert.equal(report.overview.totalUsers, 3);
assert.equal(report.overview.active24h, 1);
assert.equal(report.overview.active7d, 1); // the second player was last seen 12 days ago
assert.equal(report.overview.totalGroups, 2); // private chats/jobs are not counted as groups
assert.equal(report.queueHealth.totalFloods, 1);
assert.equal(report.securityAndEnv.hasStoreSecret, true);
assert.equal(report.securityAndEnv.webhookStatusKnown, true);
assert.equal(report.queueHealth.stuckJobs.length, 1);

const html = formatAdminSectionHtml(report, "overview");
assert.ok(html.includes("داشبورد جامع ادمین"));
const kb = buildAdminAnalyticsKeyboard();
assert.ok(kb.inline_keyboard.length >= 3);

// The assertions above run on import; this registers the file as a vitest suite.
it("assertions pass", () => {});
