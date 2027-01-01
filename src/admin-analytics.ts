import type { AppEnv } from "./types.js";
import type { FetchLike } from "./telegram-api.js";
import type { GameData, Player } from "./game.js";
import { levelOf } from "./themes.js";
import type { PublishJob } from "./publish-job-store.js";

export type AdminReportSection =
  | "overview"
  | "users"
  | "groups"
  | "queue"
  | "themes"
  | "security"
  | "export";

export interface AdminSnapshotInput {
  env: AppEnv;
  gameData: GameData;
  jobs: PublishJob[];
  learnedPacksCount?: number;
  knownPacksCount?: number;
  webhookActive?: boolean;
  webhookStatusKnown?: boolean;
  cronConfigured?: boolean;
  nowMs?: number;
}

export interface AdminAnalyticsReport {
  generatedAtIso: string;
  overview: {
    totalUsers: number;
    active24h: number;
    active7d: number;
    totalPoints: number;
    avgLevel: number;
    maxLevel: number;
    level5PlusUsers: number;
    totalGroups: number;
    multiGroupUsers: number;
    totalJobs: number;
    jobsByStatus: Record<string, number>;
    learnedPacksCount: number;
    knownPacksCount: number;
  };
  topUsers: Array<{
    userId: string;
    name: string;
    points: number;
    level: number;
    streak: number;
    ownedThemes: number;
    groupsCount: number;
  }>;
  topGroups: Array<{
    chatId: number;
    membersCount: number;
    totalPoints: number;
    jobsCount: number;
  }>;
  queueHealth: {
    queued: number;
    running: number;
    waitingFlood: number;
    partialRetry: number;
    done: number;
    failed: number;
    cancelled: number;
    totalFloods: number;
    stuckJobs: Array<{ id: string; title: string; status: string; lastError?: string }>;
  };
  securityAndEnv: {
    hasBotToken: boolean;
    hasGithubToken: boolean;
    hasCronSecret: boolean;
    hasStoreSecret: boolean;
    hasGeminiKey: boolean;
    hasOpenRouterKey: boolean;
    webhookActive: boolean;
    webhookStatusKnown: boolean;
    cronConfigured: boolean;
    warnings: string[];
  };
}

export function isBotAdminUser(env: AppEnv, userId: number | string | undefined): boolean {
  if (userId === undefined || userId === null) return false;
  const idStr = String(userId).trim();
  const rawList = (env as unknown as Record<string, unknown>).ADMIN_IDS;
  if (typeof rawList === "string" && rawList.trim()) {
    const ids = rawList
      .split(/[,\s;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (ids.includes(idStr)) return true;
  }
  const single = (env as unknown as Record<string, unknown>).ADMIN_ID ?? (env as unknown as Record<string, unknown>).OWNER_ID;
  if (single !== undefined && String(single).trim() === idStr) return true;
  return false;
}

function parseLastActiveMs(last: string | undefined): number {
  if (!last) return 0;
  const parsed = Date.parse(last);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function buildAdminAnalyticsReport(input: AdminSnapshotInput): AdminAnalyticsReport {
  const nowMs = input.nowMs ?? Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const players = Object.entries(input.gameData.players || {});

  let active24h = 0;
  let active7d = 0;
  let totalPoints = 0;
  let levelSum = 0;
  let maxLevel = 0;
  let level5PlusUsers = 0;
  let multiGroupUsers = 0;

  const groupMap = new Map<number, { chatId: number; membersCount: number; totalPoints: number; jobsCount: number }>();

  const topUsers = players.map(([userId, p]: [string, Player]) => {
    const pts = Number(p.points || 0);
    const lvl = levelOf(pts);
    totalPoints += pts;
    levelSum += lvl;
    if (lvl > maxLevel) maxLevel = lvl;
    if (lvl >= 5) level5PlusUsers++;

    const lastMs = parseLastActiveMs(p.last);
    if (lastMs > 0) {
      if (lastMs <= nowMs && nowMs - lastMs <= dayMs) active24h++;
      if (lastMs <= nowMs && nowMs - lastMs <= 7 * dayMs) active7d++;
    }

    const chats = Array.isArray(p.chats) ? p.chats : [];
    if (chats.length > 1) multiGroupUsers++;
    for (const chatId of chats) {
      if (chatId >= 0) continue; // Telegram group/supergroup IDs are negative; positive IDs are private chats.
      const entry = groupMap.get(chatId) || { chatId, membersCount: 0, totalPoints: 0, jobsCount: 0 };
      entry.membersCount += 1;
      entry.totalPoints += pts;
      groupMap.set(chatId, entry);
    }

    return {
      userId,
      name: p.name || `User ${userId}`,
      points: pts,
      level: lvl,
      streak: Number(p.streak || 0),
      ownedThemes: Array.isArray(p.owned) ? p.owned.length : 0,
      groupsCount: chats.length,
    };
  });

  topUsers.sort((a, b) => b.points - a.points);

  const jobsByStatus: Record<string, number> = {};
  let totalFloods = 0;
  const stuckJobs: Array<{ id: string; title: string; status: string; lastError?: string }> = [];

  for (const job of input.jobs || []) {
    jobsByStatus[job.status] = (jobsByStatus[job.status] || 0) + 1;
    totalFloods += Number(job.floodCount || 0);

    if (job.chatId < 0) {
      const g = groupMap.get(job.chatId) || { chatId: job.chatId, membersCount: 0, totalPoints: 0, jobsCount: 0 };
      g.jobsCount += 1;
      groupMap.set(job.chatId, g);
    }

    if (job.status === "failed" || job.status === "waiting_flood" || job.status === "partial_retry") {
      stuckJobs.push({
        id: job.id,
        title: job.title,
        status: job.status,
        lastError: job.lastError,
      });
    }
  }

  const topGroups = Array.from(groupMap.values()).sort((a, b) => b.jobsCount - a.jobsCount || b.totalPoints - a.totalPoints);

  const envRec = input.env as unknown as Record<string, unknown>;
  const hasBotToken = Boolean(envRec.BOT_TOKEN);
  const hasGithubToken = Boolean(envRec.GITHUB_TOKEN);
  const hasCronSecret = Boolean(envRec.PUBLISH_CRON_SECRET || envRec.WEBHOOK_SECRET);
  // private-store.ts derives its AES-GCM key from BOT_TOKEN; there is no separate store secret today.
  const hasStoreSecret = Boolean(envRec.BOT_TOKEN);
  const hasGeminiKey = Boolean(envRec.GEMINI_API_KEY || envRec.GEMINI_API_KEYS);
  const hasOpenRouterKey = Boolean(envRec.OPENROUTER_API_KEY);
  const webhookActive = Boolean(input.webhookActive);
  const cronConfigured = Boolean(input.cronConfigured);

  const warnings: string[] = [];
  if (!hasCronSecret) warnings.push("هیچ کلید احراز هویت Cron (PUBLISH_CRON_SECRET یا WEBHOOK_SECRET) تنظیم نشده است.");
  if (!hasGithubToken) warnings.push("GITHUB_TOKEN تنظیم نشده است (ذخیرهٔ دائمی صف/داده محدود است).");
  if (!hasGeminiKey && !hasOpenRouterKey) warnings.push("هیچ کلید AI (Gemini / OpenRouter) تنظیم نشده است.");
  if (!cronConfigured) warnings.push("کلید احراز هویت Cron در محیط اجرایی موجود نیست؛ زمان‌بندی GitHub Actions جداگانه باید بررسی شود.");
  if (!input.webhookStatusKnown) warnings.push("وضعیت Webhook از تلگرام قابل تأیید نبود.");
  if (stuckJobs.length > 0) warnings.push(`${stuckJobs.length} کار در صف نیازمند بررسی/ریتری هستند.`);

  return {
    generatedAtIso: new Date(nowMs).toISOString(),
    overview: {
      totalUsers: players.length,
      active24h,
      active7d,
      totalPoints,
      avgLevel: players.length > 0 ? Number((levelSum / players.length).toFixed(2)) : 0,
      maxLevel,
      level5PlusUsers,
      totalGroups: groupMap.size,
      multiGroupUsers,
      totalJobs: (input.jobs || []).length,
      jobsByStatus,
      learnedPacksCount: input.learnedPacksCount ?? 0,
      knownPacksCount: input.knownPacksCount ?? 0,
    },
    topUsers: topUsers.slice(0, 10),
    topGroups: topGroups.slice(0, 10),
    queueHealth: {
      queued: jobsByStatus.queued || 0,
      running: jobsByStatus.running || 0,
      waitingFlood: jobsByStatus.waiting_flood || 0,
      partialRetry: jobsByStatus.partial_retry || 0,
      done: jobsByStatus.done || 0,
      failed: jobsByStatus.failed || 0,
      cancelled: jobsByStatus.cancelled || 0,
      totalFloods,
      stuckJobs: stuckJobs.slice(0, 10),
    },
    securityAndEnv: {
      hasBotToken,
      hasGithubToken,
      hasCronSecret,
      hasStoreSecret,
      hasGeminiKey,
      hasOpenRouterKey,
      webhookActive,
      webhookStatusKnown: input.webhookStatusKnown ?? false,
      cronConfigured,
      warnings,
    },
  };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function formatAdminSectionHtml(report: AdminAnalyticsReport, section: AdminReportSection): string {
  const o = report.overview;
  const q = report.queueHealth;
  const s = report.securityAndEnv;

  if (section === "users") {
    const rows =
      report.topUsers.length === 0
        ? "کاربری ثبت نشده است."
        : report.topUsers
            .map(
              (u, i) =>
                `${i + 1}. <b>${escapeHtml(u.name)}</b> (<code>${escapeHtml(u.userId)}</code>) — Lvl ${u.level} | ${u.points} pts | 🔥${u.streak} | 🎨${u.ownedThemes}`
            )
            .join("\n");
    return [
      "👥 <b>آمار کاربران (برترین‌ها)</b>",
      `کل کاربران: <b>${o.totalUsers}</b> | فعال ۲۴ساعت: <b>${o.active24h}</b> | فعال ۷روز: <b>${o.active7d}</b>`,
      `سطح ≥ ۵ (رنگ‌آمیزی آزاد باز): <b>${o.level5PlusUsers}</b> | میانگین سطح: <b>${o.avgLevel}</b>`,
      "",
      rows,
    ].join("\n");
  }

  if (section === "groups") {
    const rows =
      report.topGroups.length === 0
        ? "گروهی ثبت نشده است."
        : report.topGroups
            .map(
              (g, i) =>
                `${i + 1}. <code>${g.chatId}</code> — اعضا: <b>${g.membersCount}</b> | امتیاز: <b>${g.totalPoints}</b> | Job: <b>${g.jobsCount}</b>`
            )
            .join("\n");
    return [
      "🏘️ <b>آمار گروه‌ها و چت‌ها</b>",
      `تعداد گروه‌ها/چت‌ها: <b>${o.totalGroups}</b> | کاربران چندگروهه: <b>${o.multiGroupUsers}</b>`,
      "",
      rows,
    ].join("\n");
  }

  if (section === "queue") {
    const stuckLines =
      q.stuckJobs.length === 0
        ? "مورد گیرکرده یا خطادار نیست."
        : q.stuckJobs
            .map((j) => `• <code>${escapeHtml(j.id)}</code> (${escapeHtml(j.title)}) [${j.status}]${j.lastError ? ` — ${escapeHtml(j.lastError.slice(0, 80))}` : ""}`)
            .join("\n");
    return [
      "📦 <b>سلامت صف انتشار پس‌زمینه</b>",
      `Queued: <b>${q.queued}</b> | Running: <b>${q.running}</b> | Done: <b>${q.done}</b>`,
      `FloodWait: <b>${q.waitingFlood}</b> | Retry: <b>${q.partialRetry}</b> | Failed: <b>${q.failed}</b> | Cancelled: <b>${q.cancelled}</b>`,
      `مجموع FloodWaitها: <b>${q.totalFloods}</b>`,
      "",
      "<b>موارد نیازمند بررسی:</b>",
      stuckLines,
    ].join("\n");
  }

  if (section === "themes") {
    return [
      "🎨 <b>آمار تم‌ها و پک‌های آموخته‌شده</b>",
      `پک‌های شناخته‌شده: <b>${o.knownPacksCount}</b>`,
      `پک‌های یادگرفته‌شده (Anatomy): <b>${o.learnedPacksCount}</b>`,
      "سیاست فعلی: ۲۰۰ تم (۴ رایگان + بازشونده با /spin و ارتقا) + تم‌های هوشمند پک همیشه باز + قفل رنگ آزاد زیر سطح ۵.",
    ].join("\n");
  }

  if (section === "security") {
    const flag = (ok: boolean) => (ok ? "✅" : "❌");
    const warnLines = s.warnings.length === 0 ? "✅ هشداری وجود ندارد." : s.warnings.map((w) => `• ${escapeHtml(w)}`).join("\n");
    return [
      "🛡️ <b>وضعیت امنیت، محیط و اتصال‌ها</b>",
      `${flag(s.hasBotToken)} BOT_TOKEN | ${flag(s.hasGithubToken)} GITHUB_TOKEN`,
      `${flag(s.hasCronSecret)} کلید احراز Cron | ${flag(s.hasStoreSecret)} رمزنگاری ذخیره‌ساز (با BOT_TOKEN)`,
      `${flag(s.hasGeminiKey)} GEMINI_KEY | ${flag(s.hasOpenRouterKey)} OPENROUTER_KEY`,
      `${s.webhookStatusKnown ? (s.webhookActive ? "✅ Webhook پیکربندی شده" : "❌ Webhook پیکربندی نشده") : "⚪️ وضعیت Webhook نامشخص"} | ${flag(s.cronConfigured)} کلید Cron موجود`,
      "",
      "<b>هشدارها:</b>",
      warnLines,
    ].join("\n");
  }

  if (section === "export") {
    const compact = JSON.stringify(
      {
        generatedAtIso: report.generatedAtIso,
        overview: report.overview,
        queueHealth: {
          queued: q.queued,
          running: q.running,
          waitingFlood: q.waitingFlood,
          partialRetry: q.partialRetry,
          done: q.done,
          failed: q.failed,
          totalFloods: q.totalFloods,
        },
        warningsCount: s.warnings.length,
      },
      null,
      2
    );
    return ["📤 <b>خروجی خلاصه JSON برای ادمین</b>", `<pre>${escapeHtml(compact.slice(0, 3400))}</pre>`].join("\n");
  }

  return [
    "📊 <b>داشبورد جامع ادمین (پی‌وی)</b>",
    `🕒 زمان گزارش: <code>${escapeHtml(report.generatedAtIso)}</code>`,
    "",
    `👥 کاربران: <b>${o.totalUsers}</b> (۲۴h: <b>${o.active24h}</b> | ۷d: <b>${o.active7d}</b> | Lvl≥5: <b>${o.level5PlusUsers}</b>)`,
    `⭐ مجموع امتیاز: <b>${o.totalPoints}</b> | میانگین سطح: <b>${o.avgLevel}</b> (بیشینه: <b>${o.maxLevel}</b>)`,
    `🏘️ گروه‌ها/چت‌ها: <b>${o.totalGroups}</b> | پک‌های یادگرفته‌شده: <b>${o.learnedPacksCount}</b>`,
    `📦 صف انتشار: کل <b>${o.totalJobs}</b> | موفق <b>${q.done}</b> | در صف <b>${q.queued}</b> | خطا/ریتری <b>${q.failed + q.partialRetry + q.waitingFlood}</b>`,
    `⚠️ هشدارهای محیطی: <b>${s.warnings.length}</b>`,
  ].join("\n");
}

export function buildAdminAnalyticsKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: "📊 نمای کلی", callback_data: "adm_stats:overview" },
        { text: "👥 کاربران", callback_data: "adm_stats:users" },
        { text: "🏘️ گروه‌ها", callback_data: "adm_stats:groups" },
      ],
      [
        { text: "📦 صف انتشار", callback_data: "adm_stats:queue" },
        { text: "🎨 تم‌ها", callback_data: "adm_stats:themes" },
        { text: "🛡️ امنیت/محیط", callback_data: "adm_stats:security" },
      ],
      [
        { text: "📤 خروجی JSON", callback_data: "adm_stats:export" },
        { text: "🔄 بروزرسانی", callback_data: "adm_stats:overview" },
      ],
    ],
  };
}
