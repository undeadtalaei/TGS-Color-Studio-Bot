import type {
  AnatomyRole,
  GlobalTemplate,
  GroupPackRecord,
  GroupSettings,
  PackProfile,
  TelegramBotCommand,
  TelegramInlineKeyboardButton,
  TelegramInlineKeyboardMarkup,
} from "./types.js";
import { escapeHtml } from "./telegram-api.js";

/**
 * Semantic Telegram Bot API Colored Glass Buttons:
 * - primary (blue): Core studio launch / primary CTA
 * - success (green): Instant creation / quick test / positive confirmation
 * - danger (red): Destructive actions (delete template)
 * - glass (omitted style): Transparent frosted glass for navigation, categories, back, secondary actions
 */
export function btnPrimary(
  text: string,
  action: Omit<TelegramInlineKeyboardButton, "text" | "style">
): TelegramInlineKeyboardButton {
  return { text, ...action, style: "primary" };
}

export function btnSuccess(
  text: string,
  action: Omit<TelegramInlineKeyboardButton, "text" | "style">
): TelegramInlineKeyboardButton {
  return { text, ...action, style: "success" };
}

export function btnDanger(
  text: string,
  action: Omit<TelegramInlineKeyboardButton, "text" | "style">
): TelegramInlineKeyboardButton {
  return { text, ...action, style: "danger" };
}

export function btnGlass(
  text: string,
  action: Omit<TelegramInlineKeyboardButton, "text" | "style">
): TelegramInlineKeyboardButton {
  return { text, ...action };
}

export const DEFAULT_BOT_COMMANDS: TelegramBotCommand[] = [
  { command: "start", description: "منوی اصلی و ورود به استودیو" },
  { command: "duck", description: "مرور گالری قالب‌های اردک (۵۵+ رنگ)" },
  { command: "templates", description: "لیست قالب‌های جهانی فعال" },
  { command: "help", description: "راهنمای سریع در ۳ گام" },
  { command: "myid", description: "نمایش شناسه عددی تلگرام" },
];

export const ADMIN_BOT_COMMANDS: TelegramBotCommand[] = [
  ...DEFAULT_BOT_COMMANDS,
  { command: "admin", description: "پنل مدیریت ادمین" },
  { command: "learn", description: "تحلیل و آموزش آناتومی یک پک به مغز ربات" },
  { command: "packs", description: "مدیریت پک‌های شناخته‌شده در مغز ربات" },
];

export const GROUP_BOT_COMMANDS: TelegramBotCommand[] = [
  { command: "c", description: "تغییر رنگ فوری استیکر (تم گروه، نام رنگ یا #HEX)" },
  { command: "r", description: "رنگ‌آمیزی تصادفی استیکر (ریپلای روی استیکر)" },
  { command: "pack", description: "اطلاعات پک و ورود به استودیو" },
  { command: "grouppack", description: "مشاهده و افزودن پک مشترک گروه" },
  { command: "addtogroup", description: "افزودن استیکر به پک گروه (ادمین)" },
  { command: "settheme", description: "تنظیم رنگ پیش‌فرض گروه (ادمین)" },
  { command: "gsettings", description: "پنل تنظیمات ربات در گروه (ادمین)" },
  { command: "duck", description: "گالری ۵۵+ قالب آماده اردک" },
  { command: "help", description: "راهنمای سریع استفاده در گروه" },
];

/** In Telegram groups/supergroups, web_app buttons are rejected (BUTTON_TYPE_INVALID); always use url there. */
export function studioAction(
  url: string,
  isGroup: boolean
): Omit<TelegramInlineKeyboardButton, "text" | "style"> {
  return isGroup ? { url } : { web_app: { url } };
}

export const QUICK_RECOLOR_PRESETS: Array<{
  key: string;
  label: string;
  matchIds: string[];
  matchKeywords: string[];
  fallback: GlobalTemplate;
}> = [
  {
    key: "obsidian",
    label: "🖤 آبسیدین طلایی",
    matchIds: ["cpt_global_duck_v10_obsidian_gold"],
    matchKeywords: ["آبسیدین"],
    fallback: {
      id: "quick_obsidian",
      name: "اردک آبسیدین طلایی",
      shortLabel: "آبسیدین",
      group: "🦆 اردک (Utya Duck)",
      description: "آبسیدین مشکی با دورخط طلای ۲۴ عیار",
      mode: "exact",
      defaultTolerance: 3,
      mappings: [
        { id: "q1", source: "#FFD527", target: "#171412", tolerance: 3, enabled: true },
        { id: "q2", source: "#FA9016", target: "#D4A138", tolerance: 3, enabled: true },
        { id: "q3", source: "#FCEE21", target: "#9A7730", tolerance: 3, enabled: true },
        { id: "q4", source: "#FF5D1F", target: "#F5C443", tolerance: 3, enabled: true },
        { id: "q5", source: "#CF3502", target: "#9A6B11", tolerance: 3, enabled: true },
        { id: "q6", source: "#FFB484", target: "#FFF6C4", tolerance: 3, enabled: true },
        { id: "q7", source: "#7D0909", target: "#2E1B06", tolerance: 3, enabled: true },
      ],
      palette: ["#171412", "#D4A138", "#F5C443", "#FFF6C4"],
      isGlobal: true,
      createdAt: 0,
    },
  },
  {
    key: "chrome",
    label: "🪞 کروم",
    matchIds: ["cpt_global_duck_v10_iridescent_chrome"],
    matchKeywords: ["کروم"],
    fallback: {
      id: "quick_chrome",
      name: "اردک کروم هفت‌رنگ",
      shortLabel: "کروم",
      group: "🦆 اردک (Utya Duck)",
      description: "کروم آینه‌ای با دورخط نیلی و نوک هولوگرام",
      mode: "exact",
      defaultTolerance: 3,
      mappings: [
        { id: "c1", source: "#FFD527", target: "#CFD9E8", tolerance: 3, enabled: true },
        { id: "c2", source: "#FA9016", target: "#463E6B", tolerance: 3, enabled: true },
        { id: "c3", source: "#FCEE21", target: "#E8FFFE", tolerance: 3, enabled: true },
        { id: "c4", source: "#FF5D1F", target: "#C89BFF", tolerance: 3, enabled: true },
        { id: "c5", source: "#CF3502", target: "#5B3782", tolerance: 3, enabled: true },
        { id: "c6", source: "#FFB484", target: "#FFF0FB", tolerance: 3, enabled: true },
        { id: "c7", source: "#7D0909", target: "#1E1736", tolerance: 3, enabled: true },
      ],
      palette: ["#463E6B", "#CFD9E8", "#C89BFF", "#E8FFFE"],
      isGlobal: true,
      createdAt: 0,
    },
  },
  {
    key: "white",
    label: "🤍 سفید",
    matchIds: ["cpt_global_duck_my7spleb_cbk79l", "cpt_global_duck_v10_pearl_white"],
    matchKeywords: ["سفید", "مرواریدی"],
    fallback: {
      id: "quick_white",
      name: "اردک سفید",
      shortLabel: "سفید",
      group: "🦆 اردک (Utya Duck)",
      description: "اردک سفید شفاف",
      mode: "exact",
      defaultTolerance: 3,
      mappings: [
        { id: "w1", source: "#FFD527", target: "#FFFFFF", tolerance: 3, enabled: true },
        { id: "w2", source: "#FA9016", target: "#CCCCCC", tolerance: 3, enabled: true },
        { id: "w3", source: "#FCEE21", target: "#FFFFFF", tolerance: 3, enabled: true },
      ],
      palette: ["#CCCCCC", "#F1F5F9", "#FFFFFF"],
      isGlobal: true,
      createdAt: 0,
    },
  },
  {
    key: "lime",
    label: "💚 نئون لایم",
    matchIds: ["cpt_global_duck_v10_cyber_neon_lime"],
    matchKeywords: ["نئون لایم", "لایم"],
    fallback: {
      id: "quick_lime",
      name: "اردک نئون لایم",
      shortLabel: "نئون لایم",
      group: "🦆 اردک (Utya Duck)",
      description: "تمام نئون لایم سایبری",
      mode: "exact",
      defaultTolerance: 3,
      mappings: [
        { id: "l1", source: "#FFD527", target: "#A3E635", tolerance: 3, enabled: true },
        { id: "l2", source: "#FA9016", target: "#3F6212", tolerance: 3, enabled: true },
        { id: "l3", source: "#FCEE21", target: "#ECFCCB", tolerance: 3, enabled: true },
        { id: "l4", source: "#FF5D1F", target: "#84CC16", tolerance: 3, enabled: true },
        { id: "l5", source: "#CF3502", target: "#365314", tolerance: 3, enabled: true },
        { id: "l6", source: "#FFB484", target: "#D9F99D", tolerance: 3, enabled: true },
        { id: "l7", source: "#7D0909", target: "#1A2E05", tolerance: 3, enabled: true },
      ],
      palette: ["#3F6212", "#84CC16", "#A3E635", "#ECFCCB"],
      isGlobal: true,
      createdAt: 0,
    },
  },
  {
    key: "cyber",
    label: "⚡ سایبرپانک",
    matchIds: ["cpt_global_duck_col50_44_cyberpunk_2077"],
    matchKeywords: ["سایبرپانک"],
    fallback: {
      id: "quick_cyber",
      name: "اردک سایبرپانک",
      shortLabel: "سایبرپانک",
      group: "🦆 اردک (Utya Duck)",
      description: "زرد نئون سایبرپانک با نوک سرخابی برقی",
      mode: "exact",
      defaultTolerance: 3,
      mappings: [
        { id: "y1", source: "#FFD527", target: "#FCEE09", tolerance: 3, enabled: true },
        { id: "y2", source: "#FA9016", target: "#581C87", tolerance: 3, enabled: true },
        { id: "y3", source: "#FCEE21", target: "#FEF9C3", tolerance: 3, enabled: true },
        { id: "y4", source: "#FF5D1F", target: "#FF007F", tolerance: 3, enabled: true },
        { id: "y5", source: "#CF3502", target: "#831843", tolerance: 3, enabled: true },
        { id: "y6", source: "#FFB484", target: "#FBCFE8", tolerance: 3, enabled: true },
        { id: "y7", source: "#7D0909", target: "#3B0764", tolerance: 3, enabled: true },
      ],
      palette: ["#581C87", "#FF007F", "#FCEE09", "#FEF9C3"],
      isGlobal: true,
      createdAt: 0,
    },
  },
];

export type GalleryCategory = "all" | "metal" | "neon" | "cool" | "warm";

const GALLERY_CATS: Array<{ id: GalleryCategory; label: string }> = [
  { id: "all", label: "همه" },
  { id: "metal", label: "متالیک" },
  { id: "neon", label: "نئون و خاص" },
  { id: "cool", label: "آبی و سبز" },
  { id: "warm", label: "گرم و پاستل" },
];

export function filterTemplatesByCategory(
  templates: GlobalTemplate[],
  cat: GalleryCategory
): GlobalTemplate[] {
  if (cat === "all") return templates;
  return templates.filter((t) => {
    const hay = `${t.id} ${t.name} ${t.description}`.toLowerCase();
    if (cat === "metal") {
      return /(chrome|pearl|obsidian|gold|titanium|silver|bronze|graphite|champagne|rose_gold|platinum|کروم|مروارید|آبسیدین|طلا|تیتانیوم|نقره|برنز|گرافیت|سفید|شبح)/.test(hay);
    }
    if (cat === "neon") {
      return /(neon|cyber|vapor|joker|matrix|lava|aurora|ultra|magenta|mecha|نئون|سایبر|ویپر|جوکر|ماتریکس|آتشفشان|شفق|فرابنفش|سرخابی|رباتیک)/.test(hay);
    }
    if (cat === "cool") {
      return /(blue|ice|teal|navy|sapphire|emerald|matcha|mint|olive|jade|forest|sage|violet|lavender|indigo|آبی|یخی|فیروزه|سرمه|یاقوت|زمرد|ماچا|نعنا|زیتون|یشمی|جنگلی|بنفش|یاسی|کهکشانی)/.test(hay);
    }
    return /(sakura|coral|burgundy|strawberry|watermelon|peach|terracotta|chocolate|caramel|amber|sand|cream|orchid|taro|plum|ساکورا|مرجانی|زرشکی|توت|هندوانه|هلو|تراکوتا|شکلات|کارامل|کهربا|شنی|کرم|ارکیده|تارو|آلویی)/.test(hay);
  });
}

export function buildHomeScreen(params: {
  launchUrl: string;
  duckUrl: string;
  templateCount: number;
  isAdmin: boolean;
}): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const countBadge = params.templateCount > 0 ? `${params.templateCount}` : "۵۵+";
  const text = [
    "✨ <b>TGS Color Studio</b>",
    "<i>استودیو حرفه‌ای رنگ‌آمیزی استیکر و ایموجی متحرک (.tgs)</i>",
    "",
    "• هر <b>استیکر متحرک</b> یا <b>لینک پک</b> را همین‌جا بفرست تا یا <b>فوری داخل چت</b> رنگش کنم، یا کل پک را یکجا توی استودیو بسازم.",
    `• کتابخانه زنده: <b>${countBadge} قالب آماده</b> + موتور OKLCH هم‌خانواده`,
  ].join("\n");

  const rows: TelegramInlineKeyboardButton[][] = [
    [btnPrimary("🎨 باز کردن استودیو", { web_app: { url: params.launchUrl } })],
    [btnSuccess("🦆 تست سریع با پک اردک (UtyaDuck)", { web_app: { url: params.duckUrl } })],
    [
      btnGlass(`🗂️ گالری قالب‌ها (${countBadge})`, { callback_data: "nav:ducks:all:0" }),
      btnGlass("📦 پک‌های محبوب", { callback_data: "nav:packs" }),
    ],
    [
      btnGlass("🔎 اشتراک Inline", { switch_inline_query: "" }),
      btnGlass("❓ راهنمای سریع", { callback_data: "nav:help" }),
    ],
  ];

  if (params.isAdmin) {
    rows.push([btnGlass("👑 پنل مدیریت ادمین", { callback_data: "nav:admin" })]);
  }

  return { text, replyMarkup: { inline_keyboard: rows } };
}

export function buildHelpScreen(launchUrl: string): {
  text: string;
  replyMarkup: TelegramInlineKeyboardMarkup;
} {
  const text = [
    "❓ <b>راهنمای سریع TGS Color Studio</b>",
    "",
    "<b>۱. تغییر رنگ فوری داخل همین چت</b>",
    "هر استیکر متحرکی را فوروارد کن ➔ روی یکی از دکمه‌های رنگ فوری (مثل آبسیدین، کروم یا تصادفی) بزن تا در ۲ ثانیه استیکر رنگ‌شده را بفرستم.",
    "",
    "<b>۲. ساخت پک کامل در استودیو</b>",
    "لینک پک (<code>t.me/addstickers/...</code>) را بفرست یا از استودیو با موتور <b>🧬 هم‌خانواده IP</b> کل پک را با یک کلیک رنگ‌آمیزی و مستقیم در تلگرام منتشر کن.",
    "",
    "<b>۳. اشتراک در گروه‌ها (Inline)</b>",
    "در هر چتی نام ربات را تایپ کن (مثلاً <code>@Bot آبسیدین</code>) تا کارت آماده قالب یا پک را بفرستی.",
  ].join("\n");

  return {
    text,
    replyMarkup: {
      inline_keyboard: [
        [btnPrimary("🎨 ورود به استودیو", { web_app: { url: launchUrl } })],
        [btnGlass("↩️ بازگشت به منوی اصلی", { callback_data: "nav:home" })],
      ],
    },
  };
}

export function buildQuickPacksScreen(
  buildPackUrl: (setName: string) => string,
  launchUrl: string
): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const packs = [
    { name: "UtyaDuck", label: "🦆 اردک معروف (UtyaDuck)" },
    { name: "TgDuck", label: "🐤 اردک تلگرام (TgDuck)" },
    { name: "AnimatedEmojies", label: "✨ ایموجی‌های متحرک" },
    { name: "PepeAnimated", label: "🐸 پپه متحرک" },
  ];

  const text = [
    "📦 <b>پک‌های محبوب برای شروع سریع</b>",
    "",
    "یکی از پک‌های زیر را انتخاب کن تا مستقیم در استودیو بارگذاری شود، یا لینک هر پک دلخواهی را همین‌جا در چت بفرست:",
  ].join("\n");

  const rows: TelegramInlineKeyboardButton[][] = [
    [btnSuccess(packs[0].label, { web_app: { url: buildPackUrl(packs[0].name) } })],
    [
      btnGlass(packs[1].label, { web_app: { url: buildPackUrl(packs[1].name) } }),
      btnGlass(packs[2].label, { web_app: { url: buildPackUrl(packs[2].name) } }),
    ],
    [btnGlass(packs[3].label, { web_app: { url: buildPackUrl(packs[3].name) } })],
    [
      btnPrimary("🎨 باز کردن استودیو", { web_app: { url: launchUrl } }),
      btnGlass("↩️ منوی اصلی", { callback_data: "nav:home" }),
    ],
  ];

  return { text, replyMarkup: { inline_keyboard: rows } };
}

export function buildDuckGalleryScreen(params: {
  allTemplates: GlobalTemplate[];
  cat: GalleryCategory;
  page: number;
  duckUrl: string;
  isGroup?: boolean;
}): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const filtered = filterTemplatesByCategory(params.allTemplates, params.cat);
  const perPage = 8;
  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.max(0, Math.min(totalPages - 1, params.page));
  const slice = filtered.slice(safePage * perPage, (safePage + 1) * perPage);

  const catLabel = GALLERY_CATS.find((c) => c.id === params.cat)?.label || "همه";
  const text = [
    `🗂️ <b>گالری قالب‌های جهانی (${filtered.length} قالب)</b>`,
    `دسته: <b>${escapeHtml(catLabel)}</b> • صفحه <b>${safePage + 1}</b> از <b>${totalPages}</b>`,
    "",
    "روی هر قالب بزن تا فرمول رنگ‌ها و دکمه اعمال مستقیمش را ببینی:",
  ].join("\n");

  const rows: TelegramInlineKeyboardButton[][] = [];

  // Category filter row (compact transparent glass pills, active marked with •)
  rows.push(
    GALLERY_CATS.slice(0, 3).map((c) =>
      btnGlass(c.id === params.cat ? `• ${c.label}` : c.label, {
        callback_data: `nav:ducks:${c.id}:0`,
      })
    )
  );
  rows.push(
    GALLERY_CATS.slice(3).map((c) =>
      btnGlass(c.id === params.cat ? `• ${c.label}` : c.label, {
        callback_data: `nav:ducks:${c.id}:0`,
      })
    )
  );

  // 2-column template buttons (use global index so callback_data stays tiny & safe under 64 bytes)
  for (let i = 0; i < slice.length; i += 2) {
    const pair = slice.slice(i, i + 2);
    rows.push(
      pair.map((t) => {
        const globalIdx = params.allTemplates.findIndex((x) => x.id === t.id);
        const label = (t.shortLabel || t.name.replace(/^اردک\s*/u, "")).slice(0, 18);
        return btnGlass(`🎨 ${label}`, {
          callback_data: `nav:tpl:${globalIdx}:${params.cat}:${safePage}`,
        });
      })
    );
  }

  // Pagination row
  if (totalPages > 1) {
    const navRow: TelegramInlineKeyboardButton[] = [];
    if (safePage > 0) {
      navRow.push(btnGlass("◀️ قبلی", { callback_data: `nav:ducks:${params.cat}:${safePage - 1}` }));
    }
    navRow.push(btnGlass(`${safePage + 1} / ${totalPages}`, { callback_data: "nav:noop" }));
    if (safePage < totalPages - 1) {
      navRow.push(btnGlass("بعدی ▶️", { callback_data: `nav:ducks:${params.cat}:${safePage + 1}` }));
    }
    rows.push(navRow);
  }

  const isGroup = Boolean(params.isGroup);
  rows.push([
    btnPrimary("🦆 باز کردن در استودیو", studioAction(params.duckUrl, isGroup)),
    isGroup
      ? btnGlass("✖️ بستن", { callback_data: "nav:close" })
      : btnGlass("↩️ منوی اصلی", { callback_data: "nav:home" }),
  ]);

  return { text, replyMarkup: { inline_keyboard: rows } };
}

export function buildTemplateDetailScreen(params: {
  template: GlobalTemplate;
  duckUrl: string;
  backCat: GalleryCategory;
  backPage: number;
  isGroup?: boolean;
}): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const t = params.template;
  const pc = t.previewColors;
  const lines = [
    `🎨 <b>${escapeHtml(t.name)}</b>`,
    `<i>${escapeHtml(t.description || t.group)}</i>`,
    "",
  ];
  if (pc) {
    lines.push(
      `• بدنه: <code>${escapeHtml(pc.body)}</code>`,
      `• دورخط: <code>${escapeHtml(pc.stroke)}</code>`,
      `• هایلایت: <code>${escapeHtml(pc.highlight)}</code>`,
      `• نوک: <code>${escapeHtml(pc.beak)}</code>`
    );
  } else if (t.mappings.length > 0) {
    for (const m of t.mappings.slice(0, 5)) {
      lines.push(`• <code>${escapeHtml(m.source)}</code> ➔ <code>${escapeHtml(m.target)}</code>`);
    }
  }
  lines.push("", "برای اعمال روی کل پک اردک، استودیو را باز کن یا یک استیکر اردک همین‌جا بفرست:");

  return {
    text: lines.join("\n"),
    replyMarkup: {
      inline_keyboard: [
        [btnPrimary("🎨 اعمال روی پک اردک در استودیو", studioAction(params.duckUrl, Boolean(params.isGroup)))],
        [
          btnGlass("📤 اشتراک این تم", { switch_inline_query: t.shortLabel || t.name }),
          btnGlass("↩️ برگشت به گالری", { callback_data: `nav:ducks:${params.backCat}:${params.backPage}` }),
        ],
      ],
    },
  };
}

export function buildStickerActionKeyboard(params: {
  primaryLabel: string;
  primaryUrl: string;
  hasInstantRecolor: boolean;
  isDuckPack?: boolean;
  packQuickButtons?: Array<{ label: string; callbackData: string }>;
  adminLearnSetName?: string;
}): TelegramInlineKeyboardMarkup {
  const rows: TelegramInlineKeyboardButton[][] = [
    [btnPrimary(params.primaryLabel, { web_app: { url: params.primaryUrl } })],
  ];

  if (params.hasInstantRecolor) {
    const customBtns = params.packQuickButtons || [];
    if (customBtns.length > 0) {
      const top = customBtns.slice(0, 5).map((b) => btnGlass(b.label, { callback_data: b.callbackData }));
      top.push(btnSuccess("🎲 تصادفی", { callback_data: "rc:random" }));
      for (let i = 0; i < top.length; i += 3) {
        rows.push(top.slice(i, i + 3));
      }
    } else if (params.isDuckPack) {
      rows.push([
        btnGlass("🖤 آبسیدین", { callback_data: "rc:obsidian" }),
        btnGlass("🪞 کروم", { callback_data: "rc:chrome" }),
        btnGlass("🤍 سفید", { callback_data: "rc:white" }),
      ]);
      rows.push([
        btnGlass("💚 نئون لایم", { callback_data: "rc:lime" }),
        btnGlass("⚡ سایبرپانک", { callback_data: "rc:cyber" }),
        btnSuccess("🎲 تصادفی", { callback_data: "rc:random" }),
      ]);
    } else {
      // Unlearned / non-duck pack without specialized templates yet: never leak Duck presets onto it!
      rows.push([btnSuccess("🎲 رنگ‌آمیزی تصادفی طبیعی", { callback_data: "rc:random" })]);
    }
  }

  if (params.adminLearnSetName) {
    rows.push([
      btnSuccess("🧠 تحلیل و ساخت قالب تخصصی این پک (ادمین)", {
        callback_data: `lrn:go:${params.adminLearnSetName}`.slice(0, 64),
      }),
    ]);
  }
  rows.push([
    btnGlass("🗂️ گالری قالب‌ها", { callback_data: "nav:ducks:all:0" }),
    btnGlass("🏠 منوی اصلی", { callback_data: "nav:home" }),
  ]);

  return { inline_keyboard: rows };
}

export function buildRecoloredStickerKeyboard(
  studioUrl: string,
  isGroup = false
): TelegramInlineKeyboardMarkup {
  if (isGroup) {
    return {
      inline_keyboard: [
        [
          btnSuccess("🎲 رندوم بعدی", { callback_data: "rc:random" }),
          btnPrimary("🎨 استودیو", { url: studioUrl }),
        ],
      ],
    };
  }
  return {
    inline_keyboard: [
      [
        btnSuccess("🎲 رنگ تصادفی دیگر", { callback_data: "rc:random" }),
        btnPrimary("🎨 ویرایش در استودیو", { web_app: { url: studioUrl } }),
      ],
    ],
  };
}

export function buildGroupWelcomeScreen(studioUrl: string): {
  text: string;
  replyMarkup: TelegramInlineKeyboardMarkup;
} {
  const text = [
    "✨ <b>TGS Color Studio به گروه اضافه شد!</b>",
    "<i>حالت ضداسپم فعال است — فقط روی دستورات صریح پاسخ می‌دهم.</i>",
    "",
    "<b>دستورات کاربردی اعضا (با Reply روی استیکر متحرک .tgs):</b>",
    "• <code>/c آبسیدین</code> یا <code>/c #FF2E63</code> — تغییر رنگ فوری",
    "• <code>/r</code> — تولید نسخه تصادفی هماهنگ",
    "• <code>/pack</code> و <code>/grouppack</code> — بررسی پک و پک مشترک گروه",
    "",
    "<b>امکانات ادمین‌های گروه:</b>",
    "• <code>/settheme آبسیدین</code> — تعیین تم اختصاصی گروه",
    "• <code>/addtogroup</code> — ساخت پک استیکر مشترک گروه",
    "• <code>/gsettings</code> — پنل تنظیمات و ضداسپم",
  ].join("\n");

  return {
    text,
    replyMarkup: {
      inline_keyboard: [
        [
          btnPrimary("🎨 باز کردن استودیو", { url: studioUrl }),
          btnGlass("🗂️ گالری قالب‌ها", { callback_data: "nav:ducks:all:0" }),
        ],
        [
          btnGlass("⚙️ تنظیمات گروه (ادمین)", { callback_data: "gs:open" }),
          btnGlass("✖️ بستن", { callback_data: "nav:close" }),
        ],
      ],
    },
  };
}

export function buildGroupHelpScreen(studioUrl: string): {
  text: string;
  replyMarkup: TelegramInlineKeyboardMarkup;
} {
  const text = [
    "🎨 <b>راهنمای استفاده از TGS Color Studio در گروه</b>",
    "",
    "روی هر <b>استیکر متحرک (.tgs)</b> ریپلای کن و یکی از این‌ها را بفرست:",
    "• <code>/c</code> — اعمال تم پیش‌فرض گروه (یا باز کردن انتخابگر رنگ)",
    "• <code>/c آبسیدین</code> یا <code>/c سایبرپانک</code> — اعمال یکی از ۵۵ قالب",
    "• <code>/c #FF2E63</code> — تغییر رنگ با کد Hex دلخواه",
    "• <code>/r</code> — رنگ‌آمیزی تصادفی فوری",
    "• <code>/pack</code> و <code>/grouppack</code> — پک استیکر و پک مشترک گروه",
    "",
    "<b>مخصوص ادمین‌های گروه:</b>",
    "• <code>/settheme آبسیدین</code> (یا <code>/settheme off</code>) — رنگ سازمانی گروه",
    "• <code>/addtogroup</code> — افزودن استیکر به پک مشترک گروه",
    "• <code>/gsettings</code> — پنل تنظیمات گروه",
  ].join("\n");

  return {
    text,
    replyMarkup: {
      inline_keyboard: [
        [
          btnPrimary("🎨 باز کردن استودیو", { url: studioUrl }),
          btnGlass("🗂️ گالری قالب‌ها", { callback_data: "nav:ducks:all:0" }),
        ],
        [
          btnGlass("⚙️ تنظیمات گروه", { callback_data: "gs:open" }),
          btnGlass("✖️ بستن", { callback_data: "nav:close" }),
        ],
      ],
    },
  };
}

export function buildGroupSettingsScreen(
  settings: GroupSettings,
  studioUrl: string
): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const themeText = settings.defaultTheme
    ? `<b>${escapeHtml(settings.defaultTheme.label)}</b>`
    : "تنظیم‌نشده (منوی سریع)";
  const packText = settings.groupPack
    ? `<b>${escapeHtml(settings.groupPack.title)}</b> (${settings.groupPack.count} استیکر)`
    : "هنوز ساخته نشده (روی استیکر ریپلای کن: <code>/addtogroup</code>)";

  const text = [
    "⚙️ <b>تنظیمات گروه — TGS Color Studio</b>",
    "<i>فقط ادمین‌های گروه می‌توانند این تنظیمات را تغییر دهند.</i>",
    "",
    `• وضعیت ربات: <b>${settings.enabled ? "روشن ✓" : "خاموش ⛔️"}</b>`,
    `• سطح دسترسی: <b>${settings.adminsOnly ? "فقط ادمین‌ها 🛡" : "همه اعضا 👥"}</b>`,
    `• فاصله ضداسپم (Cooldown): <b>${settings.cooldownSec} ثانیه</b>`,
    `• تم اختصاصی گروه (<code>/c</code>): ${themeText}`,
    `• پک مشترک گروه: ${packText}`,
  ].join("\n");

  const cdOptions = [5, 8, 15, 30];
  const rows: TelegramInlineKeyboardButton[][] = [
    [
      settings.enabled
        ? btnSuccess("✅ ربات روشن است", { callback_data: "gs:toggle_on" })
        : btnDanger("⛔️ ربات خاموش است", { callback_data: "gs:toggle_on" }),
      btnGlass(settings.adminsOnly ? "🛡 فقط ادمین‌ها" : "👥 همه اعضا", {
        callback_data: "gs:toggle_admins",
      }),
    ],
    cdOptions.map((sec) =>
      btnGlass(settings.cooldownSec === sec ? `• ${sec}ث` : `${sec}ث`, {
        callback_data: `gs:cd:${sec}`,
      })
    ),
    [
      btnGlass(settings.defaultTheme?.query === "آبسیدین" ? "• 🖤 آبسیدین" : "🖤 آبسیدین", { callback_data: "gs:theme:obsidian" }),
      btnGlass(settings.defaultTheme?.query === "کروم" ? "• 🪞 کروم" : "🪞 کروم", { callback_data: "gs:theme:chrome" }),
      btnGlass(settings.defaultTheme?.query === "نئون لایم" ? "• 💚 لایم" : "💚 لایم", { callback_data: "gs:theme:lime" }),
      btnGlass("✖️ بدون تم", { callback_data: "gs:theme:clear" }),
    ],
  ];

  if (settings.groupPack?.url) {
    rows.push([
      btnPrimary(`➕ پک مشترک گروه (${settings.groupPack.count})`, { url: settings.groupPack.url }),
    ]);
  }

  rows.push([
    btnGlass("🎨 استودیو", { url: studioUrl }),
    btnGlass("✖️ بستن", { callback_data: "nav:close" }),
  ]);

  return { text, replyMarkup: { inline_keyboard: rows } };
}

export function buildGroupPackCard(
  pack: GroupPackRecord,
  studioUrl: string
): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const text = [
    `📦 <b>پک مشترک گروه: ${escapeHtml(pack.title)}</b>`,
    `تعداد استیکرهای ثبت‌شده: <b>${pack.count}</b> استیکر متحرک (.tgs)`,
    "",
    "ادمین‌ها می‌توانند با ریپلای <code>/addtogroup</code> روی هر استیکر رنگ‌شده جدید، آن را به همین پک اضافه کنند.",
  ].join("\n");

  return {
    text,
    replyMarkup: {
      inline_keyboard: [
        [btnSuccess(`➕ افزودن پک گروه (${pack.count})`, { url: pack.url })],
        [
          btnPrimary("🎨 ویرایش در استودیو", { url: studioUrl }),
          btnGlass("✖️ بستن", { callback_data: "nav:close" }),
        ],
      ],
    },
  };
}

export function buildGroupQuickPickerKeyboard(studioUrl: string): TelegramInlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        btnGlass("🖤 آبسیدین", { callback_data: "rc:obsidian" }),
        btnGlass("🪞 کروم", { callback_data: "rc:chrome" }),
        btnGlass("🤍 سفید", { callback_data: "rc:white" }),
      ],
      [
        btnGlass("💚 لایم", { callback_data: "rc:lime" }),
        btnGlass("⚡ سایبرپانک", { callback_data: "rc:cyber" }),
        btnSuccess("🎲 تصادفی", { callback_data: "rc:random" }),
      ],
      [
        btnPrimary("🎨 باز کردن در استودیو", { url: studioUrl }),
        btnGlass("✖️ بستن", { callback_data: "nav:close" }),
      ],
    ],
  };
}

export function buildAdminHomeScreen(params: {
  templateCount: number;
  profileCount?: number;
  hasGithubToken: boolean;
  launchUrl: string;
  botVersion: string;
}): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const pCount = params.profileCount ?? 1;
  const text = [
    "👑 <b>پنل مدیریت ادمین — TGS Color Studio</b>",
    "",
    `• نسخه ربات: <code>v${escapeHtml(params.botVersion)}</code>`,
    `• 🧠 پک‌های شناخته‌شده در مغز ربات: <b>${pCount}</b>`,
    `• 🎨 قالب‌های جهانی فعال: <b>${params.templateCount}</b>`,
    `• همگام‌سازی گیت‌هاب: <b>${params.hasGithubToken ? "متصل ✓" : "نیاز به GITHUB_TOKEN ⚠"}</b>`,
    "",
    "<b>آموزش پک جدید به ربات (آناتومی دقیق):</b>",
    "• بنویس <code>/learn لینک_یا_اسم_پک</code> یا روی هر استیکر متحرک ریپلای کن <code>/learn</code>",
    "• ربات تا ۶ استیکر پک را تحلیل می‌کند، اجزای ثابت (چشم، گونه، دهان) را جدا می‌کند و با تست زنده ذخیره می‌کند.",
  ].join("\n");

  return {
    text,
    replyMarkup: {
      inline_keyboard: [
        [btnPrimary("🎨 باز کردن استودیو (حالت ادمین)", { web_app: { url: params.launchUrl } })],
        [btnSuccess(`🧠 مغز آناتومی پک‌ها (${pCount})`, { callback_data: "lrn:list:0" })],
        [
          btnGlass(`📋 مدیریت قالب‌ها (${params.templateCount})`, { callback_data: "adm:list:0" }),
          btnGlass("🩺 وضعیت سلامت", { callback_data: "adm:health" }),
        ],
        [btnGlass("↩️ منوی اصلی", { callback_data: "nav:home" })],
      ],
    },
  };
}

export function buildAdminListScreen(
  templates: GlobalTemplate[],
  page: number
): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const perPage = 8;
  const totalPages = Math.max(1, Math.ceil(templates.length / perPage));
  const safePage = Math.max(0, Math.min(totalPages - 1, page));
  const slice = templates.slice(safePage * perPage, (safePage + 1) * perPage);

  if (templates.length === 0) {
    return {
      text: "📋 هنوز هیچ قالب جهانی ثبت نشده است.",
      replyMarkup: {
        inline_keyboard: [[btnGlass("↩️ بازگشت به پنل ادمین", { callback_data: "nav:admin" })]],
      },
    };
  }

  const text = [
    `📋 <b>مدیریت قالب‌های جهانی (${templates.length})</b>`,
    `صفحه <b>${safePage + 1}</b> از <b>${totalPages}</b> — برای حذف هر قالب روی آن بزن (با تأیید دو مرحله‌ای):`,
  ].join("\n");

  const rows: TelegramInlineKeyboardButton[][] = slice.map((t, localIdx) => {
    const absIdx = safePage * perPage + localIdx;
    return [btnGlass(`🗑 ${t.name}`, { callback_data: `adm:ask:${absIdx}:${safePage}` })];
  });

  if (totalPages > 1) {
    const navRow: TelegramInlineKeyboardButton[] = [];
    if (safePage > 0) navRow.push(btnGlass("◀️ قبلی", { callback_data: `adm:list:${safePage - 1}` }));
    navRow.push(btnGlass(`${safePage + 1} / ${totalPages}`, { callback_data: "nav:noop" }));
    if (safePage < totalPages - 1) navRow.push(btnGlass("بعدی ▶️", { callback_data: `adm:list:${safePage + 1}` }));
    rows.push(navRow);
  }

  rows.push([btnGlass("↩️ بازگشت به پنل ادمین", { callback_data: "nav:admin" })]);
  return { text, replyMarkup: { inline_keyboard: rows } };
}

export function buildAdminConfirmDeleteScreen(
  template: GlobalTemplate,
  backPage: number
): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const text = [
    "⚠️ <b>تأیید حذف قالب جهانی</b>",
    "",
    `آیا مطمئنی می‌خواهی قالب <b>${escapeHtml(template.name)}</b> را برای همه کاربران حذف کنی؟`,
    `شناسه: <code>${escapeHtml(template.id)}</code>`,
  ].join("\n");

  return {
    text,
    replyMarkup: {
      inline_keyboard: [
        [
          btnDanger("🗑 بله، حذف قطعی", { callback_data: `adm:del:${template.id}`.slice(0, 64) }),
          btnGlass("↩️ انصراف", { callback_data: `adm:list:${backPage}` }),
        ],
      ],
    },
  };
}

export const ANATOMY_ROLE_CYCLE: AnatomyRole[] = [
  "body",
  "stroke",
  "shadow",
  "highlight",
  "accent",
  "protected",
];

export const ANATOMY_ROLE_META: Record<AnatomyRole, { emoji: string; label: string }> = {
  body: { emoji: "🟢", label: "بدنه" },
  stroke: { emoji: "🔵", label: "دورخط" },
  shadow: { emoji: "🌑", label: "سایه" },
  highlight: { emoji: "🟡", label: "هایلایت" },
  accent: { emoji: "🟠", label: "اکسنت" },
  protected: { emoji: "🔒", label: "ثابت" },
};

export function buildPackLearnEditorScreen(
  profile: PackProfile,
  opts?: { manualMode?: boolean; hasVisionKey?: boolean; visionNote?: string }
): {
  text: string;
  replyMarkup: TelegramInlineKeyboardMarkup;
} {
  const manualMode = Boolean(opts?.manualMode);
  const counts: Record<AnatomyRole, number> = {
    body: 0,
    stroke: 0,
    shadow: 0,
    highlight: 0,
    accent: 0,
    protected: 0,
  };
  for (const p of profile.parts) counts[p.role] = (counts[p.role] || 0) + 1;

  const badge = profile.visionAnalyzed
    ? "👁 <b>تحلیل خودکار بینایی (AI Vision ✓)</b>"
    : "🧠 <b>تحلیل آناتومی پک</b>";

  const lines = [
    `${badge} — ${escapeHtml(profile.icon || "✨")} <b>${escapeHtml(profile.title)}</b>`,
    `📦 پک: <code>${escapeHtml(profile.setName)}</code> • نمونه: <b>${profile.sampleCount}</b> استیکر`,
  ];

  if (profile.visionSummary) {
    lines.push("", `💬 <i>${escapeHtml(profile.visionSummary)}</i>`);
  }
  if (opts?.visionNote) {
    lines.push("", `ℹ️ <i>${escapeHtml(opts.visionNote)}</i>`);
  }

  lines.push(
    "",
    `🟢 بدنه: ${counts.body} · 🔵 دورخط: ${counts.stroke} · 🌑 سایه: ${counts.shadow} · 🟡 هایلایت: ${counts.highlight} · 🟠 ${escapeHtml(profile.accentLabel || "اکسنت")}: ${counts.accent} · 🔒 ثابت: ${counts.protected}`,
    ""
  );

  profile.parts.slice(0, 10).forEach((p, idx) => {
    const meta = ANATOMY_ROLE_META[p.role] || ANATOMY_ROLE_META.protected;
    const partName = p.label ? `${meta.label} (${escapeHtml(p.label)})` : meta.label;
    lines.push(`${idx + 1}. ${meta.emoji} <b>${partName}</b> — <code>${escapeHtml(p.hex)}</code>`);
  });

  if (!manualMode) {
    lines.push(
      "",
      "<i>اگر خروجی تست طبیعی و تمیز است، فقط دکمه آبی زیر را بزن تا ۱۲ قالب تخصصی همین پک خودکار ساخته و منتشر شود:</i>"
    );
  } else {
    lines.push(
      "",
      "<i>حالت ویرایش دستی باز است — روی هر رنگ بزن تا نقشش عوض شود:</i>"
    );
  }

  const rows: TelegramInlineKeyboardButton[][] = [];

  if (!manualMode) {
    rows.push([
      btnPrimary("✨ عالیه — ذخیره + ساخت ۱۲ قالب تخصصی", { callback_data: "lrn:gen" }),
    ]);
    rows.push([
      btnSuccess("🧪 تست قرمز • آبی", { callback_data: "lrn:test:red_blue" }),
      btnGlass("🧪 تست آبسیدین", { callback_data: "lrn:test:obsidian" }),
      btnGlass("🧪 تست کروم", { callback_data: "lrn:test:chrome" }),
    ]);
    rows.push([
      btnGlass(profile.visionAnalyzed ? "👁 تحلیل مجدد با AI" : "👁 تحلیل هوشمند با AI", {
        callback_data: "lrn:vision",
      }),
      btnGlass("🛠 اصلاح دستی رنگ‌ها", { callback_data: "lrn:manual" }),
    ]);
  } else {
    const shown = profile.parts.slice(0, 10);
    for (let i = 0; i < shown.length; i += 2) {
      const pair = shown.slice(i, i + 2);
      rows.push(
        pair.map((p, offset) => {
          const idx = i + offset;
          const meta = ANATOMY_ROLE_META[p.role] || ANATOMY_ROLE_META.protected;
          return btnGlass(`${idx + 1}. ${meta.emoji} ${p.label || meta.label}`, {
            callback_data: `lrn:cyc:${idx}`,
          });
        })
      );
    }
    rows.push([
      btnGlass("🧪 تست قرمز • آبی", { callback_data: "lrn:test:red_blue" }),
      btnGlass(profile.preserveProps ? "🛡 حفظ اشیا: روشن" : "🛡 حفظ اشیا: خاموش", {
        callback_data: "lrn:props",
      }),
    ]);
    rows.push([
      btnPrimary("✨ ذخیره + ساخت ۱۲ قالب تخصصی", { callback_data: "lrn:gen" }),
      btnSuccess("💾 فقط ذخیره", { callback_data: "lrn:save" }),
    ]);
    rows.push([btnGlass("↩️ نمای ساده", { callback_data: "lrn:manual" })]);
  }

  rows.push([
    btnGlass("🧠 پک‌های یادگرفته‌شده", { callback_data: "lrn:list:0" }),
    btnGlass("↩️ پنل ادمین", { callback_data: "nav:admin" }),
  ]);

  return { text: lines.join("\n"), replyMarkup: { inline_keyboard: rows } };
}

export function buildAdminLearnedPacksScreen(
  profiles: PackProfile[],
  page: number
): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const perPage = 6;
  const totalPages = Math.max(1, Math.ceil(profiles.length / perPage));
  const safePage = Math.max(0, Math.min(totalPages - 1, page));
  const slice = profiles.slice(safePage * perPage, (safePage + 1) * perPage);

  const text = [
    `🧠 <b>مغز آناتومی پک‌های شناخته‌شده (${profiles.length} پک)</b>`,
    `صفحه <b>${safePage + 1}</b> از <b>${totalPages}</b>`,
    "",
    "هر پکی اینجا ثبت شود، ربات و وب‌اپ هر دو دقیقاً می‌دانند بدنه، دورخط، سایه و اجزای ثابتش چیستند و هنگام رنگ‌آمیزی کاملاً طبیعی درمی‌آید.",
    "",
    "<i>برای افزودن پک جدید:</i> <code>/learn لینک_یا_اسم_پک</code> یا ریپلای <code>/learn</code> روی یک استیکر.",
  ].join("\n");

  const rows: TelegramInlineKeyboardButton[][] = slice.map((p) => {
    const editableCount = p.parts.filter((x) => x.role !== "protected").length;
    const protCount = p.parts.filter((x) => x.role === "protected").length;
    return [
      btnGlass(`${p.icon || "✨"} ${p.setName} (${editableCount} رنگ / ${protCount} 🔒)`, {
        callback_data: `lrn:go:${p.setName}`.slice(0, 64),
      }),
      ...(p.setName.toLowerCase() !== "utyaduck"
        ? [btnDanger("🗑", { callback_data: `lrn:del:${p.id}`.slice(0, 64) })]
        : []),
    ];
  });

  if (totalPages > 1) {
    const nav: TelegramInlineKeyboardButton[] = [];
    if (safePage > 0) nav.push(btnGlass("◀️ قبلی", { callback_data: `lrn:list:${safePage - 1}` }));
    nav.push(btnGlass(`${safePage + 1} / ${totalPages}`, { callback_data: "nav:noop" }));
    if (safePage < totalPages - 1) nav.push(btnGlass("بعدی ▶️", { callback_data: `lrn:list:${safePage + 1}` }));
    rows.push(nav);
  }

  rows.push([btnGlass("↩️ بازگشت به پنل ادمین", { callback_data: "nav:admin" })]);
  return { text, replyMarkup: { inline_keyboard: rows } };
}
