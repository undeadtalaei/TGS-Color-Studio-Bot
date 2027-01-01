/** "Color workshop" game: one lucky spin a day, collectible cards, points, ranks and a group leaderboard. */
import { sourceLink } from "./card-source.js";
import { challengeDay, type ExtrasContext, type Source } from "./extras.js";
import { makeRainbowLottie, type FxStyle } from "./fx.js";
import { recolorPack } from "./extras.js";
import { levelOf, ownedThemes, pickLocked, pointsForLevel, RARITY_ICONS, themeById, THEMES, TOTAL_THEMES, type Theme } from "./themes.js";
import { openJson, sealJson } from "./private-store.js";
import { compressLottieToTgs, decompressTgsToLottie } from "./tgs-analyzer.js";
import { answerCallbackQuery, editMessageText, escapeHtml, fetchTelegramFileStream, getFileMeta, sendChatAction, sendMessage, sendSticker, type FetchLike } from "./telegram-api.js";
import type { AppEnv, TelegramMessage } from "./types.js";

export type Player = { name: string; points: number; streak: number; last: string; counts: number[]; best: number; bestName: string; chats: number[]; owned?: string[]; challengeWins?: number };
export type GameData = { serial: number; players: Record<string, Player> };
type User = { id: number; first_name?: string; last_name?: string };

export const RARITIES = [
  { label: "⚪️ معمولی", chance: 0.6, points: 5, lines: ["بد نشد! فردا شانس بیشتری داری.", "کلاسیک همیشه جواب می‌ده.", "تمیز و مرتب، مثل روز اول."] },
  { label: "🔵 کمیاب", chance: 0.28, points: 15, lines: ["اوه، این یکی داره تکون می‌خوره!", "کم پیدا می‌شه، قدرشو بدون.", "گروه رو روشن کردی ✨"] },
  { label: "🟣 حماسی", chance: 0.1, points: 40, lines: ["وااای! اینو باید قاب کرد.", "کمتر کسی اینو دیده.", "رنگ‌ها امروز طرف توئن 🔮"] },
  { label: "🟡 افسانه‌ای", chance: 0.02, points: 150, lines: ["همه دست نگه دارن… افسانه متولد شد! 👑", "دو درصدی‌ها سلام می‌کنن 🐉"] },
];

const RANKS: Array<[number, string]> = [[0, "🐣 تازه‌کار"], [50, "🖌 رنگ‌باز"], [150, "🎨 هنرمند"], [400, "⚗️ کیمیاگر"], [1000, "👑 استاد رنگ"]];

export function rankOf(points: number): { title: string; next?: number; bar: string } {
  let i = 0;
  while (i + 1 < RANKS.length && points >= RANKS[i + 1][0]) i++;
  const next = RANKS[i + 1]?.[0];
  const filled = next ? Math.floor(((points - RANKS[i][0]) / (next - RANKS[i][0])) * 10) : 10;
  return { title: RANKS[i][1], next, bar: "▰".repeat(filled) + "▱".repeat(10 - filled) };
}

export function rollRarity(random = Math.random()): number {
  let left = random;
  for (let i = RARITIES.length - 1; i > 0; i--) {
    if (left < RARITIES[i].chance) return i;
    left -= RARITIES[i].chance;
  }
  return 0;
}

const FILE = "assets/game.json";
let memory: GameData = { serial: 0, players: {} };

export async function updateGame<T>(env: AppEnv, fetchImpl: FetchLike, change: (data: GameData) => T, write = true): Promise<T> {
  const repo = (env.GITHUB_REPO || "undeadtalaei/TGS-Color-Studio").trim();
  const branch = (env.GITHUB_BRANCH || "main").trim();
  const url = `https://api.github.com/repos/${repo}/contents/${FILE}`;
  const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "tgs-color-studio-bot" };
  for (let attempt = 0; ; attempt++) {
    let data = structuredClone(memory);
    let sha: string | undefined;
    if (env.GITHUB_TOKEN) {
      const res = await fetchImpl(`${url}?ref=${encodeURIComponent(branch)}`, { headers, cache: "no-store" });
      if (res.ok) {
        const file = (await res.json()) as { sha: string; content: string };
        sha = file.sha;
        data = (await openJson(JSON.parse(atob(file.content.replace(/\s/g, ""))), env.BOT_TOKEN)) as GameData;
      } else if (res.status !== 404) {
        throw new Error("game store unavailable"); // never overwrite scores we could not read
      }
    }
    const result = change(data);
    if (!write) return result;
    if (env.GITHUB_TOKEN) {
      const content = btoa(await sealJson(data, env.BOT_TOKEN));
      const res = await fetchImpl(url, { method: "PUT", headers, body: JSON.stringify({ message: "chore(bot): update game scores", content, branch, sha }) });
      if (!res.ok) {
        if (attempt >= 3 || (res.status !== 409 && res.status !== 422)) throw new Error("game not saved");
        continue;
      }
    }
    memory = data;
    return result;
  }
}

const yesterdayOf = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const nameOf = (u: User) => [u.first_name, u.last_name].filter(Boolean).join(" ").slice(0, 32) || "ناشناس";
const lastUse = new Map<number, number>();
const ALREADY = "امروز چرخوندی! فردا دوباره بیا 😌";

/** Spins once a day. The day is claimed first and given back if the sticker cannot be made. */
export async function spin(
  ctx: ExtrasContext,
  chat: { id: number; type: string },
  threadId: number | undefined,
  user: User,
  key: string,
  source: Source,
  random = Math.random
): Promise<"spun" | "already" | "failed"> {
  const { env, fetchImpl } = ctx;
  const { day } = challengeDay();
  const rarity = rollRarity(random());
  const claim = await updateGame(env, fetchImpl, (data) => {
    const player = (data.players[String(user.id)] ||= { name: "", points: 0, streak: 0, last: "", counts: [0, 0, 0, 0], best: -1, bestName: "", chats: [] });
    if (player.last === day) return null;
    const before = structuredClone(player);
    player.owned ||= [];
    const look = pickLocked(player.owned, rarity, random) || ownedThemes(player.owned)[0];
    if (!player.owned.includes(look.id) && !look.free) player.owned.push(look.id);
    player.streak = player.last === yesterdayOf(day) ? player.streak + 1 : 1;
    const gained = RARITIES[rarity].points + Math.min(10, (player.streak - 1) * 2);
    Object.assign(player, { name: nameOf(user), last: day, points: player.points + gained });
    player.counts = Array.isArray(player.counts) && player.counts.length === 4 ? player.counts : [0, 0, 0, 0];
    player.counts[look.rarity] = (Number(player.counts[look.rarity]) || 0) + 1;
    if (look.rarity >= (player.best ?? -1)) Object.assign(player, { best: look.rarity, bestName: look.name });
    if (chat.type !== "private") player.chats = [chat.id, ...player.chats.filter((id) => id !== chat.id)].slice(0, 5);
    // Every new level brings two bonus themes.
    const gifts: Theme[] = [];
    for (let level = levelOf(before.points); level < levelOf(player.points); level++) {
      for (let i = 0; i < 2; i++) {
        const gift = pickLocked(player.owned, null, random);
        if (gift) {
          player.owned.push(gift.id);
          gifts.push(gift);
        }
      }
    }
    data.serial++;
    return { look, gifts, before, gained, serial: data.serial, player: structuredClone(player) };
  });
  if (!claim) return "already";

  const { look, gifts } = claim;
  try {
    await sendTheme(ctx, chat.id, threadId, source, look, key);
  } catch {
    await updateGame(env, fetchImpl, (data) => void (data.players[String(user.id)] = claim.before));
    return "failed";
  }

  const { player } = claim;
  const lines = RARITIES[rarity].lines;
  const rank = rankOf(player.points);
  const card = [
    `🎁 تم جدید: ${RARITIES[look.rarity].label}  <b>${look.name}</b>`,
    `<i>${lines[claim.serial % lines.length]}</i>`,
    "",
    `👤 ${escapeHtml(player.name)}  •  کارت #${claim.serial}`,
    `💎 +${claim.gained} امتیاز${player.streak > 1 ? `  •  🔥 ${player.streak} روز پشت هم` : ""}`,
    `⭐️ لول ${levelOf(player.points)}  •  ${rank.title}`,
    `📚 کلکسیون: ${ownedThemes(player.owned).length} از ${TOTAL_THEMES}`,
    ...(gifts.length ? [`\n🆙 <b>لول بالا رفت!</b> هدیه: ${gifts.map((g) => g.name).join("، ")}`] : []),
    ...(rankOf(claim.before.points).title !== rank.title ? [`\n🎉 <b>لقب جدید: ${rank.title}</b>`] : []),
  ].join("\n");
  const again = { inline_keyboard: [[{ text: "🎨 تم‌های من", callback_data: `th:${key}:0:s` }, { text: "🎰 منم می‌چرخونم", callback_data: `sp:${key}` }]] };
  await sendMessage(env.BOT_TOKEN, chat.id, card + sourceLink(source.fileId, source.setName), again, fetchImpl, { messageThreadId: threadId });
  return "spun";
}

function nextSpinCountdown(now = Date.now()): string {
  const tehranMs = (now + 3.5 * 3600_000) % 86_400_000;
  const remainingMin = Math.max(1, Math.ceil((86_400_000 - tehranMs) / 60_000));
  const hours = Math.floor(remainingMin / 60);
  const mins = remainingMin % 60;
  if (hours > 0 && mins > 0) return `${hours} ساعت و ${mins} دقیقه دیگر`;
  if (hours > 0) return `${hours} ساعت دیگر`;
  return `${mins} دقیقه دیگر`;
}

export async function profileText(ctx: ExtrasContext, user: User, chat?: { id: number; type: string }, now = Date.now()): Promise<string> {
  const [players, personalPack] = await Promise.all([
    updateGame(ctx.env, ctx.fetchImpl, (d) => structuredClone(d.players), false),
    ctx.personalPackFor ? ctx.personalPackFor(user.id).catch(() => undefined) : Promise.resolve(undefined),
  ]);
  const userKey = String(user.id);
  const player = players[userKey];
  const points = Math.max(0, Number(player?.points) || 0);
  const counts = Array.isArray(player?.counts) ? player.counts.map((c) => Math.max(0, Number(c) || 0)) : [0, 0, 0, 0];
  const totalSpins = counts.reduce((sum, n) => sum + n, 0);
  const challengeWins = Math.max(0, Number(player?.challengeWins) || 0);
  const owned = ownedThemes(player?.owned);
  const hasProgress = Boolean(
    player &&
      (player.last || points > 0 || totalSpins > 0 || challengeWins > 0 || (player.owned?.length ?? 0) > 0)
  );
  if (!hasProgress && !personalPack) {
    return [
      "هنوز کارتی نداری! روی یک استیکر متحرک ریپلای کن و <code>/spin</code> بزن 🎰",
      `🎨 ${owned.length} تم رایگان از الان با <code>/themes</code> برات بازه.`,
    ].join("\n");
  }

  const displayName = nameOf(user) !== "ناشناس" ? nameOf(user) : player?.name || "ناشناس";
  const rank = rankOf(points);
  const level = levelOf(points);
  const levelStart = pointsForLevel(level);
  const levelEnd = pointsForLevel(level + 1);
  const levelFilled =
    levelEnd > levelStart
      ? Math.max(0, Math.min(10, Math.floor(((points - levelStart) / (levelEnd - levelStart)) * 10)))
      : 10;
  const levelBar = "▰".repeat(levelFilled) + "▱".repeat(10 - levelFilled);

  const today = challengeDay(now).day;
  const activeStreak =
    player?.last === today || player?.last === yesterdayOf(today)
      ? Math.max(0, Number(player?.streak) || 0)
      : 0;
  const streakBonus = Math.min(10, Math.max(0, activeStreak - 1) * 2);

  const globalRanked = Object.entries(players)
    .filter(([, p]) => (Number(p?.points) || 0) > 0)
    .sort(([, a], [, b]) => (Number(b.points) || 0) - (Number(a.points) || 0));
  const globalIndex = globalRanked.findIndex(([id]) => id === userKey);

  let groupRankLine = "";
  if (chat && chat.type !== "private") {
    const groupRanked = Object.entries(players)
      .filter(([, p]) => Array.isArray(p?.chats) && p.chats.includes(chat.id))
      .sort(([, a], [, b]) => (Number(b.points) || 0) - (Number(a.points) || 0));
    const groupIndex = groupRanked.findIndex(([id]) => id === userKey);
    if (groupIndex >= 0) {
      groupRankLine = `🏆 رتبه در این گروه: <b>#${groupIndex + 1}</b> از ${groupRanked.length}`;
    }
  }
  const globalRankLine = globalIndex >= 0 ? `🌍 رتبه کل: <b>#${globalIndex + 1}</b> از ${globalRanked.length}` : "";
  const rankLines = [groupRankLine, globalRankLine].filter(Boolean);

  const rarityLines = RARITIES.map((r, i) => {
    const have = owned.filter((t) => t.rarity === i).length;
    const total = THEMES.filter((t) => t.rarity === i).length;
    return `${r.label}: ${have} از ${total}`;
  }).reverse();

  const earned = owned.filter((t) => !t.free);
  const recordedBest = player?.bestName ? THEMES.find((t) => t.name === player.bestName) : undefined;
  const bestTheme =
    earned[0] && (!recordedBest || earned[0].rarity > recordedBest.rarity)
      ? earned[0]
      : recordedBest || earned[0];

  const packLine = personalPack?.name
    ? `📦 پک شخصی: <a href="https://t.me/addstickers/${personalPack.name}">${escapeHtml(personalPack.title)}</a> (${personalPack.count} استیکر)`
    : ctx.personalPackFor
      ? "📦 پک شخصی: هنوز نساختی (روی استیکر رنگ‌شده <code>/save</code> بزن)"
      : "";

  return [
    `🎴 <b>${escapeHtml(displayName)}</b>`,
    `${rank.title}${rank.next ? `  •  ${rank.next - points} تا لقب بعدی` : "  •  حداکثر لقب"}`,
    `⭐️ لول ${level}  •  ${points} / ${levelEnd} امتیاز`,
    `${levelBar}  (هر لول جدید = ۲ تم هدیه)`,
    ...(rankLines.length ? ["", ...rankLines] : []),
    "",
    `📚 کلکسیون تم‌ها: <b>${owned.length}</b> از ${TOTAL_THEMES}  (🔒 ${TOTAL_THEMES - owned.length})`,
    ...rarityLines,
    "",
    `✨ بهترین تم: ${bestTheme ? `${RARITY_ICONS[bestTheme.rarity]} ${bestTheme.name}` : "—"}`,
    `🔥 استریک فعال: ${activeStreak} روز${streakBonus > 0 ? ` (+${streakBonus} بونوس)` : ""}`,
    `🎰 کل چرخش‌ها: ${totalSpins}${challengeWins > 0 ? `  •  🥇 برد چالش: ${challengeWins}` : ""}`,
    ...(packLine ? [packLine] : []),
    player?.last === today
      ? `⏳ چرخش بعدی: ${nextSpinCountdown(now)}`
      : "🎰 چرخش امروزت آماده است! (ریپلای + <code>/spin</code>)",
  ].join("\n");
}

async function topText(ctx: ExtrasContext, chatId: number): Promise<string> {
  const players = await updateGame(ctx.env, ctx.fetchImpl, (d) => Object.values(d.players).filter((p) => p.chats.includes(chatId)), false);
  if (!players.length) return "جدول هنوز خالیه! اولین نفر باش: ریپلای روی استیکر + <code>/spin</code>";
  const medals = ["🥇", "🥈", "🥉"];
  const rows = players.sort((a, b) => b.points - a.points).slice(0, 10);
  return ["🏆 <b>استادهای رنگ این گروه</b>", "", ...rows.map((p, i) => `${medals[i] || `${i + 1}.`} ${escapeHtml(p.name)} — ${p.points}  ${rankOf(p.points).title.split(" ")[0]}`)].join("\n");
}

/** Renders one theme onto the sticker, lighter when Telegram's 64 KB limit asks for it. */
async function sendTheme(ctx: ExtrasContext, chatId: number, threadId: number | undefined, source: Source, theme: Theme, key?: string) {
  const { env, fetchImpl } = ctx;
  await sendChatAction(env.BOT_TOKEN, chatId, "choose_sticker", fetchImpl, threadId);
  const meta = await getFileMeta(env.BOT_TOKEN, source.fileId, fetchImpl);
  const res = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path || "", fetchImpl);
  if (!res.ok) throw new Error("download failed");
  const original = await decompressTgsToLottie(new Uint8Array(await res.arrayBuffer()));
  const parts = await ctx.partsFor(source.setName);
  let bytes = await compressLottieToTgs(makeRainbowLottie(original, parts, theme.style).lottie);
  if (bytes.byteLength > 64 * 1024) bytes = await compressLottieToTgs(makeRainbowLottie(original, parts, { ...theme.style, lite: true }).lottie);
  if (bytes.byteLength > 64 * 1024) throw new Error("too large");
  const replyMarkup = key
    ? {
        inline_keyboard: [
          [{ text: "🎨 تم‌ها", callback_data: `th:${key}:0:s` }, { text: "🎰 شانس امروز", callback_data: `sp:${key}` }],
          [{ text: "⚖️ با / بدون تحلیل", callback_data: `cmp:${key}:${theme.id}` }, { text: "🧠 تحلیل", callback_data: `an:${key}` }],
        ],
      }
    : undefined;
  await sendSticker(env.BOT_TOKEN, { chatId, bytes, emoji: source.emoji || "✨", messageThreadId: threadId, replyMarkup }, fetchImpl);
}

const PER_PAGE = 8;

/** The player's unlocked themes; mode "p" applies the chosen one to the whole pack. */
async function collection(ctx: ExtrasContext, user: User, key: string, page: number, mode: string) {
  const player = await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players[String(user.id)], false);
  const themes = ownedThemes(player?.owned);
  const pages = Math.max(1, Math.ceil(themes.length / PER_PAGE));
  const current = ((page % pages) + pages) % pages;
  const shown = themes.slice(current * PER_PAGE, (current + 1) * PER_PAGE);
  const button = (text: string, data: string) => ({ text, callback_data: data.slice(0, 64) });
  const rows = [];
  for (let i = 0; i < shown.length; i += 2) {
    rows.push(shown.slice(i, i + 2).map((t) => button(`${RARITY_ICONS[t.rarity]} ${t.name}`, `${mode === "p" ? "tp" : "tu"}:${key}:${t.id}`)));
  }
  if (pages > 1) rows.push([button("◀️", `th:${key}:${current - 1}:${mode}`), button(`${current + 1}/${pages}`, "nav:noop"), button("▶️", `th:${key}:${current + 1}:${mode}`)]);
  rows.push([
    mode === "p" ? button("🖼 روی همین استیکر", `th:${key}:0:s`) : button("📦 روی کل پک", `th:${key}:0:p`),
    button("🎰 تم جدید", `sp:${key}`),
  ]);
  rows.push([button("🧠 تحلیل پک", `an:${key}`), button("✖️ بستن", "nav:close")]);
  const text = [
    `🎨 <b>تم‌های ${escapeHtml(nameOf(user))}</b>${mode === "p" ? " (کل پک)" : ""}`,
    `باز شده: ${themes.length} از ${TOTAL_THEMES}  •  🔒 ${TOTAL_THEMES - themes.length}`,
    "تم‌های بیشتر: /spin روزانه و لول‌آپ",
  ].join("\n");
  return { text, replyMarkup: { inline_keyboard: rows } };
}

export async function handleGameMessage(ctx: ExtrasContext, msg: TelegramMessage): Promise<{ ok: true; handled: string } | null> {
  const match = /^\/(spin|me|top|themes|fx|pulse|preview|recolorpack)(?:@([A-Za-z0-9_]+))?(?:\s|$)/i.exec((msg.text || "").trim());
  if (!match || !msg.from) return null;
  if (match[2]) {
    const botName = (await ctx.botUsername()).replace(/^@/, "");
    if (botName && match[2].toLowerCase() !== botName.toLowerCase()) return null;
  }
  const inGroup = msg.chat.type !== "private";
  if (inGroup && !(await ctx.groupEnabled(msg.chat.id, msg.chat.title))) return { ok: true, handled: "group_disabled" };
  const command = match[1].toLowerCase();
  const say = (text: string) => sendMessage(ctx.env.BOT_TOKEN, msg.chat.id, text, undefined, ctx.fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: msg.message_thread_id });
  try {
    if (command === "me") await say(await profileText(ctx, msg.from, msg.chat));
    else if (command === "top") await say(inGroup ? await topText(ctx, msg.chat.id) : "🏆 جدول امتیازها مخصوص گروه‌هاست؛ منو به گروهت اضافه کن!");
    else if (command !== "spin") {
      const replied = msg.reply_to_message;
      const key = replied?.sticker?.is_animated ? ctx.keyFor(msg.chat.id, replied) : null;
      if (!key) await say("روی یک استیکر متحرک ریپلای کن و <code>/themes</code> بزن 🎨");
      else {
        const view = await collection(ctx, msg.from, key, 0, command === "recolorpack" ? "p" : "s");
        const sticker = replied!.sticker!;
        await sendMessage(ctx.env.BOT_TOKEN, msg.chat.id, view.text + sourceLink(sticker.file_id, sticker.set_name), view.replyMarkup, ctx.fetchImpl, { replyToMessageId: replied!.message_id, messageThreadId: msg.message_thread_id });
      }
    } else {
      const replied = msg.reply_to_message;
      const key = replied?.sticker?.is_animated ? ctx.keyFor(msg.chat.id, replied) : null;
      const source = key ? ctx.sourceFor(key, replied) : null;
      if (!key || !source) await say("🎰 <b>شانس رنگ روزانه</b>\nروی یک استیکر متحرک ریپلای کن و <code>/spin</code> بزن.\nکارت من: <code>/me</code> • جدول گروه: <code>/top</code>");
      else {
        const result = await spin(ctx, msg.chat, msg.message_thread_id, msg.from, key, source);
        if (result === "already") await say(ALREADY);
        if (result === "failed") await say("⚠️ این استیکر رنگ نشد؛ چرخشت محفوظه، یکی دیگه رو امتحان کن.");
      }
    }
  } catch {
    await say("⚠️ کارگاه رنگ الان در دسترس نیست؛ کمی بعد دوباره امتحان کن.");
  }
  return { ok: true, handled: `game_${command}` };
}

export async function handleGameCallback(
  ctx: ExtrasContext,
  cq: { id: string; data?: string; from: User; message?: TelegramMessage }
): Promise<{ ok: true; handled: string } | null> {
  if (!cq.data || !/^(sp|th|tu|tp|fx|fxr|pv|pk):/.test(cq.data) || !cq.message) return null;
  const answer = (text?: string, showAlert = false) =>
    answerCallbackQuery(ctx.env.BOT_TOKEN, { callbackQueryId: cq.id, text, showAlert }, ctx.fetchImpl).catch(() => undefined);
  const chat = cq.message.chat;
  try {
    if (chat.type !== "private" && !(await ctx.groupEnabled(chat.id, chat.title))) {
      await answer("ربات در این گروه خاموشه.", true);
      return { ok: true, handled: "group_disabled" };
    }
    const [kind, key, arg, mode] = cq.data.split(":");
    const source = ctx.sourceFor(key, cq.message.reply_to_message) || ctx.sourceFor(key, cq.message);
    if (!source) {
      await answer("استیکر اصلی پیدا نشد؛ با /spin روی یک استیکر امتحان کن.", true);
      return { ok: true, handled: "game_no_source" };
    }
    if (kind !== "sp" && kind !== "tu" && kind !== "tp") {
      // Paging edits the list; every older effect button now opens the collection.
      const paging = kind === "th" && (cq.message.text || "").startsWith("🎨");
      const view = await collection(ctx, cq.from, key, paging ? Number(arg) : 0, mode || (arg === "menu" && kind === "pk" ? "p" : "s"));
      const text = view.text + sourceLink(source.fileId, source.setName);
      await answer();
      if (paging) await editMessageText(ctx.env.BOT_TOKEN, { chatId: chat.id, messageId: cq.message.message_id, text, replyMarkup: view.replyMarkup }, ctx.fetchImpl).catch(() => false);
      else await sendMessage(ctx.env.BOT_TOKEN, chat.id, text, view.replyMarkup, ctx.fetchImpl, { replyToMessageId: cq.message.message_id, messageThreadId: cq.message.message_thread_id });
      return { ok: true, handled: "themes_list" };
    }
    if (kind !== "sp") {
      const theme = themeById(arg);
      const owner = await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players[String(cq.from.id)], false);
      if (!theme || !ownedThemes(owner?.owned).includes(theme)) {
        await answer("🔒 این تم هنوز برات باز نشده؛ با /spin جمعش کن.", true);
        return { ok: true, handled: "theme_locked" };
      }
      if (Date.now() - (lastUse.get(cq.from.id) || 0) < 4000) {
        await answer("⏳ چند ثانیه صبر کن");
        return { ok: true, handled: "theme_cooldown" };
      }
      lastUse.set(cq.from.id, Date.now());
      await answer(`${theme.name} …`);
      if (kind === "tp") await recolorPack(ctx, chat.id, cq.message.message_thread_id, cq.from.id, source, { name: theme.name }, theme.style);
      else await sendTheme(ctx, chat.id, cq.message.message_thread_id, source, theme, key);
      return { ok: true, handled: "theme_applied" };
    }
    // Telegram accepts one answer per tap, so check the day before saying "spinning".
    const player = await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players[String(cq.from.id)], false);
    if (player?.last === challengeDay().day) {
      await answer(ALREADY, true);
      return { ok: true, handled: "game_already" };
    }
    await answer("🎰 در حال چرخیدن…");
    await spin(ctx, chat, cq.message.message_thread_id, cq.from, key, source);
  } catch {
    await answer("انجام نشد؛ دوباره امتحان کن.", true);
  }
  return { ok: true, handled: "game_spin" };
}
