import { BaleBotAdapter, type BaleUpdate, type FetchLike } from "./bale-adapter.js";
import { THEMES, TOTAL_THEMES, ownedThemes, themeById } from "./themes.js";
import { SHORTCUT_LEVEL } from "./shortcuts.js";

export interface BalePlayerContext {
  level?: number;
  isAdmin?: boolean;
  ownedThemeIds?: string[];
}

export interface BaleThemeResolution {
  allowed: boolean;
  reason?: string;
  themeId: string;
  themeName?: string;
  isAiPackTheme: boolean;
}

export function resolveBaleThemeAccess(
  themeId: string,
  player: BalePlayerContext = {}
): BaleThemeResolution {
  const normalized = (themeId || "").trim();
  const isAiPackTheme = normalized === "ai-pack" || normalized === "smart-pack";
  if (isAiPackTheme) {
    return { allowed: true, themeId: normalized, themeName: "تم هوشمند پک", isAiPackTheme: true };
  }

  const theme = themeById(normalized);
  if (!theme) {
    return {
      allowed: false,
      reason: "تم انتخاب‌شده پیدا نشد.",
      themeId: normalized,
      isAiPackTheme: false,
    };
  }

  const owned = new Set(player.ownedThemeIds || []);
  const isUnlocked = Boolean(theme.free || owned.has(theme.id));
  if (!isUnlocked) {
    return {
      allowed: false,
      reason: `این تم قفل است (${theme.name}). با /spin یا ارتقای سطح باز می‌شود.`,
      themeId: theme.id,
      themeName: theme.name,
      isAiPackTheme: false,
    };
  }

  return {
    allowed: true,
    themeId: theme.id,
    themeName: theme.name,
    isAiPackTheme: false,
  };
}

export function canUseBaleFreeColoring(player: BalePlayerContext = {}): boolean {
  if (player.isAdmin) return true;
  const level = typeof player.level === "number" ? player.level : 1;
  return level >= SHORTCUT_LEVEL;
}

export function buildBaleStatusSummary(player: BalePlayerContext = {}): string {
  const level = typeof player.level === "number" ? player.level : 1;
  const owned = ownedThemes(player.ownedThemeIds || []);
  const freeColorOpen = canUseBaleFreeColoring(player);
  return [
    `سطح شما: ${level}`,
    `تم‌های در دسترس: ${owned.length} از ${TOTAL_THEMES} (۴ تم رایگان + بازشونده با /spin)`,
    `رنگ‌آمیزی آزاد (HEX/عکس): ${freeColorOpen ? "فعال" : `قفل (نیاز به سطح ${SHORTCUT_LEVEL})`}`,
    `تم‌های هوشمند پک: همیشه باز`,
  ].join("\n");
}

export async function dispatchBaleStickerPackNotice(
  adapter: BaleBotAdapter,
  chatId: number | string,
  packTitle: string,
  jobId: string,
  fetchImpl: FetchLike = fetch
): Promise<void> {
  const text = [
    `درخواست انتشار پک «${packTitle}» در صف بله ثبت شد.`,
    `شناسهٔ کار: ${jobId}`,
    `وضعیت: در صف پس‌زمینه (سازگار با استیکرهای متحرک .tgs)`,
  ].join("\n");
  await adapter.sendMessage(chatId, text, fetchImpl);
}

export function extractBaleStickerCandidate(update: BaleUpdate): {
  chatId?: number | string;
  fileId?: string;
  fileName?: string;
  isAnimated: boolean;
} {
  const msg = update.message;
  if (!msg) return { isAnimated: false };
  const doc = msg.document;
  const sticker = msg.sticker;
  const isTgsDoc = Boolean(doc?.file_name && doc.file_name.toLowerCase().endsWith(".tgs"));
  const isAnimated = Boolean(sticker?.is_animated || isTgsDoc);
  return {
    chatId: msg.chat?.id,
    fileId: sticker?.file_id || doc?.file_id,
    fileName: doc?.file_name,
    isAnimated,
  };
}

export const BALE_CATALOG_COUNT = THEMES.length;
