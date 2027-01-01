import type { PublishJob } from "./publish-job-store.js";

export type GroupPublishRole = "member" | "admin" | "bot_admin";

export interface GroupPublishPolicy {
  chatId: number;
  isGroup: boolean;
  aiAdminOnly: boolean;
  minLevelForFreeColor: number;
  allowPackPublish: boolean;
}

export interface GroupPublishCheckResult {
  allowed: boolean;
  reason?: string;
}

export function isGroupChatId(chatId: number): boolean {
  return chatId < 0;
}

export function evaluateGroupPublishRequest(input: {
  chatId: number;
  userId: number;
  userLevel: number;
  mode: "random" | "hex" | "template" | "recipe" | "rainbow";
  isGroupAdmin: boolean;
  isBotAdmin: boolean;
  aiAdminOnly?: boolean;
  minLevelForFreeColor?: number;
}): GroupPublishCheckResult {
  const minLevel = input.minLevelForFreeColor ?? 5;
  const isPrivileged = input.isBotAdmin || input.isGroupAdmin;

  if (input.aiAdminOnly && !isPrivileged) {
    return {
      allowed: false,
      reason: "در این گروه، انتشار و پردازش هوشمند فقط برای ادمین‌ها فعال است.",
    };
  }

  if (input.mode === "hex" && !isPrivileged && input.userLevel < minLevel) {
    return {
      allowed: false,
      reason: `رنگ‌آمیزی آزاد (HEX) در گروه از سطح ${minLevel} باز می‌شود؛ از تم‌های باز یا تم هوشمند پک استفاده کنید.`,
    };
  }

  return { allowed: true };
}

export function formatGroupJobStatusMessage(job: PublishJob): string {
  const isGroup = isGroupChatId(job.chatId);
  const scopeLabel = isGroup ? "گروه" : "پی‌وی";
  if (job.status === "done") {
    const linkLine = job.packUrl ? `\nلینک پک: ${job.packUrl}` : "";
    return `✅ پک «${job.title}» در ${scopeLabel} آماده شد (${job.cursor}/${job.total}).${linkLine}`;
  }
  if (job.status === "failed") {
    const errLine = job.lastError ? `\nعلت: ${job.lastError.slice(0, 140)}` : "";
    return `⚠️ ساخت پک «${job.title}» در ${scopeLabel} متوقف شد (${job.cursor}/${job.total}).${errLine}`;
  }
  return `⏳ پک «${job.title}» در صف ${scopeLabel} است (${job.cursor}/${job.total}).`;
}
