/** Whole-pack recolor, side-by-side preview, colors from a photo and the daily group challenge. */
import { ChallengeStore } from "./challenge-store.js";
import { FX_PRESETS, askVibePalettes, makeRainbowLottie, type VibePalette } from "./fx.js";
import { compressLottieToTgs, decompressTgsToLottie } from "./tgs-analyzer.js";
import {
  answerCallbackQuery,
  buildUniqueSetName,
  createNewStickerSet,
  editMessageText,
  escapeHtml,
  fetchTelegramFileStream,
  getFileMeta,
  getStickerSet,
  sendChatAction,
  sendMessage,
  sendSticker,
  type FetchLike,
} from "./telegram-api.js";
import type { AppEnv, TelegramInlineKeyboardMarkup, TelegramMessage } from "./types.js";

export type Source = { fileId: string; setName?: string; emoji?: string };
export type ExtrasContext = {
  env: AppEnv;
  fetchImpl: FetchLike;
  partsFor: (setName?: string) => Promise<Array<{ hex: string; role: string; label?: string }>>;
  sourceFor: (originKey: string, replied?: TelegramMessage) => Source | null;
  keyFor: (chatId: number, sticker: TelegramMessage) => string | null;
  groupEnabled: (chatId: number, title?: string) => Promise<boolean>;
  mayUseAi: (chatId: number, userId: number, title?: string) => Promise<boolean>;
  botUsername: () => Promise<string>;
};

const PALETTES = FX_PRESETS.filter((p) => p.style.palette);
const PAGE = 4;
const PACK_LIMIT = 50;
const busy = new Set<string>();
const floodUntil = new Map<number, number>();
const lastPreview = new Map<number, number>();
const challenges = new ChallengeStore();

export const CHALLENGE_TOPICS = [
  "غروب کنار دریا", "جنگل جادویی", "شب سایبرپانک", "آب‌نبات بچگی", "قصر یخی", "کویر پرستاره",
  "پاییز بارونی", "اعماق اقیانوس", "کهکشان دور", "بهار شیراز", "آتشفشان", "کافه‌ی نیمه‌شب",
  "رنگین‌کمون بعد بارون", "دنیای آدم‌فضایی‌ها",
];

export function challengeDay(now = Date.now()): { day: string; topic: string } {
  const tehran = new Date(now + 3.5 * 3600_000);
  const index = Math.floor(tehran.getTime() / 86_400_000) % CHALLENGE_TOPICS.length;
  return { day: tehran.toISOString().slice(0, 10), topic: CHALLENGE_TOPICS[index] };
}

const button = (text: string, data: string) => ({ text, callback_data: data.slice(0, 64) });

async function download(ctx: ExtrasContext, fileId: string): Promise<Uint8Array> {
  const meta = await getFileMeta(ctx.env.BOT_TOKEN, fileId, ctx.fetchImpl);
  const res = await fetchTelegramFileStream(ctx.env.BOT_TOKEN, meta.file_path || "", ctx.fetchImpl);
  if (!res.ok) throw new Error("download failed");
  return new Uint8Array(await res.arrayBuffer());
}

const loadLottie = async (ctx: ExtrasContext, fileId: string) => decompressTgsToLottie(await download(ctx, fileId));

/** Four recolored copies of one sticker in a 2x2 grid. Order: top-left, top-right, bottom-left, bottom-right. */
export function buildGridLottie(variants: Array<Record<string, unknown>>): Record<string, unknown> {
  const base = variants[0] as any;
  const assets: any[] = [];
  const layers = variants.map((variant, i) => {
    const copy = structuredClone(variant) as any;
    const id = (value: string) => `v${i}_${value}`;
    const rename = (list: any[]) => list.forEach((layer) => layer.refId && (layer.refId = id(layer.refId)));
    for (const asset of copy.assets || []) {
      asset.id = id(asset.id);
      if (asset.layers) rename(asset.layers);
      assets.push(asset);
    }
    rename(copy.layers);
    assets.push({ id: id("root"), layers: copy.layers });
    const still = (k: number[]) => ({ a: 0, k });
    return {
      ddd: 0, ind: i + 1, ty: 0, refId: id("root"), sr: 1, ao: 0, bm: 0, st: 0,
      ip: base.ip, op: base.op, w: 512, h: 512,
      ks: { o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, a: still([0, 0, 0]), p: still([(i % 2) * 256, Math.floor(i / 2) * 256, 0]), s: still([50, 50, 100]) },
    };
  });
  return { ...base, assets, layers };
}

/** Telegram allows 64 KB; rounding long decimals is what makes four copies fit more often. */
const shrink = (lottie: unknown) =>
  JSON.parse(JSON.stringify(lottie, (_k, v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v)));

async function sendPreview(ctx: ExtrasContext, chatId: number, threadId: number | undefined, key: string, source: Source, page: number, replyTo?: number) {
  const { env, fetchImpl } = ctx;
  const pages = Math.ceil(PALETTES.length / PAGE);
  const current = ((page % pages) + pages) % pages;
  const shown = PALETTES.slice(current * PAGE, current * PAGE + PAGE);
  await sendChatAction(env.BOT_TOKEN, chatId, "choose_sticker", fetchImpl, threadId);
  const original = await loadLottie(ctx, source.fileId);
  const parts = await ctx.partsFor(source.setName);
  const variants = shown.map((p) => makeRainbowLottie(original, parts, p.style).lottie);
  const grid = await compressLottieToTgs(shrink(buildGridLottie(variants)));
  const fits = grid.byteLength <= 64 * 1024;
  if (fits) {
    await sendSticker(env.BOT_TOKEN, { chatId, bytes: grid, emoji: source.emoji || "✨", messageThreadId: threadId }, fetchImpl);
  } else {
    // Too heavy for one sticker: show the variants one by one in the same order.
    for (const variant of variants) {
      await sendSticker(env.BOT_TOKEN, { chatId, bytes: await compressLottieToTgs(variant), emoji: source.emoji || "✨", messageThreadId: threadId }, fetchImpl);
    }
  }
  const rows = [];
  for (let i = 0; i < shown.length; i += 2) {
    rows.push(shown.slice(i, i + 2).map((p, j) => button(`${i + j + 1}. ${p.label}`, `fxr:${key}:${p.id}`)));
  }
  rows.push([button("➡️ تم‌های بعدی", `pv:${key}:${current + 1}`), button("📦 کل پک", `pk:${key}:menu`)]);
  await sendMessage(
    env.BOT_TOKEN,
    chatId,
    fits ? "🖼 <b>پیش‌نمایش</b> (شماره‌ها: بالا چپ، بالا راست، پایین چپ، پایین راست)" : "🖼 <b>پیش‌نمایش</b> (به ترتیب شماره)",
    { inline_keyboard: rows },
    fetchImpl,
    { replyToMessageId: replyTo, messageThreadId: threadId }
  );
}

function packMenu(key: string): TelegramInlineKeyboardMarkup {
  const rows = [];
  for (let i = 0; i < PALETTES.length; i += 2) {
    rows.push(PALETTES.slice(i, i + 2).map((p) => button(p.label, `pk:${key}:${p.id}`)));
  }
  return { inline_keyboard: rows };
}

/** Recolors up to 50 animated stickers of a set into a new pack owned by the person who asked. */
async function recolorPack(ctx: ExtrasContext, chatId: number, threadId: number | undefined, userId: number, source: Source, palette: VibePalette, retry: { data: string; replyTo?: number }) {
  const { env, fetchImpl } = ctx;
  const say = (text: string) => sendMessage(env.BOT_TOKEN, chatId, text, undefined, fetchImpl, { messageThreadId: threadId });
  if (!source.setName) return say("⚠️ این استیکر جزو هیچ پکی نیست.");
  const lock = String(userId);
  const waitLeft = (floodUntil.get(userId) || 0) - Date.now();
  // Asking again during a flood wait only makes Telegram extend it.
  if (waitLeft > 0) return say(`⏳ تلگرام هنوز اجازه نمی‌ده؛ حدود ${Math.ceil(waitLeft / 60_000)} دقیقه دیگه امتحان کن.`);
  if (busy.has(lock)) return say("⏳ پک قبلی‌ات هنوز در حال ساخته شدنه.");
  busy.add(lock);
  try {
    const started = Date.now();
    const set = await getStickerSet(env.BOT_TOKEN, source.setName, fetchImpl);
    const animated = set.stickers.filter((s) => s.is_animated);
    if (!animated.length) return await say("⚠️ این پک استیکر متحرک (.tgs) نداره.");
    const wanted = animated.slice(0, PACK_LIMIT);
    const progress = await sendMessage(env.BOT_TOKEN, chatId, `📦 در حال رنگ کردن ${wanted.length} استیکر…`, undefined, fetchImpl, { messageThreadId: threadId, replyToMessageId: retry.replyTo });
    const update = async (text: string) => {
      if (progress) await editMessageText(env.BOT_TOKEN, { chatId, messageId: progress.message_id, text }, fetchImpl).catch(() => false);
    };
    const parts = await ctx.partsFor(source.setName);
    const items: Array<{ bytes: Uint8Array; fileName: string; emoji: string }> = [];
    // Stop early enough to still upload the pack within the serverless time limit.
    for (let i = 0; i < wanted.length && Date.now() - started < 32_000; i += 6) {
      const done = await Promise.all(
        wanted.slice(i, i + 6).map(async (sticker, j) => {
          try {
            const lottie = await loadLottie(ctx, sticker.file_id);
            const bytes = await compressLottieToTgs(makeRainbowLottie(lottie, parts, { palette }).lottie);
            return bytes.byteLength <= 64 * 1024 ? { bytes, fileName: `s${i + j}.tgs`, emoji: sticker.emoji || "✨" } : null;
          } catch {
            return null;
          }
        })
      );
      for (const item of done) if (item) items.push(item);
      if (i && i % 18 === 0) await update(`📦 ${items.length} از ${wanted.length} آماده شد…`);
    }
    if (!items.length) return await update("⚠️ هیچ استیکری آماده نشد؛ دوباره امتحان کن.");
    const botName = await ctx.botUsername();
    const title = `${palette.name} • ${set.title}`.slice(0, 64);
    const name = buildUniqueSetName(userId, set.name, botName);
    try {
      await createNewStickerSet(env.BOT_TOKEN, { userId, name, title, stickerType: "regular", items }, fetchImpl);
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      const flood = /retry after (\d+)/i.exec(raw);
      if (flood) {
        const seconds = Number(flood[1]);
        floodUntil.set(userId, Date.now() + seconds * 1000);
        const text = `⏳ تلگرام ساخت پک رو موقتاً محدود کرده.\nحدود ${Math.ceil(seconds / 60)} دقیقه دیگه دکمه‌ی زیر رو بزن (زودتر نزن).`;
        if (progress) {
          await editMessageText(env.BOT_TOKEN, { chatId, messageId: progress.message_id, text, replyMarkup: { inline_keyboard: [[button("🔁 دوباره بساز", retry.data)]] } }, fetchImpl).catch(() => false);
        }
        return;
      }
      return await update(
        /PEER_ID_INVALID|user not found|blocked/i.test(raw)
          ? "⚠️ اول در پیوی ربات Start را بزن، بعد دوباره امتحان کن."
          : `⚠️ ساخت پک ناموفق بود: <code>${escapeHtml(raw.slice(0, 150))}</code>`
      );
    }
    const note = items.length < animated.length ? `\n(${items.length} استیکر از ${animated.length} استیکر متحرک)` : "";
    await update(`✅ <b>پک جدیدت آماده است</b>${note}\nhttps://t.me/addstickers/${name}`);
  } finally {
    busy.delete(lock);
  }
}

async function paletteFromPhoto(ctx: ExtrasContext, msg: TelegramMessage, sticker: TelegramMessage, hint: string) {
  const { env, fetchImpl } = ctx;
  const chatId = msg.chat.id;
  const threadId = msg.message_thread_id;
  const key = ctx.keyFor(chatId, sticker);
  if (!key) return;
  await sendChatAction(env.BOT_TOKEN, chatId, "typing", fetchImpl, threadId);
  const photo = [...msg.photo!].reverse().find((p) => p.width <= 800) || msg.photo![0];
  const bytes = await download(ctx, photo.file_id);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const palettes = await askVibePalettes(env, hint || "the colors of the attached photo", fetchImpl, { mimeType: "image/jpeg", base64: btoa(binary) });
  if (!palettes.length) {
    await sendMessage(env.BOT_TOKEN, chatId, "⚠️ الان نتونستم رنگ‌های عکس رو بخونم؛ کمی بعد دوباره امتحان کن.", undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
    return;
  }
  const hex = (p: VibePalette) => [p.body, p.outline, p.accent, p.light].map((h) => h.slice(1).toUpperCase()).join(":");
  const rows = palettes.map((p, i) => [button(`🎨 اعمال ${i + 1}`, `ws:apply:${hex(p)}`), button(`📦 کل پک ${i + 1}`, `pkp:${key}:${hex(p)}`)]);
  const lines = ["📷 <b>رنگ‌های عکس تو</b>", ...palettes.map((p, i) => `${i + 1}. ${escapeHtml(p.name)}`)];
  await sendMessage(env.BOT_TOKEN, chatId, lines.join("\n"), { inline_keyboard: rows }, fetchImpl, { replyToMessageId: sticker.message_id, messageThreadId: threadId });
}

async function challenge(ctx: ExtrasContext, msg: TelegramMessage, arg: string) {
  const { env, fetchImpl } = ctx;
  const chatId = msg.chat.id;
  const threadId = msg.message_thread_id;
  const userId = msg.from!.id;
  const say = (text: string) => sendMessage(env.BOT_TOKEN, chatId, text, undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: threadId });
  const { day, topic } = challengeDay();

  if (/^(top|برنده|نتیجه)$/i.test(arg)) {
    const board = await challenges.update(env, day, chatId, (b) => ({ ...b }), fetchImpl, false);
    const ranked = Object.values(board).sort((a, b) => b.voters.length - a.voters.length).slice(0, 5);
    if (!ranked.length) return say("هنوز کسی امروز شرکت نکرده. اولین نفر تو باش!");
    return say([`🏆 <b>چالش امروز: ${topic}</b>`, ...ranked.map((e, i) => `${i + 1}. ${escapeHtml(e.name)} — ❤️ ${e.voters.length}`)].join("\n"));
  }

  const sticker = msg.reply_to_message;
  const key = sticker?.sticker?.is_animated ? ctx.keyFor(chatId, sticker) : null;
  const source = key ? ctx.sourceFor(key, sticker) : null;
  if (!source) {
    return say(`🏁 <b>چالش امروز: ${topic}</b>\n\nروی یک استیکر متحرک ریپلای کن و بنویس <code>/challenge</code> (می‌تونی ایده‌ات رو هم بعدش بنویسی).\nبا ❤️ رأی بدین؛ نتیجه: <code>/challenge top</code>`);
  }
  const lock = `${chatId}:${userId}`;
  if (busy.has(lock)) return;
  busy.add(lock);
  try {
    const board = await challenges.update(env, day, chatId, (b) => ({ ...b }), fetchImpl, false);
    if (Object.values(board).some((e) => e.userId === userId)) return await say("امروز شرکت کردی؛ فردا با موضوع جدید برگرد 🙂");
    await sendChatAction(env.BOT_TOKEN, chatId, "choose_sticker", fetchImpl, threadId);
    // Free-text ideas go to AI only when the group lets this member use it.
    const idea = arg && (await ctx.mayUseAi(chatId, userId, msg.chat.title)) ? `${topic}. ${arg}` : topic;
    const palettes = await askVibePalettes(env, idea, fetchImpl);
    const palette = palettes[userId % (palettes.length || 1)] || PALETTES[userId % PALETTES.length].style.palette!;
    const recolored = makeRainbowLottie(await loadLottie(ctx, source.fileId), await ctx.partsFor(source.setName), { palette }).lottie;
    const sent = await sendSticker(
      env.BOT_TOKEN,
      { chatId, bytes: await compressLottieToTgs(recolored), emoji: source.emoji || "✨", messageThreadId: threadId, replyMarkup: { inline_keyboard: [[button("❤️ 0", "ch:v")]] } },
      fetchImpl
    );
    const name = [msg.from!.first_name, msg.from!.last_name].filter(Boolean).join(" ").slice(0, 40);
    if (sent) await challenges.update(env, day, chatId, (b) => void (b[String(sent.message_id)] = { userId, name, voters: [] }), fetchImpl);
    await say(`✅ ${escapeHtml(name)} وارد چالش «${topic}» شد.`);
  } finally {
    busy.delete(lock);
  }
}

/** Returns a result when the message belongs to one of these features, otherwise null. */
export async function handleExtrasMessage(ctx: ExtrasContext, msg: TelegramMessage): Promise<{ ok: true; handled: string } | null> {
  if (!msg.from) return null;
  const inGroup = msg.chat.type !== "private";
  const text = (msg.text || msg.caption || "").trim();
  const match = /^\/(recolorpack|preview|challenge|photo|vibe)(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/i.exec(text);
  const command = match?.[1].toLowerCase();
  const replied = msg.reply_to_message;
  const onSticker = Boolean(replied?.sticker?.is_animated);
  // In groups a photo counts only with an explicit command, to stay silent otherwise.
  const isPhoto = Boolean(msg.photo?.length) && onSticker && (!inGroup || command === "photo" || command === "vibe");
  if (!isPhoto && (!command || command === "vibe")) return null;
  if (match?.[2]) {
    const botName = (await ctx.botUsername()).replace(/^@/, "");
    if (botName && match[2].toLowerCase() !== botName.toLowerCase()) return null;
  }
  if (inGroup && !(await ctx.groupEnabled(msg.chat.id, msg.chat.title))) return { ok: true, handled: "group_disabled" };

  const { env, fetchImpl } = ctx;
  const say = (message: string) =>
    sendMessage(env.BOT_TOKEN, msg.chat.id, message, undefined, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: msg.message_thread_id });
  try {
    if (isPhoto) {
      if (inGroup && !(await ctx.mayUseAi(msg.chat.id, msg.from.id, msg.chat.title))) {
        await say("🛡 ساخت تم با AI در این گروه فقط برای ادمین‌ها فعاله.");
      } else {
        await paletteFromPhoto(ctx, msg, replied!, (match ? match[3] : msg.caption) || "");
      }
      return { ok: true, handled: "photo_palette" };
    }
    if (command === "challenge") {
      if (!inGroup) await say("🏁 چالش روزانه مخصوص گروه‌هاست. ربات رو به گروهت اضافه کن و <code>/challenge</code> بزن.");
      else await challenge(ctx, msg, (match![3] || "").trim());
      return { ok: true, handled: "challenge" };
    }
    if (command === "photo") {
      await say("📷 روی یک استیکر متحرک ریپلای کن و یک عکس بفرست (در گروه با کپشن <code>/photo</code>).");
      return { ok: true, handled: "photo_usage" };
    }
    const key = onSticker ? ctx.keyFor(msg.chat.id, replied!) : null;
    const source = key ? ctx.sourceFor(key, replied) : null;
    if (!key || !source) {
      await say(`روی یک استیکر متحرک ریپلای کن و <code>/${command}</code> بفرست.`);
    } else if (command === "preview") {
      if (Date.now() - (lastPreview.get(msg.chat.id) || 0) >= 8000) {
        lastPreview.set(msg.chat.id, Date.now());
        await sendPreview(ctx, msg.chat.id, msg.message_thread_id, key, source, 0, replied!.message_id);
      }
    } else {
      await sendMessage(env.BOT_TOKEN, msg.chat.id, "📦 <b>کل پک با کدوم تم رنگ بشه؟</b>", packMenu(key), fetchImpl, { replyToMessageId: replied!.message_id, messageThreadId: msg.message_thread_id });
    }
    return { ok: true, handled: `extras_${command}` };
  } catch {
    await say("⚠️ انجام این کار ناموفق بود؛ دوباره امتحان کن.");
    return { ok: true, handled: "extras_failed" };
  }
}

export async function handleExtrasCallback(
  ctx: ExtrasContext,
  cq: { id: string; data?: string; from: { id: number }; message?: TelegramMessage }
): Promise<{ ok: true; handled: string } | null> {
  const data = cq.data || "";
  if (!/^(pv|pk|pkp|ch):/.test(data) || !cq.message) return null;
  const { env, fetchImpl } = ctx;
  const chatId = cq.message.chat.id;
  const threadId = cq.message.message_thread_id;
  const answer = (text?: string, showAlert = false) =>
    answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text, showAlert }, fetchImpl).catch(() => undefined);
  const [kind, key, ...rest] = data.split(":");
  try {
    if (kind === "ch") {
      const messageId = cq.message.message_id;
      const count = await challenges.update(env, challengeDay().day, chatId, (board) => {
        const entry = board[String(messageId)];
        if (!entry || entry.userId === cq.from.id) return entry ? -2 : -1;
        const at = entry.voters.indexOf(cq.from.id);
        if (at >= 0) entry.voters.splice(at, 1);
        else entry.voters.push(cq.from.id);
        return entry.voters.length;
      }, fetchImpl);
      if (count === -1) await answer("این چالش تموم شده.", true);
      else if (count === -2) await answer("به کار خودت نمی‌تونی رأی بدی 🙂");
      else {
        await answer("ثبت شد ❤️");
        await fetchImpl(`https://api.telegram.org/bot${env.BOT_TOKEN}/editMessageReplyMarkup`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [[button(`❤️ ${count}`, "ch:v")]] } }),
        });
      }
      return { ok: true, handled: "challenge_vote" };
    }

    if (ctx.groupEnabled && cq.message.chat.type !== "private" && !(await ctx.groupEnabled(chatId, cq.message.chat.title))) {
      await answer("ربات در این گروه خاموشه.", true);
      return { ok: true, handled: "group_disabled" };
    }
    const source = ctx.sourceFor(key, cq.message.reply_to_message);
    if (!source) {
      await answer("استیکر اصلی پیدا نشد؛ دوباره بفرستش.", true);
      return { ok: true, handled: "extras_no_source" };
    }
    if (kind === "pv") {
      if (Date.now() - (lastPreview.get(chatId) || 0) < 8000) {
        await answer("⏳ چند ثانیه صبر کن");
      } else {
        lastPreview.set(chatId, Date.now());
        await answer("در حال ساخت پیش‌نمایش…");
        await sendPreview(ctx, chatId, threadId, key, source, Number(rest[0]) || 0, cq.message.message_id);
      }
      return { ok: true, handled: "preview" };
    }
    if (kind === "pk" && rest[0] === "menu") {
      await answer();
      await sendMessage(env.BOT_TOKEN, chatId, "📦 <b>کل پک با کدوم تم رنگ بشه؟</b>", packMenu(key), fetchImpl, { messageThreadId: threadId });
      return { ok: true, handled: "pack_menu" };
    }
    const custom = kind === "pkp" && rest.length === 4 && rest.every((h) => /^[0-9A-F]{6}$/.test(h));
    const palette: VibePalette | undefined = custom
      ? { name: "تم من", body: `#${rest[0]}`, outline: `#${rest[1]}`, accent: `#${rest[2]}`, light: `#${rest[3]}` }
      : PALETTES.find((p) => p.id === rest[0])?.style.palette;
    if (!palette) return { ok: true, handled: "pack_unknown" };
    await answer("ساخت پک شروع شد…");
    await recolorPack(ctx, chatId, threadId, cq.from.id, source, palette, { data, replyTo: cq.message.reply_to_message?.message_id });
    return { ok: true, handled: "pack_recolor" };
  } catch {
    await answer("انجام نشد؛ دوباره امتحان کن.", true);
    return { ok: true, handled: "extras_failed" };
  }
}
