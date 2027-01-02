export interface AppEnv {
  BOT_TOKEN: string;
  BOT_USERNAME?: string;
  WEBHOOK_SECRET?: string;
  PUBLISH_CRON_SECRET?: string;
  MINI_APP_URL?: string;
  MINI_APP_DIRECT_URL?: string;
  PUBLIC_API_URL?: string;
  ALLOWED_ORIGINS?: string;
  INIT_DATA_MAX_AGE_SEC?: string;
  ADMIN_IDS?: string;
  GITHUB_TOKEN?: string;
  GITHUB_REPO?: string;
  GITHUB_BRANCH?: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEYS?: string;
  GEMINI_VISION_MODEL?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_VISION_MODEL?: string;
  AI_PROVIDER_ORDER?: string;
  SOROUSH_BOT_TOKEN?: string;
  SOROUSH_API_BASE?: string;
  SOROUSH_WEBHOOK_SECRET?: string;
}

export interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
}

export interface VerifiedInitData {
  user: TelegramUser;
  authDate: number;
  queryId?: string;
  startParam?: string;
  raw: string;
}

export interface TelegramSticker {
  file_id: string;
  file_unique_id: string;
  type: "regular" | "mask" | "custom_emoji";
  width: number;
  height: number;
  is_animated: boolean;
  is_video: boolean;
  emoji?: string;
  set_name?: string;
  custom_emoji_id?: string;
  thumbnail?: { file_id: string; file_unique_id: string; width: number; height: number; file_size?: number };
  thumb?: { file_id: string; file_unique_id: string; width: number; height: number; file_size?: number };
}

export interface TelegramStickerSet {
  name: string;
  title: string;
  sticker_type: "regular" | "mask" | "custom_emoji";
  stickers: TelegramSticker[];
}

export interface TelegramMessageEntity {
  url?: string;
  type: string;
  offset: number;
  length: number;
  custom_emoji_id?: string;
}

export interface TelegramDocument {
  file_id: string;
  file_unique_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

export interface TelegramMessage {
  /** Set when posting as a chat, e.g. anonymous group admins. */
  sender_chat?: { id: number; type?: string };
  message_id: number;
  message_thread_id?: number;
  chat: { id: number; type: string; title?: string };
  from?: TelegramUser;
  text?: string;
  caption?: string;
  entities?: TelegramMessageEntity[];
  caption_entities?: TelegramMessageEntity[];
  sticker?: TelegramSticker;
  photo?: Array<{ file_id: string; width: number; height: number }>;
  document?: TelegramDocument;
  reply_to_message?: TelegramMessage;
}

export interface TelegramInlineQuery {
  id: string;
  from: TelegramUser;
  query: string;
  offset: string;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramChatMember {
  status: "creator" | "administrator" | "member" | "restricted" | "left" | "kicked";
  user: TelegramUser;
}

export interface TelegramChatMemberUpdated {
  chat: { id: number; type: string; title?: string };
  from: TelegramUser;
  date: number;
  old_chat_member: TelegramChatMember;
  new_chat_member: TelegramChatMember;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  inline_query?: TelegramInlineQuery;
  callback_query?: TelegramCallbackQuery;
  my_chat_member?: TelegramChatMemberUpdated;
}

export interface GlobalTemplateMapping {
  id: string;
  source: string;
  target: string;
  tolerance: number;
  enabled: boolean;
  label?: string;
}

export interface DuckPreviewColors {
  body: string;
  stroke: string;
  highlight: string;
  beak: string;
  beakStroke: string;
  beakHighlight: string;
  mouth: string;
}

export interface GlobalTemplate {
  id: string;
  name: string;
  shortLabel?: string;
  group: string;
  description: string;
  mode: "exact" | "palette" | "hybrid";
  defaultTolerance: number;
  targetPack?: string;
  previewType?: "utya_duck" | "pack_custom";
  previewColors?: DuckPreviewColors;
  mappings: GlobalTemplateMapping[];
  palette: string[];
  adjustments?: { hue: number; saturation: number; lightness: number; contrast: number; grayscale?: boolean; invert?: boolean; sat?: number; light?: number };
  isGlobal: true;
  createdAt: number;
  updatedAt?: number;
  addedBy?: string;
}

export interface GlobalTemplatesCatalog {
  version: number;
  updatedAt: number;
  templates: GlobalTemplate[];
}

/** Telegram Bot API colored glass inline button styles. Omit for transparent/neutral glass. */
export type TelegramButtonStyle = "primary" | "success" | "danger";

export interface TelegramInlineKeyboardButton {
  text: string;
  url?: string;
  callback_data?: string;
  web_app?: { url: string };
  switch_inline_query?: string;
  switch_inline_query_current_chat?: string;
  style?: TelegramButtonStyle;
}

export interface TelegramInlineKeyboardMarkup {
  inline_keyboard: TelegramInlineKeyboardButton[][];
}

export interface TelegramBotCommand {
  command: string;
  description: string;
}

export interface GroupThemeConfig {
  mode: "template" | "hex";
  query: string;
  label: string;
}

export interface GroupPackRecord {
  name: string;
  title: string;
  count: number;
  ownerUserId: number;
  url: string;
  updatedAt: number;
}

export interface GroupSettings {
  chatId: number;
  title?: string;
  enabled: boolean;
  cooldownSec: number;
  adminsOnly: boolean;
  aiAdminsOnly?: boolean;
  defaultTheme?: GroupThemeConfig | null;
  groupPack?: GroupPackRecord | null;
  updatedAt: number;
  updatedBy?: number;
}

export interface GroupSettingsStore {
  version: number;
  updatedAt: number;
  groups: Record<string, GroupSettings>;
}

export type AnatomyRole = "body" | "stroke" | "shadow" | "highlight" | "accent" | "protected";

export interface PackColorPart {
  hex: string;
  role: AnatomyRole;
  coverage: number;
  fillCount: number;
  strokeCount: number;
  label?: string;
}

export interface PackProfile {
  id: string;
  setName: string;
  title: string;
  icon: string;
  sampleCount: number;
  parts: PackColorPart[];
  fingerprint: string[];
  preserveProps: boolean;
  accentLabel?: string;
  visionAnalyzed?: boolean;
  visionSummary?: string;
  sampleFileId?: string;
  learnedBy?: string;
  updatedAt: number;
}

export interface PackProfilesCatalog {
  version: number;
  updatedAt: number;
  profiles: PackProfile[];
}

export interface StickerOriginRecord {
  fileId: string;
  fileName: string;
  fileUniqueId?: string;
  setName?: string;
  emoji?: string;
  profileSetName?: string;
  thumbFileId?: string;
  createdAt: number;
}
