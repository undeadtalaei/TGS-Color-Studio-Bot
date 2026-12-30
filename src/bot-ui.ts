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
import { PACK_SPECIALIZED_RECIPES, stripThemeCharacterPrefix } from "./tgs-analyzer.js";
import type { UserWorkspace } from "./user-store.js";

/**
 * Semantic Telegram Bot API Colored Glass Buttons:
 * - primary (blue): Core studio launch / primary CTA
 * - success (green): Instant creation / AI analysis / positive confirmation
 * - danger (red): Destructive actions (delete template)
 * - glass (omitted style): Transparent frosted glass for navigation, themes, back, secondary actions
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
  { command: "ai", description: "تغییر رنگ هوشمند با ۱۲ تم اختصاصی یا تحلیل AI" },
  { command: "generate", description: "ساخت سه تم با AI از توضیح متنی (ریپلای)" },
  { command: "assistant", description: "دستیار AI برای هدایت رنگ‌ها (ریپلای)" },
  { command: "studio", description: "کتابخانه تم‌ها و تاریخچه شخصی" },
  { command: "profile", description: "پروفایل و آمار فعالیت" },
  { command: "templates", description: "گالری تم‌های اختصاصی پک‌ها" },
  { command: "help", description: "راهنمای سریع کار با ربات" },
  { command: "myid", description: "نمایش شناسه عددی تلگرام" },
  { command: "fx", description: "منوی افکت‌های متحرک و وایب (ریپلای)" },
  { command: "rainbow", description: "استیکر رنگین‌کمون متحرک (ریپلای)" },
  { command: "disco", description: "استیکر دیسکو با پرش رنگ (ریپلای)" },
  { command: "vibe", description: "رنگ‌آمیزی از روی حس‌وحال، مثلاً /vibe غروب دریا" },
];

export const ADMIN_BOT_COMMANDS: TelegramBotCommand[] = [
  ...DEFAULT_BOT_COMMANDS,
  { command: "admin", description: "پنل مدیریت ادمین" },
  { command: "learn", description: "تحلیل آناتومی پک و ساخت ۱۲ تم اختصاصی" },
  { command: "packs", description: "مدیریت پک‌های شناخته‌شده در مغز AI" },
];

export const GROUP_BOT_COMMANDS: TelegramBotCommand[] = [
  { command: "ai", description: "انتخاب از ۱۲ تم اختصاصی یا تحلیل پک با AI (ریپلای)" },
  { command: "generate", description: "ساخت تم AI از توضیح متنی (ریپلای)" },
  { command: "assistant", description: "دستیار رنگ AI (ریپلای)" },
  { command: "studio", description: "ورود به فضای شخصی در پیوی" },
  { command: "profile", description: "آمار شخصی در پیوی" },
  { command: "c", description: "اعمال سریع تم گروه، نام تم یا #HEX (ریپلای)" },
  { command: "r", description: "تغییر رنگ تصادفی طبیعی روی نسخه اصلی (ریپلای)" },
  { command: "pack", description: "اطلاعات پک و ورود به استودیو" },
  { command: "grouppack", description: "مشاهده و افزودن پک مشترک گروه" },
  { command: "addtogroup", description: "افزودن استیکر به پک گروه (ادمین)" },
  { command: "settheme", description: "تنظیم تم پیش‌فرض گروه (ادمین)" },
  { command: "gsettings", description: "پنل تنظیمات گروه و دسترسی AI (ادمین)" },
  { command: "help", description: "راهنمای سریع در گروه" },
  { command: "fx", description: "منوی افکت‌های متحرک و وایب (ریپلای)" },
  { command: "rainbow", description: "استیکر رنگین‌کمون متحرک (ریپلای)" },
  { command: "disco", description: "استیکر دیسکو با پرش رنگ (ریپلای)" },
  { command: "vibe", description: "رنگ‌آمیزی از روی حس‌وحال، مثلاً /vibe غروب دریا" },
];

/** In Telegram groups/supergroups, web_app buttons are rejected (BUTTON_TYPE_INVALID); always use url there. */
export function studioAction(
  url: string,
  isGroup: boolean
): Omit<TelegramInlineKeyboardButton, "text" | "style"> {
  return isGroup ? { url } : { web_app: { url } };
}

export const THEME_EMOJI_BY_SLUG: Record<string, string> = {
  red_blue: "🔴",
  obsidian_gold: "🖤",
  iridescent_chrome: "🪞",
  pearl_coral: "🤍",
  cyber_lime: "💚",
  sakura_mint: "🌸",
  cobalt_gold: "🔷",
  galaxy_cyan: "🌌",
  gold_ruby: "👑",
  cyberpunk_pink: "⚡",
  matrix_green: "🟢",
  arctic_cobalt: "❄️",
};

export const QUICK_RECOLOR_PRESETS: Array<{
  key: string;
  recipeSlug: string;
  label: string;
  pureLabel: string;
  matchIds: string[];
  matchKeywords: string[];
  fallback: GlobalTemplate;
}> = [
  {
    key: "obsidian",
    recipeSlug: "obsidian_gold",
    label: "🖤 آبسیدین طلایی",
    pureLabel: "آبسیدین طلایی",
    matchIds: ["cpt_pack_utyaduck_obsidian_gold"],
    matchKeywords: ["آبسیدین طلایی", "آبسیدین"],
    fallback: {
      id: "quick_obsidian",
      name: "آبسیدین طلایی",
      shortLabel: "آبسیدین طلایی",
      group: "🎨 ۱۲ تم اختصاصی AI",
      description: "مشکی آبسیدین با دورخط و اکسنت طلای ۲۴ عیار",
      mode: "palette",
      defaultTolerance: 4,
      previewColors: {
        body: "#171412",
        stroke: "#D4A138",
        highlight: "#9A7730",
        beak: "#F5C443",
        beakStroke: "#9A6B11",
        beakHighlight: "#FFF6C4",
        mouth: "#2B1014",
      },
      mappings: [],
      palette: ["#171412", "#D4A138", "#F5C443", "#FFF6C4"],
      isGlobal: true,
      createdAt: 0,
    },
  },
  {
    key: "chrome",
    recipeSlug: "iridescent_chrome",
    label: "🪞 کروم یاسی",
    pureLabel: "کروم یاسی",
    matchIds: ["cpt_pack_utyaduck_iridescent_chrome"],
    matchKeywords: ["کروم یاسی", "کروم"],
    fallback: {
      id: "quick_chrome",
      name: "کروم یاسی",
      shortLabel: "کروم یاسی",
      group: "🎨 ۱۲ تم اختصاصی AI",
      description: "کروم آینه‌ای با دورخط نیلی و اکسنت یاسی هولوگرام",
      mode: "palette",
      defaultTolerance: 4,
      previewColors: {
        body: "#CFD9E8",
        stroke: "#463E6B",
        highlight: "#E8FFFE",
        beak: "#C89BFF",
        beakStroke: "#5B3782",
        beakHighlight: "#FFF0FB",
        mouth: "#2B1014",
      },
      mappings: [],
      palette: ["#463E6B", "#CFD9E8", "#C89BFF", "#E8FFFE"],
      isGlobal: true,
      createdAt: 0,
    },
  },
  {
    key: "white",
    recipeSlug: "pearl_coral",
    label: "🤍 مرواریدی",
    pureLabel: "مرواریدی",
    matchIds: ["cpt_pack_utyaduck_pearl_coral"],
    matchKeywords: ["مرواریدی", "سفید"],
    fallback: {
      id: "quick_white",
      name: "مرواریدی",
      shortLabel: "مرواریدی",
      group: "🎨 ۱۲ تم اختصاصی AI",
      description: "سفید مرواریدی خالص با اکسنت مرجانی زنده",
      mode: "palette",
      defaultTolerance: 4,
      previewColors: {
        body: "#F4F7FA",
        stroke: "#94A3B8",
        highlight: "#FFFFFF",
        beak: "#FF5D1F",
        beakStroke: "#C23608",
        beakHighlight: "#FFB484",
        mouth: "#2B1014",
      },
      mappings: [],
      palette: ["#94A3B8", "#F4F7FA", "#FFFFFF"],
      isGlobal: true,
      createdAt: 0,
    },
  },
  {
    key: "lime",
    recipeSlug: "cyber_lime",
    label: "💚 نئون لایم",
    pureLabel: "نئون لایم",
    matchIds: ["cpt_pack_utyaduck_cyber_lime"],
    matchKeywords: ["نئون لایم", "لایم"],
    fallback: {
      id: "quick_lime",
      name: "نئون لایم",
      shortLabel: "نئون لایم",
      group: "🎨 ۱۲ تم اختصاصی AI",
      description: "سبز نئون لایم سایبری با کنتراست تمیز",
      mode: "palette",
      defaultTolerance: 4,
      previewColors: {
        body: "#A3E635",
        stroke: "#3F6212",
        highlight: "#ECFCCB",
        beak: "#22C55E",
        beakStroke: "#14532D",
        beakHighlight: "#BBF7D0",
        mouth: "#2B1014",
      },
      mappings: [],
      palette: ["#3F6212", "#22C55E", "#A3E635", "#ECFCCB"],
      isGlobal: true,
      createdAt: 0,
    },
  },
  {
    key: "cyber",
    recipeSlug: "cyberpunk_pink",
    label: "⚡ سایبرپانک",
    pureLabel: "سایبرپانک",
    matchIds: ["cpt_pack_utyaduck_cyberpunk_pink"],
    matchKeywords: ["سایبرپانک"],
    fallback: {
      id: "quick_cyber",
      name: "سایبرپانک",
      shortLabel: "سایبرپانک",
      group: "🎨 ۱۲ تم اختصاصی AI",
      description: "زرد نئون سایبرپانک با اکسنت سرخابی برقی",
      mode: "palette",
      defaultTolerance: 4,
      previewColors: {
        body: "#FCEE09",
        stroke: "#581C87",
        highlight: "#FEF9C3",
        beak: "#FF007F",
        beakStroke: "#831843",
        beakHighlight: "#FBCFE8",
        mouth: "#2B1014",
      },
      mappings: [],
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
  { id: "cool", label: "سرد" },
  { id: "warm", label: "گرم" },
];

export function filterTemplatesByCategory(
  templates: GlobalTemplate[],
  cat: GalleryCategory
): GlobalTemplate[] {
  if (cat === "all") return templates;
  return templates.filter((t) => {
    const hay = `${t.id} ${t.name} ${t.shortLabel || ""} ${t.description}`.toLowerCase();
    if (cat === "metal") {
      return /(chrome|pearl|obsidian|gold|titanium|silver|bronze|graphite|کروم|مروارید|آبسیدین|طلا|سفید)/.test(hay);
    }
    if (cat === "neon") {
      return /(neon|cyber|matrix|lime|galaxy|نئون|سایبر|ماتریکس|لایم|کهکشانی)/.test(hay);
    }
    if (cat === "cool") {
      return /(blue|ice|cobalt|arctic|cyan|mint|آبی|یخی|کبالت|قطبی|سیان|نعنا)/.test(hay);
    }
    return /(sakura|coral|red|ruby|gold|ساکورا|مرجانی|قرمز|یاقوتی|طلایی)/.test(hay);
  });
}

export function buildHomeScreen(params: {
  launchUrl: string;
  duckUrl: string;
  templateCount: number;
  profileCount?: number;
  isAdmin: boolean;
}): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const packBadge = params.profileCount && params.profileCount > 0 ? params.profileCount : 2;
  const tplBadge = params.templateCount > 0 ? params.templateCount : 24;
  const text = [
    "✨ <b>TGS Color Studio</b>",
    "<i>استودیو هوشمند رنگ‌آمیزی استیکر متحرک (.tgs) با آناتومی AI</i>",
    "",
    "• هر <b>استیکر متحرک</b> یا <b>لینک پک</b> را بفرست تا با ۱۲ تم اختصاصی همان کرکتر رنگش کنم.",
    `• 🧠 پک‌های شناخته‌شده: <b>${packBadge}</b>  ·  🎨 تم‌های اختصاصی: <b>${tplBadge}</b>`,
    "• <code>/generate غروب آرام</code> سه پیشنهاد تم AI می‌سازد؛ با <code>/assistant</code> هم رنگ‌ها را دقیق‌تر هدایت کن.",
    "• <code>/studio</code> کتابخانه شخصی و <code>/profile</code> آمار فعالیت را باز می‌کند.",
    "• خروجی‌ها دکمه مقایسه نسخه اصلی و نتیجه دارند.",
    "• روی هر استیکر (حتی رنگ‌شده!) ریپلای کن <code>/ai</code> تا همیشه از روی <b>نسخه اصلی</b> رنگ شود.",
  ].join("\n");

  const rows: TelegramInlineKeyboardButton[][] = [
    [btnPrimary("🎨 باز کردن استودیو", { web_app: { url: params.launchUrl } })],
    [btnSuccess("🦆 تست سریع با پک اردک (UtyaDuck)", { web_app: { url: params.duckUrl } })],
    [
      btnGlass(`🗂️ گالری تم‌ها (${tplBadge})`, { callback_data: "nav:ducks:all:0" }),
      btnGlass("📦 پک‌های محبوب", { callback_data: "nav:packs" }),
    ],
    [
      btnGlass("🔎 اشتراک Inline", { switch_inline_query: "" }),
      btnGlass("❓ راهنما", { callback_data: "nav:help" }),
    ],
    [btnSuccess("🗂️ My Studio", { callback_data: "ws:open" }), btnGlass("👤 پروفایل و آمار", { callback_data: "ws:profile" })],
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
    "<b>۱. رنگ‌آمیزی هوشمند با ۱۲ تم اختصاصی</b>",
    "روی هر استیکر متحرک ریپلای کن <code>/ai</code> تا تمام ۱۲ تم اختصاصی آن کرکتر باز شود، یا مستقیم بنویس <code>/ai سایبرپانک</code>.",
    "",
    "<b>۲. تغییر رنگ بدون افت کیفیت (Source-of-Truth)</b>",
    "حتی اگر روی استیکرِ ازپیش‌رنگ‌شده ریپلای بزنی و تم دیگری بخواهی، ربات خودکار سراغ <b>نسخه خام اصلی</b> می‌رود.",
    "",
    "<b>۳. یادگیری پک‌های جدید در گروه و پی‌وی</b>",
    "اگر استیکر ناشناخته باشد، دکمه <b>🧠 تحلیل با AI</b> می‌آید تا دقیقاً همان ۱۲ تم استاندارد را مخصوص آن کرکتر بسازد.",
  ].join("\n");

  return {
    text,
    replyMarkup: {
      inline_keyboard: [
        [btnPrimary("🎨 ورود به استودیو", { web_app: { url: launchUrl } })],
        [btnGlass("↩️ منوی اصلی", { callback_data: "nav:home" })],
      ],
    },
  };
}

export function buildQuickPacksScreen(
  buildPackUrl: (setName: string) => string,
  launchUrl: string
): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const packs = [
    { name: "UtyaDuck", label: "🦆 اردک (UtyaDuck)" },
    { name: "HotCherry", label: "🍒 گیلاس (HotCherry)" },
    { name: "AnimatedEmojies", label: "✨ ایموجی‌های متحرک" },
    { name: "PepeAnimated", label: "🐸 پپه متحرک" },
  ];

  const text = [
    "📦 <b>پک‌های آماده برای شروع سریع</b>",
    "",
    "یکی از پک‌ها را انتخاب کن یا لینک هر پک متحرک دلخواهی را همین‌جا بفرست:",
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
    `🗂️ <b>گالری تم‌های اختصاصی (${filtered.length})</b>`,
    `دسته: <b>${escapeHtml(catLabel)}</b> · صفحه <b>${safePage + 1}</b> از <b>${totalPages}</b>`,
    "",
    "<i>روی هر تم بزن تا فرمول دقیق آن را ببینی:</i>",
  ].join("\n");

  const rows: TelegramInlineKeyboardButton[][] = [];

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

  for (let i = 0; i < slice.length; i += 2) {
    const pair = slice.slice(i, i + 2);
    rows.push(
      pair.map((t) => {
        const globalIdx = params.allTemplates.findIndex((x) => x.id === t.id);
        const pure = stripThemeCharacterPrefix(t.name, t.shortLabel);
        const label = (params.isGroup ? pure : t.name).slice(0, 20);
        return btnGlass(`🎨 ${label}`, {
          callback_data: `nav:tpl:${globalIdx}:${params.cat}:${safePage}`,
        });
      })
    );
  }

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
    btnPrimary("🎨 باز کردن استودیو", studioAction(params.duckUrl, isGroup)),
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
  const displayName = params.isGroup ? stripThemeCharacterPrefix(t.name, t.shortLabel) : t.name;
  const lines = [
    `🎨 <b>${escapeHtml(displayName)}</b>`,
    `<i>${escapeHtml(t.description || t.group)}</i>`,
    "",
  ];
  if (pc) {
    lines.push(
      `• بدنه: <code>${escapeHtml(pc.body)}</code>  ·  دورخط: <code>${escapeHtml(pc.stroke)}</code>`,
      `• هایلایت: <code>${escapeHtml(pc.highlight)}</code>  ·  اکسنت: <code>${escapeHtml(pc.beak)}</code>`
    );
  } else if (t.mappings.length > 0) {
    for (const m of t.mappings.slice(0, 5)) {
      lines.push(`• <code>${escapeHtml(m.source)}</code> ➔ <code>${escapeHtml(m.target)}</code>`);
    }
  }
  lines.push("", `برای اعمال سریع در چت: روی استیکر ریپلای کن <code>/ai ${escapeHtml(stripThemeCharacterPrefix(t.name, t.shortLabel))}</code>`);

  return {
    text: lines.join("\n"),
    replyMarkup: {
      inline_keyboard: [
        [btnPrimary("🎨 باز کردن پک در استودیو", studioAction(params.duckUrl, Boolean(params.isGroup)))],
        [
          btnGlass("📤 اشتراک تم", { switch_inline_query: stripThemeCharacterPrefix(t.name, t.shortLabel) }),
          btnGlass("↩️ گالری", { callback_data: `nav:ducks:${params.backCat}:${params.backPage}` }),
        ],
      ],
    },
  };
}

/**
 * Full 12-theme clean picker for /ai on a known pack (Group & Private).
 * Buttons ALWAYS show ONLY the clean theme name (e.g. "⚡ سایبرپانک"), never a character prefix!
 */
export function buildAiKnownPackPickerScreen(params: {
  profile: PackProfile;
  originKey: string;
  studioUrl: string;
  isGroup: boolean;
  justLearned?: boolean;
  visionNote?: string;
}): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const icon = params.profile.icon || "✨";
  const statusBadge = params.justLearned
    ? params.profile.visionAnalyzed
      ? "✅ <b>تحلیل AI کامل شد و ۱۲ تم اختصاصی ساخته شد</b>"
      : "✅ <b>۱۲ تم ساخته شد (با موتور داخلی، بدون AI)</b>"
    : "🧠 <b>پک شناخته‌شده — ۱۲ تم اختصاصی آماده است</b>";

  const lines = [
    `${icon} <b>${escapeHtml(params.profile.title)}</b>`,
    statusBadge,
  ];
  if (params.visionNote) {
    lines.push(`<i>${escapeHtml(params.visionNote)}</i>`);
  }
  lines.push(
    "",
    "یک تم را انتخاب کن یا مستقیم با ریپلای بنویس: <code>/ai سایبرپانک</code>"
  );

  const rows: TelegramInlineKeyboardButton[][] = [];
  for (let i = 0; i < PACK_SPECIALIZED_RECIPES.length; i += 2) {
    const pair = PACK_SPECIALIZED_RECIPES.slice(i, i + 2);
    rows.push(
      pair.map((rec) => {
        const em = THEME_EMOJI_BY_SLUG[rec.slug] || "🎨";
        return btnGlass(`${em} ${rec.shortLabel}`, {
          callback_data: `ai:tpl:${params.originKey}:${rec.slug}`.slice(0, 64),
        });
      })
    );
  }

  if (params.justLearned) {
    rows.push([btnSuccess("✍️ اصلاح تحلیل AI با متن", { callback_data: `ai:feedback:${params.originKey}`.slice(0, 64) })]);
  }

  rows.push([
    btnSuccess("🎲 تصادفی هماهنگ", { callback_data: `ai:rnd:${params.originKey}`.slice(0, 64) }),
    ...(params.isGroup ? [] : [btnDanger("🗑 حذف تحلیل", { callback_data: `ai:clr:${params.originKey}`.slice(0, 64) })]),
    btnPrimary("🎨 استودیو", studioAction(params.studioUrl, params.isGroup)),
  ]);
  if (params.isGroup) {
    rows.push([btnGlass("✖️ بستن", { callback_data: "nav:close" })]);
  }

  return { text: lines.join("\n"), replyMarkup: { inline_keyboard: rows } };
}

/**
 * Clean unknown-pack prompt for /ai when a sticker's pack is not yet learned.
 */
export function buildAiUnknownPackScreen(params: {
  packTitle: string;
  setName?: string;
  originKey: string;
  requestedSlug?: string;
  requestedLabel?: string;
  canAnalyze: boolean;
  aiAdminsOnly: boolean;
  studioUrl: string;
  isGroup: boolean;
}): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const lines = [
    `🧩 <b>پک ناشناخته: ${escapeHtml(params.packTitle)}</b>`,
    "این کرکتر هنوز در مغز AI ثبت نشده و تم اختصاصی ندارد.",
  ];
  if (params.requestedLabel) {
    lines.push(`🎯 تم درخواستی پس از تحلیل: <b>${escapeHtml(params.requestedLabel)}</b>`);
  }
  lines.push("");
  if (params.canAnalyze) {
    lines.push("دکمه زیر را بزن تا AI آناتومی کرکتر را بخواند و دقیقاً همان <b>۱۲ تم استاندارد</b> را برایش بسازد:");
  } else if (params.aiAdminsOnly) {
    lines.push("🛡 تحلیل پک‌های جدید در این گروه فعلاً برای <b>ادمین‌ها</b> فعال است (از <code>/gsettings</code> قابل تغییر است).");
  }

  const learnCb = params.requestedSlug
    ? `ai:learn:${params.originKey}:${params.requestedSlug}`.slice(0, 64)
    : `ai:learn:${params.originKey}`.slice(0, 64);

  const rows: TelegramInlineKeyboardButton[][] = [];
  if (params.canAnalyze) {
    rows.push([btnSuccess("🧠 تحلیل با AI و ساخت ۱۲ تم", { callback_data: learnCb })]);
  }
  rows.push([
    btnGlass("🎲 تصادفی هوشمند", { callback_data: `ai:rnd:${params.originKey}`.slice(0, 64) }),
    btnPrimary("🎨 استودیو", studioAction(params.studioUrl, params.isGroup)),
  ]);
  if (params.isGroup) {
    rows.push([btnGlass("✖️ بستن", { callback_data: "nav:close" })]);
  }

  return { text: lines.join("\n"), replyMarkup: { inline_keyboard: rows } };
}

export function buildStickerActionKeyboard(params: {
  primaryLabel: string;
  primaryUrl: string;
  hasInstantRecolor: boolean;
  originKey?: string;
  packQuickButtons?: Array<{ label: string; callbackData: string }>;
  adminLearnSetName?: string;
  showAiLearnKey?: string;
}): TelegramInlineKeyboardMarkup {
  const rows: TelegramInlineKeyboardButton[][] = [
    [btnPrimary(params.primaryLabel, { web_app: { url: params.primaryUrl } })],
  ];

  if (params.hasInstantRecolor) {
    const customBtns = params.packQuickButtons || [];
    const randCb = params.originKey ? `rc:orig:${params.originKey}:random` : "rc:random";
    if (customBtns.length > 0) {
      const top = customBtns.slice(0, 5).map((b) => btnGlass(b.label, { callback_data: b.callbackData }));
      top.push(btnSuccess("🎲 تصادفی", { callback_data: randCb }));
      for (let i = 0; i < top.length; i += 3) {
        rows.push(top.slice(i, i + 3));
      }
      if (params.originKey) {
        rows.push([
          btnGlass("🎨 نمایش همه ۱۲ تم اختصاصی", { callback_data: `ai:menu:${params.originKey}`.slice(0, 64) }),
        ]);
      }
    } else {
      if (params.showAiLearnKey) {
        rows.push([
          btnSuccess("🧠 تحلیل با AI و ساخت ۱۲ تم", {
            callback_data: `ai:learn:${params.showAiLearnKey}`.slice(0, 64),
          }),
        ]);
      }
      rows.push([btnSuccess("🎲 رنگ‌آمیزی تصادفی طبیعی", { callback_data: randCb })]);
    }
  }

  if (params.adminLearnSetName && !params.showAiLearnKey) {
    rows.push([
      btnSuccess("🧠 تحلیل و تنظیم آناتومی (ادمین)", {
        callback_data: `lrn:go:${params.adminLearnSetName}`.slice(0, 64),
      }),
    ]);
  }
  rows.push([
    btnGlass("🗂️ گالری تم‌ها", { callback_data: "nav:ducks:all:0" }),
    btnGlass("🏠 منوی اصلی", { callback_data: "nav:home" }),
  ]);

  return { inline_keyboard: rows };
}

export function buildRecoloredStickerKeyboard(
  studioUrl: string,
  isGroup = false,
  originKey?: string
): TelegramInlineKeyboardMarkup {
  const randCb = originKey ? `rc:orig:${originKey}:random` : "rc:random";
  const themeRow: TelegramInlineKeyboardButton[] = [
    btnSuccess("🎲 رندوم بعدی", { callback_data: randCb }),
    ...(isGroup ? [] : [btnDanger("🗑 حذف تحلیل", { callback_data: `ai:clr:${originKey}`.slice(0, 64) })]),
  ];
  if (originKey) {
    themeRow.push(btnGlass("🎨 تغییر تم", { callback_data: `ai:menu:${originKey}`.slice(0, 64) }));
  }

  const reportRow = originKey
    ? [[
        btnGlass("🎇 افکت‌ها", { callback_data: `fx:${originKey}` }),
        btnGlass("🚩 رنگ اشتباه", { callback_data: `rep:${originKey}`.slice(0, 64) }),
      ]]
    : [];

  const compareRow = originKey ? [[btnGlass("🔍 مقایسه قبل / بعد", { callback_data: ("ws:compare:" + originKey).slice(0, 64) })]] : [];
  if (isGroup) {
    return {
      inline_keyboard: [
        themeRow,
        ...reportRow,
        ...compareRow,
        [btnPrimary("🎨 استودیو", { url: studioUrl })],
      ],
    };
  }
  return {
    inline_keyboard: [
      themeRow,
      ...reportRow,
      ...compareRow,
      [btnPrimary("🎨 ویرایش در استودیو", { web_app: { url: studioUrl } })],
    ],
  };
}

export function buildGroupWelcomeScreen(studioUrl: string): {
  text: string;
  replyMarkup: TelegramInlineKeyboardMarkup;
} {
  const text = [
    "✨ <b>TGS Color Studio به گروه اضافه شد</b>",
    "<i>حالت ضداسپم فعال است — فقط روی دستورات صریح پاسخ می‌دهم.</i>",
    "",
    "<b>دستورات اعضای گروه (با ریپلای روی استیکر متحرک .tgs):</b>",
    "• <code>/ai</code> — منوی ۱۲ تم اختصاصی پک (یا تحلیل پک جدید با AI)",
    "• <code>/ai سایبرپانک</code> — اعمال مستقیم تم روی نسخه خام اصلی",
    "• <code>/c</code> یا <code>/c #FF2E63</code> — تم پیش‌فرض گروه یا کد رنگ دلخواه",
    "• <code>/r</code> — رنگ تصادفی هماهنگ بدون نشت رنگ پک‌های دیگر",
    "",
    "<b>مدیریت گروه (ادمین‌ها):</b>",
    "• <code>/settheme سایبرپانک</code> · <code>/addtogroup</code> · <code>/gsettings</code>",
    "• اگر تحلیل AI اشتباه بود، در کارت نتیجه روی <b>اصلاح تحلیل با متن</b> بزن و توضیح بده.",
  ].join("\n");

  return {
    text,
    replyMarkup: {
      inline_keyboard: [
        [
          btnPrimary("🎨 استودیو", { url: studioUrl }),
          btnGlass("⚙️ تنظیمات گروه", { callback_data: "gs:open" }),
        ],
        [btnGlass("✖️ بستن", { callback_data: "nav:close" })],
      ],
    },
  };
}

export function buildGroupHelpScreen(studioUrl: string): {
  text: string;
  replyMarkup: TelegramInlineKeyboardMarkup;
} {
  const text = [
    "🎨 <b>راهنمای TGS Color Studio در گروه</b>",
    "",
    "روی هر <b>استیکر متحرک (.tgs)</b> ریپلای کن:",
    "• <code>/ai</code> — نمایش ۱۲ تم اختصاصی پک یا تحلیل پک جدید با AI",
    "• <code>/ai سایبرپانک</code> — اعمال مستقیم تم (حتی روی استیکر رنگ‌شده ➔ از نسخه اصلی!)",
    "• <code>/c</code> — اعمال تم گروه یا کد رنگ <code>/c #FF2E63</code>",
    "• <code>/r</code> — رنگ تصادفی هماهنگ با آناتومی همان کرکتر",
    "• <code>/generate غروب آرام</code> — ساخت سه تم AI برای استیکر",
    "• <code>/assistant رنگ بدنه را سردتر کن</code> — دستیار رنگ",
    "• <code>/studio</code> و <code>/profile</code> — فضای شخصی و آمار (در پیوی)",
    "• <code>/pack</code> و <code>/grouppack</code> — اطلاعات پک و پک مشترک گروه",
    "",
    "<b>ادمین‌های گروه:</b>",
    "• <code>/settheme سایبرپانک</code> (یا <code>/settheme off</code>)",
    "• <code>/addtogroup</code> · <code>/gsettings</code>",
    "• اگر AI بخشی از استیکر را اشتباه شناخت، از دکمه <b>اصلاح تحلیل با متن</b> در نتیجه استفاده کن.",
  ].join("\n");

  return {
    text,
    replyMarkup: {
      inline_keyboard: [
        [
          btnPrimary("🎨 استودیو", { url: studioUrl }),
          btnGlass("⚙️ تنظیمات گروه", { callback_data: "gs:open" }),
        ],
        [btnGlass("✖️ بستن", { callback_data: "nav:close" })],
      ],
    },
  };
}

export function buildGroupSettingsScreen(
  settings: GroupSettings,
  studioUrl: string
): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const cleanThemeLabel = settings.defaultTheme
    ? stripThemeCharacterPrefix(settings.defaultTheme.label)
    : "";
  const themeText = settings.defaultTheme
    ? `<b>${escapeHtml(cleanThemeLabel)}</b>`
    : "تنظیم‌نشده";
  const packText = settings.groupPack
    ? `<b>${escapeHtml(settings.groupPack.title)}</b> (${settings.groupPack.count} استیکر)`
    : "ساخته‌نشده (<code>/addtogroup</code>)";
  const aiAdminsOnly = settings.aiAdminsOnly !== false;

  const text = [
    "⚙️ <b>تنظیمات گروه — TGS Color Studio</b>",
    "<i>تغییر تنظیمات فقط برای ادمین‌های گروه مجاز است.</i>",
    "",
    `• وضعیت ربات: <b>${settings.enabled ? "روشن ✓" : "خاموش ⛔️"}</b>`,
    `• دسترسی دستورات: <b>${settings.adminsOnly ? "فقط ادمین‌ها 🛡" : "همه اعضا 👥"}</b>`,
    `• تحلیل AI پک جدید: <b>${aiAdminsOnly ? "فقط ادمین‌ها 🛡" : "همه اعضا 👥"}</b>`,
    `• ضداسپم (Cooldown): <b>${settings.cooldownSec} ثانیه</b>`,
    `• تم پیش‌فرض گروه: ${themeText}`,
    `• پک مشترک گروه: ${packText}`,
  ].join("\n");

  const cdOptions = [5, 8, 15, 30];
  const curQ = (settings.defaultTheme?.query || "").trim();
  const rows: TelegramInlineKeyboardButton[][] = [
    [
      settings.enabled
        ? btnSuccess("✅ روشن", { callback_data: "gs:toggle_on" })
        : btnDanger("⛔️ خاموش", { callback_data: "gs:toggle_on" }),
      btnGlass(settings.adminsOnly ? "🛡 دستور: ادمین‌ها" : "👥 دستور: همه", {
        callback_data: "gs:toggle_admins",
      }),
    ],
    [
      btnGlass(aiAdminsOnly ? "🧠 تحلیل AI: فقط ادمین‌ها" : "🧠 تحلیل AI: همه اعضا", {
        callback_data: "gs:toggle_ai_admins",
      }),
    ],
    cdOptions.map((sec) =>
      btnGlass(settings.cooldownSec === sec ? `• ${sec}ث` : `${sec}ث`, {
        callback_data: `gs:cd:${sec}`,
      })
    ),
    [
      btnGlass(curQ === "سایبرپانک" ? "• ⚡ سایبرپانک" : "⚡ سایبرپانک", { callback_data: "gs:theme:cyber" }),
      btnGlass(curQ === "آبسیدین طلایی" || curQ === "آبسیدین" ? "• 🖤 آبسیدین" : "🖤 آبسیدین", { callback_data: "gs:theme:obsidian" }),
      btnGlass(curQ === "کروم یاسی" || curQ === "کروم" ? "• 🪞 کروم" : "🪞 کروم", { callback_data: "gs:theme:chrome" }),
    ],
    [
      btnGlass(curQ === "نئون لایم" ? "• 💚 نئون لایم" : "💚 نئون لایم", { callback_data: "gs:theme:lime" }),
      btnGlass(curQ === "ماتریکس" ? "• 🟢 ماتریکس" : "🟢 ماتریکس", { callback_data: "gs:theme:matrix" }),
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
    `تعداد استیکرها: <b>${pack.count}</b> استیکر متحرک (.tgs)`,
    "",
    "ادمین‌ها می‌توانند با ریپلای <code>/addtogroup</code> روی هر استیکر جدید آن را به این پک اضافه کنند.",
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

export function buildGroupQuickPickerKeyboard(
  studioUrl: string,
  originKey?: string
): TelegramInlineKeyboardMarkup {
  const cb = (slug: string, legacy: string) =>
    originKey ? `ai:tpl:${originKey}:${slug}`.slice(0, 64) : `rc:${legacy}`;
  const rndCb = originKey ? `ai:rnd:${originKey}`.slice(0, 64) : "rc:random";
  return {
    inline_keyboard: [
      [
        btnGlass("⚡ سایبرپانک", { callback_data: cb("cyberpunk_pink", "cyber") }),
        btnGlass("🖤 آبسیدین", { callback_data: cb("obsidian_gold", "obsidian") }),
        btnGlass("🪞 کروم یاسی", { callback_data: cb("iridescent_chrome", "chrome") }),
      ],
      [
        btnGlass("💚 نئون لایم", { callback_data: cb("cyber_lime", "lime") }),
        btnGlass("🤍 مرواریدی", { callback_data: cb("pearl_coral", "white") }),
        btnSuccess("🎲 تصادفی", { callback_data: rndCb }),
      ],
      ...(originKey
        ? [[btnGlass("🎨 نمایش همه ۱۲ تم", { callback_data: `ai:menu:${originKey}`.slice(0, 64) })]]
        : []),
      [
        btnPrimary("🎨 استودیو", { url: studioUrl }),
        btnGlass("✖️ بستن", { callback_data: "nav:close" }),
      ],
    ],
  };
}

export function buildUserStudioScreen(workspace: UserWorkspace, hasSource: boolean, persisted: boolean): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const lines = ["🗂️ <b>My Studio — فضای شخصی</b>", persisted ? "🔐 همگام‌سازی رمزنگاری‌شده فعال است." : "⚠️ ذخیره‌سازی فعلاً موقت است؛ GITHUB_TOKEN باید روی سرور تنظیم باشد.", "", "تم‌های ذخیره‌شده: <b>" + workspace.savedPalettes.length + "</b> از ۳۰", hasSource ? "می‌توانی تم‌ها را روی استیکر ریپلای‌شده اعمال کنی." : "برای اعمال تم، /studio را در پاسخ به یک استیکر متحرک بفرست."];
  const rows: TelegramInlineKeyboardButton[][] = [];
  for (const item of workspace.savedPalettes.slice(0, 8)) {
    rows.push([...(hasSource ? [btnSuccess("🎨 " + item.name.slice(0, 18), { callback_data: ("ws:applyid:" + item.id).slice(0, 64) })] : []), btnGlass("🗑", { callback_data: ("ws:del:" + item.id).slice(0, 64) })]);
    lines.push("• <b>" + escapeHtml(item.name) + "</b> — " + escapeHtml(item.palette.body) + " / " + escapeHtml(item.palette.accent));
  }
  if (workspace.savedPalettes.length === 0) lines.push("", "هنوز تمی ذخیره نکرده‌ای. با /generate سه پیشنهاد بساز و دکمه «ذخیره» را بزن.");
  rows.push([btnGlass("👤 پروفایل و آمار", { callback_data: "ws:profile" }), btnGlass("↩️ منوی اصلی", { callback_data: "nav:home" })]);
  return { text: lines.join("\n"), replyMarkup: { inline_keyboard: rows } };
}

export function buildUserProfileScreen(workspace: UserWorkspace, persisted: boolean): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const last = workspace.history.length ? new Date(workspace.history[workspace.history.length - 1].at).toLocaleDateString("fa-IR") : "هنوز فعالیتی ثبت نشده";
  const text = ["👤 <b>پروفایل TGS Color Studio</b>", persisted ? "🔐 داده‌های شخصی رمزنگاری‌شده همگام می‌شوند." : "⚠️ داده‌ها فعلاً موقت نگه‌داری می‌شوند.", "", "• تم‌های ساخته‌شده: <b>" + workspace.stats.generated + "</b>", "• درخواست‌های دستیار رنگ: <b>" + workspace.stats.assistant + "</b>", "• رنگ‌آمیزی‌های اعمال‌شده: <b>" + workspace.stats.applied + "</b>", "• تم‌های ذخیره‌شده: <b>" + workspace.stats.saved + "</b>", "", "• آخرین فعالیت: <code>" + last + "</code>"].join("\n");
  return { text, replyMarkup: { inline_keyboard: [[btnPrimary("🗂️ باز کردن My Studio", { callback_data: "ws:open" })], [btnGlass("↩️ منوی اصلی", { callback_data: "nav:home" })]] } };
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
    `• نسخه: <code>v${escapeHtml(params.botVersion)}</code>`,
    `• 🧠 پک‌های شناخته‌شده در مغز AI: <b>${pCount}</b>`,
    `• 🎨 تم‌های اختصاصی منتشرشده: <b>${params.templateCount}</b>`,
    `• همگام‌سازی گیت‌هاب: <b>${params.hasGithubToken ? "متصل ✓" : "نیاز به GITHUB_TOKEN ⚠"}</b>`,
    "",
    "<b>آموزش پک جدید:</b>",
    "• <code>/learn لینک_یا_اسم_پک</code> یا ریپلای <code>/learn</code> روی استیکر",
    "• یا در گروه با ریپلای <code>/ai</code> روی هر استیکر جدید",
  ].join("\n");

  return {
    text,
    replyMarkup: {
      inline_keyboard: [
        [btnPrimary("🎨 استودیو (حالت ادمین)", { web_app: { url: params.launchUrl } })],
        [btnSuccess(`🧠 مغز آناتومی پک‌ها (${pCount})`, { callback_data: "lrn:list:0" })],
        [
          btnGlass(`📋 مدیریت تم‌ها (${params.templateCount})`, { callback_data: "adm:list:0" }),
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
      text: "📋 هنوز هیچ تم اختصاصی‌ای ثبت نشده است.",
      replyMarkup: {
        inline_keyboard: [[btnGlass("↩️ پنل ادمین", { callback_data: "nav:admin" })]],
      },
    };
  }

  const text = [
    `📋 <b>مدیریت تم‌های اختصاصی (${templates.length})</b>`,
    `صفحه <b>${safePage + 1}</b> از <b>${totalPages}</b> — برای حذف روی تم بزن:`,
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

  rows.push([btnGlass("↩️ پنل ادمین", { callback_data: "nav:admin" })]);
  return { text, replyMarkup: { inline_keyboard: rows } };
}

export function buildAdminConfirmDeleteScreen(
  template: GlobalTemplate,
  backPage: number
): { text: string; replyMarkup: TelegramInlineKeyboardMarkup } {
  const text = [
    "⚠️ <b>تأیید حذف تم</b>",
    "",
    `آیا مطمئنی می‌خواهی <b>${escapeHtml(template.name)}</b> را برای همه حذف کنی؟`,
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
    `📦 پک: <code>${escapeHtml(profile.setName)}</code> · نمونه: <b>${profile.sampleCount}</b> استیکر`,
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
      "<i>اگر خروجی تست تمیز است، دکمه آبی را بزن تا ۱۲ تم اختصاصی هم‌رنگ با بقیه کرکترها ساخته و منتشر شود:</i>"
    );
  } else {
    lines.push(
      "",
      "<i>حالت ویرایش دستی — روی هر رنگ بزن تا نقشش عوض شود:</i>"
    );
  }

  const rows: TelegramInlineKeyboardButton[][] = [];

  if (!manualMode) {
    rows.push([
      btnPrimary("✨ ذخیره + ساخت ۱۲ تم اختصاصی", { callback_data: "lrn:gen" }),
    ]);
    rows.push([
      btnSuccess("🧪 قرمز • آبی", { callback_data: "lrn:test:red_blue" }),
      btnGlass("🧪 آبسیدین", { callback_data: "lrn:test:obsidian" }),
      btnGlass("🧪 کروم", { callback_data: "lrn:test:chrome" }),
    ]);
    rows.push([
      btnGlass(profile.visionAnalyzed ? "👁 تحلیل مجدد AI" : "👁 تحلیل بینایی AI", {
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
      btnPrimary("✨ ذخیره + ساخت ۱۲ تم", { callback_data: "lrn:gen" }),
      btnSuccess("💾 فقط ذخیره", { callback_data: "lrn:save" }),
    ]);
    rows.push([btnGlass("↩️ نمای ساده", { callback_data: "lrn:manual" })]);
  }

  rows.push([
    btnGlass("🧠 پک‌های شناخته‌شده", { callback_data: "lrn:list:0" }),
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
    `🧠 <b>مغز آناتومی پک‌ها (${profiles.length} پک شناخته‌شده)</b>`,
    "روی هر پک بزن تا آناتومی‌اش را ببینی، ویرایش کنی یا ۱۲ تم اختصاصی‌اش را بازسازی کنی:",
  ].join("\n");

  const rows: TelegramInlineKeyboardButton[][] = slice.map((p) => {
    const canDelete = p.setName.toLowerCase() !== "utyaduck";
    return [
      btnGlass(`${p.icon || "✨"} ${p.title.slice(0, 22)} (${p.parts.length} رنگ)`, {
        callback_data: `lrn:go:${p.setName}`.slice(0, 64),
      }),
      ...(canDelete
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

  rows.push([btnGlass("↩️ پنل ادمین", { callback_data: "nav:admin" })]);
  return { text, replyMarkup: { inline_keyboard: rows } };
}
