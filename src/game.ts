/** "Color workshop" game: one lucky spin a day, collectible cards, points, ranks and a group leaderboard. */
import { sourceLink } from "./card-source.js";
import { challengeDay, type ExtrasContext, type Source } from "./extras.js";
import { FX_PRESETS, makeRainbowLottie, type FxStyle } from "./fx.js";
import { openJson, sealJson } from "./private-store.js";
import { compressLottieToTgs, decompressTgsToLottie } from "./tgs-analyzer.js";
import { answerCallbackQuery, escapeHtml, fetchTelegramFileStream, getFileMeta, sendChatAction, sendMessage, sendSticker, type FetchLike } from "./telegram-api.js";
import type { AppEnv, TelegramMessage } from "./types.js";

export type Player = { name: string; points: number; streak: number; last: string; counts: number[]; best: number; bestName: string; chats: number[] };
export type GameData = { serial: number; players: Record<string, Player> };
type User = { id: number; first_name?: string; last_name?: string };
type Look = { name: string; styles: FxStyle[] };

export const RARITIES = [
  { label: "⚪️ معمولی", chance: 0.6, points: 5, lines: ["بد نشد! فردا شانس بیشتری داری.", "کلاسیک همیشه جواب می‌ده.", "تمیز و مرتب، مثل روز اول."] },
  { label: "🔵 کمیاب", chance: 0.28, points: 15, lines: ["اوه، این یکی داره تکون می‌خوره!", "کم پیدا می‌شه، قدرشو بدون.", "گروه رو روشن کردی ✨"] },
  { label: "🟣 حماسی", chance: 0.1, points: 40, lines: ["وااای! اینو باید قاب کرد.", "کمتر کسی اینو دیده.", "رنگ‌ها امروز طرف توئن 🔮"] },
  { label: "🟡 افسانه‌ای", chance: 0.02, points: 150, lines: ["همه دست نگه دارن… افسانه متولد شد! 👑", "دو درصدی‌ها سلام می‌کنن 🐉"] },
];

const secret = (name: string, body: string, outline: string, accent: string, light: string): FxStyle => ({ palette: { name, body, outline, accent, light } });
const presets = (ids: string[]): Look[] =>
  ids.map((id) => {
    const p = FX_PRESETS.find((x) => x.id === id)!;
    return { name: p.label, styles: [p.style] };
  });

/** Each rarity has its own looks; legendary ones are animated on top of a secret palette. */
const LOOKS: Look[][] = [
  presets(["sunset", "sea", "forest", "night", "love", "ice"]),
  presets(["rainbow", "disco", "pulse"]),
  [
    { name: "🏆 طلای ناب", styles: [secret("طلا", "#F5C542", "#7A4E00", "#FFF1A8", "#FFFBE0")] },
    { name: "🔮 ابسیدین", styles: [secret("ابسیدین", "#3B2E5A", "#0E0A1F", "#C77DFF", "#E9D5FF")] },
    { name: "🦄 مروارید", styles: [secret("مروارید", "#C9B8FF", "#5B4A99", "#8EF0E0", "#FFE3F6")] },
  ],
  [
    { name: "👑 طلای زنده", styles: [secret("طلا", "#FFC61A", "#6B3F00", "#FF6B35", "#FFF6BF"), { pulse: true }] },
    { name: "🐉 اژدهای نئون", styles: [secret("اژدها", "#00E5A8", "#0A1E4D", "#FF2BD6", "#D6FFF4"), { disco: true, lite: true }] },
  ],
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
  const look = LOOKS[rarity][Math.floor(random() * LOOKS[rarity].length)];
  const claim = await updateGame(env, fetchImpl, (data) => {
    const player = (data.players[String(user.id)] ||= { name: "", points: 0, streak: 0, last: "", counts: [0, 0, 0, 0], best: -1, bestName: "", chats: [] });
    if (player.last === day) return null;
    const before = structuredClone(player);
    player.streak = player.last === yesterdayOf(day) ? player.streak + 1 : 1;
    const gained = RARITIES[rarity].points + Math.min(10, (player.streak - 1) * 2);
    Object.assign(player, { name: nameOf(user), last: day, points: player.points + gained });
    player.counts[rarity]++;
    if (rarity >= player.best) Object.assign(player, { best: rarity, bestName: look.name });
    if (chat.type !== "private") player.chats = [chat.id, ...player.chats.filter((id) => id !== chat.id)].slice(0, 5);
    data.serial++;
    return { before, gained, serial: data.serial, player: structuredClone(player) };
  });
  if (!claim) return "already";

  try {
    await sendChatAction(env.BOT_TOKEN, chat.id, "choose_sticker", fetchImpl, threadId);
    const meta = await getFileMeta(env.BOT_TOKEN, source.fileId, fetchImpl);
    const res = await fetchTelegramFileStream(env.BOT_TOKEN, meta.file_path || "", fetchImpl);
    if (!res.ok) throw new Error("download failed");
    const original = await decompressTgsToLottie(new Uint8Array(await res.arrayBuffer()));
    const parts = await ctx.partsFor(source.setName);
    let lottie = original as Record<string, unknown>;
    for (const style of look.styles) lottie = makeRainbowLottie(lottie, parts, style).lottie;
    let bytes = await compressLottieToTgs(lottie);
    // Too heavy: fall back to the first layer of the look with fewer keyframes.
    if (bytes.byteLength > 64 * 1024) bytes = await compressLottieToTgs(makeRainbowLottie(original, parts, { ...look.styles[0], lite: true }).lottie);
    if (bytes.byteLength > 64 * 1024) throw new Error("too large");
    await sendSticker(env.BOT_TOKEN, { chatId: chat.id, bytes, emoji: source.emoji || "✨", messageThreadId: threadId }, fetchImpl);
  } catch {
    await updateGame(env, fetchImpl, (data) => void (data.players[String(user.id)] = claim.before));
    return "failed";
  }

  const { player } = claim;
  const lines = RARITIES[rarity].lines;
  const rank = rankOf(player.points);
  const card = [
    `${RARITIES[rarity].label}  <b>${look.name}</b>`,
    `<i>${lines[claim.serial % lines.length]}</i>`,
    "",
    `👤 ${escapeHtml(player.name)}  •  کارت #${claim.serial}`,
    `💎 +${claim.gained} امتیاز${player.streak > 1 ? `  •  🔥 ${player.streak} روز پشت هم` : ""}`,
    `${rank.title}  ${rank.bar}  ${player.points}`,
    ...(rankOf(claim.before.points).title !== rank.title ? [`\n🎉 <b>لقب جدید: ${rank.title}</b>`] : []),
  ].join("\n");
  const again = { inline_keyboard: [[{ text: "🎰 منم می‌چرخونم", callback_data: `sp:${key}` }]] };
  await sendMessage(env.BOT_TOKEN, chat.id, card + sourceLink(source.fileId, source.setName), again, fetchImpl, { messageThreadId: threadId });
  return "spun";
}

async function profileText(ctx: ExtrasContext, user: User): Promise<string> {
  const player = await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players[String(user.id)], false);
  if (!player?.last) return "هنوز کارتی نداری! روی یک استیکر متحرک ریپلای کن و <code>/spin</code> بزن 🎰";
  const rank = rankOf(player.points);
  return [
    `🎴 <b>${escapeHtml(player.name)}</b>`,
    rank.title,
    `${rank.bar}  ${player.points}${rank.next ? ` / ${rank.next}` : ""}`,
    "",
    ...RARITIES.map((r, i) => `${r.label}: ${player.counts[i]}`).reverse(),
    "",
    `✨ بهترین کارت: ${player.bestName}`,
    player.last === challengeDay().day ? "⏳ چرخش بعدی: فردا" : "🎰 چرخش امروزت آماده است!",
  ].join("\n");
}

async function topText(ctx: ExtrasContext, chatId: number): Promise<string> {
  const players = await updateGame(ctx.env, ctx.fetchImpl, (d) => Object.values(d.players).filter((p) => p.chats.includes(chatId)), false);
  if (!players.length) return "جدول هنوز خالیه! اولین نفر باش: ریپلای روی استیکر + <code>/spin</code>";
  const medals = ["🥇", "🥈", "🥉"];
  const rows = players.sort((a, b) => b.points - a.points).slice(0, 10);
  return ["🏆 <b>استادهای رنگ این گروه</b>", "", ...rows.map((p, i) => `${medals[i] || `${i + 1}.`} ${escapeHtml(p.name)} — ${p.points}  ${rankOf(p.points).title.split(" ")[0]}`)].join("\n");
}

export async function handleGameMessage(ctx: ExtrasContext, msg: TelegramMessage): Promise<{ ok: true; handled: string } | null> {
  const match = /^\/(spin|me|top)(?:@([A-Za-z0-9_]+))?(?:\s|$)/i.exec((msg.text || "").trim());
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
    if (command === "me") await say(await profileText(ctx, msg.from));
    else if (command === "top") await say(inGroup ? await topText(ctx, msg.chat.id) : "🏆 جدول امتیازها مخصوص گروه‌هاست؛ منو به گروهت اضافه کن!");
    else {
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
  if (!cq.data?.startsWith("sp:") || !cq.message) return null;
  const answer = (text?: string, showAlert = false) =>
    answerCallbackQuery(ctx.env.BOT_TOKEN, { callbackQueryId: cq.id, text, showAlert }, ctx.fetchImpl).catch(() => undefined);
  const chat = cq.message.chat;
  try {
    if (chat.type !== "private" && !(await ctx.groupEnabled(chat.id, chat.title))) {
      await answer("ربات در این گروه خاموشه.", true);
      return { ok: true, handled: "group_disabled" };
    }
    const key = cq.data.slice(3);
    const source = ctx.sourceFor(key, cq.message.reply_to_message) || ctx.sourceFor(key, cq.message);
    if (!source) {
      await answer("استیکر اصلی پیدا نشد؛ با /spin روی یک استیکر امتحان کن.", true);
      return { ok: true, handled: "game_no_source" };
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
    await answer("کارگاه رنگ الان در دسترس نیست.", true);
  }
  return { ok: true, handled: "game_spin" };
}
