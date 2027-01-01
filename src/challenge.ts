/**
 * Group color challenge: one shared sticker, secret entries made in private chat,
 * a numbered reveal with one vote panel, then a podium. Only the winner stays in the chat.
 */
import { makeRainbowLottie } from "./fx.js";
import { challengeDay, CHALLENGE_TOPICS, type ExtrasContext, type Source } from "./extras.js";
import { updateGame } from "./game.js";
import { openJson, sealJson } from "./private-store.js";
import { compressLottieToTgs, decompressTgsToLottie } from "./tgs-analyzer.js";
import { answerCallbackQuery, editMessageText, escapeHtml, fetchTelegramFileStream, getFileMeta, sendMessage, sendSticker, type FetchLike } from "./telegram-api.js";
import { levelOf, ownedThemes, pickLocked, RARITY_ICONS, themeById } from "./themes.js";
import type { AppEnv, TelegramMessage } from "./types.js";

export type Entry = { userId: number; name: string; themeId: string };
export type Round = {
  id: string;
  chatId: number;
  threadId?: number;
  title: string;
  topic: string;
  source: Source;
  starter: number;
  phase: "open" | "voting";
  endsAt: number;
  cardId?: number;
  voteMessageId?: number;
  entries: Entry[];
  messages: number[]; // revealed stickers, in entry order
  votes: Record<string, number>; // voter id -> entry index
};
type Rounds = Record<string, Round>;
export type ChallengeContext = ExtrasContext & { isGroupAdmin: (chatId: number, userId: number) => Promise<boolean> };
type Deps = Pick<ExtrasContext, "env" | "fetchImpl" | "partsFor">;
type User = { id: number; first_name?: string; last_name?: string };

const FILE = "assets/challenge.json";
export const MAX_ENTRIES = 10;
export const MIN_FOR_PRIZE = 3;
const VOTING_MS = 3 * 60_000;
const PER_PAGE = 8;
let memory: Rounds = {};

export async function updateRounds<T>(env: AppEnv, fetchImpl: FetchLike, change: (rounds: Rounds) => T): Promise<T> {
  const repo = (env.GITHUB_REPO || "undeadtalaei/TGS-Color-Studio").trim();
  const branch = (env.GITHUB_BRANCH || "main").trim();
  const url = `https://api.github.com/repos/${repo}/contents/${FILE}`;
  const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "tgs-color-studio-bot" };
  for (let attempt = 0; ; attempt++) {
    let rounds = structuredClone(memory);
    let sha: string | undefined;
    if (env.GITHUB_TOKEN) {
      const res = await fetchImpl(`${url}?ref=${encodeURIComponent(branch)}`, { headers, cache: "no-store" });
      if (res.ok) {
        const file = (await res.json()) as { sha: string; content: string };
        sha = file.sha;
        rounds = (await openJson(JSON.parse(atob(file.content.replace(/\s/g, ""))), env.BOT_TOKEN)) as Rounds;
      } else if (res.status !== 404) throw new Error("challenge store unavailable");
    }
    const before = JSON.stringify(rounds);
    // Migrate active rounds created before round-scoped callback IDs were introduced.
    for (const [chatKey, round] of Object.entries(rounds)) {
      if (round && !round.id) {
        round.id = `legacy_${Math.abs(Number(chatKey)).toString(36)}_${Number(round.endsAt || 0).toString(36)}`;
      }
    }
    const result = change(rounds);
    if (env.GITHUB_TOKEN && JSON.stringify(rounds) !== before) {
      const content = btoa(await sealJson(rounds, env.BOT_TOKEN));
      const res = await fetchImpl(url, { method: "PUT", headers, body: JSON.stringify({ message: "chore(bot): update color challenge", content, branch, sha }) });
      if (!res.ok) {
        if (attempt >= 4 || (res.status !== 409 && res.status !== 422)) throw new Error("challenge not saved");
        continue;
      }
    }
    memory = rounds;
    return result;
  }
}

const button = (text: string, data: string) => ({ text, callback_data: data.slice(0, 64) });

const telegram = (deps: Deps, method: string, body: unknown) =>
  deps
    .fetchImpl(`https://api.telegram.org/bot${deps.env.BOT_TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .catch(() => undefined);

const minutesLeft = (round: Round) => Math.max(1, Math.ceil((round.endsAt - Date.now()) / 60_000));

function card(round: Round, botName: string) {
  const text = [
    `🏁 <b>چالش رنگ: ${round.topic}</b>`,
    "",
    `⏳ حدود ${minutesLeft(round)} دقیقه مونده (زمان آخرین به‌روزرسانی)`,
    `👥 شرکت‌کننده‌ها: ${round.entries.length} از ${MAX_ENTRIES}`,
    "",
    "همه روی یک استیکر رقابت می‌کنن. اثرت مخفی می‌مونه تا رونمایی 🤫",
    `🥇 ۱۰۰ امتیاز + تم حماسی • 🥈 ۵۰ • 🥉 ۲۵ (حداقل ${MIN_FOR_PRIZE} نفر)`,
  ].join("\n");
  const join = `https://t.me/${botName.replace(/^@/, "")}?start=ch_${Math.abs(round.chatId)}_${round.id}`;
  return { text, replyMarkup: { inline_keyboard: [[{ text: "🎨 شرکت می‌کنم", url: join }], [button("🏁 پایان و رونمایی", `cg:${round.id}:end`)]] } };
}

async function render(deps: Deps, source: Source, themeIds: string[]): Promise<Uint8Array[]> {
  const meta = await getFileMeta(deps.env.BOT_TOKEN, source.fileId, deps.fetchImpl);
  const res = await fetchTelegramFileStream(deps.env.BOT_TOKEN, meta.file_path || "", deps.fetchImpl);
  if (!res.ok) throw new Error("download failed");
  const original = await decompressTgsToLottie(new Uint8Array(await res.arrayBuffer()));
  const parts = await deps.partsFor(source.setName);
  const out: Uint8Array[] = [];
  for (const id of themeIds) {
    const style = (themeById(id) || themeById("sunset")!).style;
    let bytes = await compressLottieToTgs(makeRainbowLottie(original, parts, style).lottie);
    if (bytes.byteLength > 64 * 1024) bytes = await compressLottieToTgs(makeRainbowLottie(original, parts, { ...style, lite: true }).lottie);
    out.push(bytes);
  }
  return out;
}

/** Closes entries, shows every work without names and opens voting. */
async function reveal(deps: Deps, chatId: number, roundId: string): Promise<void> {
  // Flipping the phase first makes sure only one caller does the reveal.
  const round = await updateRounds(deps.env, deps.fetchImpl, (rounds) => {
    const found = rounds[String(chatId)];
    if (!found || found.id !== roundId || found.phase !== "open") return null;
    if (!found.entries.length) {
      delete rounds[String(chatId)];
      return { ...found };
    }
    found.phase = "voting";
    found.endsAt = Date.now() + VOTING_MS;
    return structuredClone(found);
  });
  if (!round) return;
  const { env, fetchImpl } = deps;
  const options = { messageThreadId: round.threadId };
  if (!round.entries.length) return void (await sendMessage(env.BOT_TOKEN, chatId, "🏁 چالش تموم شد ولی کسی شرکت نکرد.", undefined, fetchImpl, options));
  let stickers: Uint8Array[];
  const messages: number[] = [];
  try {
    stickers = await render(deps, round.source, round.entries.map((e) => e.themeId));
    await sendMessage(env.BOT_TOKEN, chatId, `🎬 <b>رونمایی! موضوع: ${round.topic}</b>`, undefined, fetchImpl, options);
    for (let i = 0; i < stickers.length; i++) {
      const sent = await sendSticker(
        env.BOT_TOKEN,
        { chatId, bytes: stickers[i], emoji: "✨", messageThreadId: round.threadId, replyMarkup: { inline_keyboard: [[button(`اثر شماره ${i + 1}`, "nav:noop")]] } },
        fetchImpl
      );
      messages.push(sent?.message_id || 0);
    }
    await updateRounds(env, fetchImpl, (rounds) => void (rounds[String(chatId)] && (rounds[String(chatId)].messages = messages)));
    const rows = [];
    for (let i = 0; i < stickers.length; i += 5) {
      rows.push(stickers.slice(i, i + 5).map((_, j) => button(`❤️ ${i + j + 1}`, `cv:${round.id}:${i + j}`)));
    }
    rows.push([button("🏆 اعلام نتیجه", `cg:${round.id}:end`)]);
    const votePanel = await sendMessage(env.BOT_TOKEN, chatId, "🗳 <b>کدوم بهتره؟</b>\nهر نفر یک رأی، تا ۳ دقیقه. اسم‌ها بعدش فاش می‌شن.", { inline_keyboard: rows }, fetchImpl, options);
    if (votePanel?.message_id) {
      await updateRounds(env, fetchImpl, (rounds) => {
        const current = rounds[String(chatId)];
        if (current?.id === round.id && current.phase === "voting") current.voteMessageId = votePanel.message_id;
      });
    }
  } catch (err) {
    await updateRounds(env, fetchImpl, (rounds) => {
      const current = rounds[String(chatId)];
      if (current?.id === round.id && current.phase === "voting" && !current.voteMessageId) {
        current.phase = "open";
        current.endsAt = Date.now() + VOTING_MS;
      }
    }).catch(() => undefined);
    throw err;
  }
}

/** Announces the podium, pays the prizes and leaves only the winning sticker. */
async function finish(deps: Deps, chatId: number, roundId: string): Promise<void> {
  const { env, fetchImpl } = deps;
  const round = await updateRounds(env, fetchImpl, (rounds) => {
    const found = rounds[String(chatId)];
    if (!found || found.id !== roundId || found.phase !== "voting") return null;
    return structuredClone(found);
  });
  if (!round) return;
  const counts = round.entries.map((_, i) => Object.values(round.votes).filter((v) => v === i).length);
  const ranked = round.entries.map((entry, i) => ({ entry, i, votes: counts[i] })).sort((a, b) => b.votes - a.votes || a.i - b.i);
  const paid = round.entries.length >= MIN_FOR_PRIZE;
  let gift = "";
  const payoutKey = `challenge_paid:${chatId}:${round.id}`;
  if (paid) {
    let alreadyPaid = false;
    await updateGame(env, fetchImpl, (data) => {
      const meta = ((data as unknown as Record<string, unknown>)._payouts ||= {}) as Record<string, boolean>;
      if (meta[payoutKey]) {
        alreadyPaid = true;
        return;
      }
      meta[payoutKey] = true;
      ranked.slice(0, 3).forEach((winner, place) => {
        if (!winner.votes) return;
        const player = (data.players[String(winner.entry.userId)] ||= { name: winner.entry.name, points: 0, streak: 0, last: "", counts: [0, 0, 0, 0], best: -1, bestName: "", chats: [] });
        const beforePoints = Number(player.points) || 0;
        player.points = beforePoints + [100, 50, 25][place];
        player.chats = [chatId, ...player.chats.filter((id) => id !== chatId)].slice(0, 5);
        player.owned ||= [];
        if (place === 0) {
          player.challengeWins = (Number(player.challengeWins) || 0) + 1;
          const theme = pickLocked(player.owned, 2);
          if (theme) {
            player.owned.push(theme.id);
            gift = theme.name;
            if (theme.rarity >= (player.best ?? -1)) {
              player.best = theme.rarity;
              player.bestName = theme.name;
            }
          }
        }
        for (let lvl = levelOf(beforePoints); lvl < levelOf(player.points); lvl++) {
          for (let g = 0; g < 2; g++) {
            const bonus = pickLocked(player.owned, null);
            if (bonus) player.owned.push(bonus.id);
          }
        }
      });
    });
    if (alreadyPaid) return;
  }
  await updateRounds(env, fetchImpl, (rounds) => {
    const found = rounds[String(chatId)];
    if (found && found.id === roundId) delete rounds[String(chatId)];
  });
  const winnerIdx = ranked[0]?.i;
  for (const [i, messageId] of round.messages.entries()) {
    if (i !== winnerIdx && messageId) await telegram(deps, "deleteMessage", { chat_id: chatId, message_id: messageId });
  }
  if (round.cardId) await telegram(deps, "unpinChatMessage", { chat_id: chatId, message_id: round.cardId });
  const medals = ["🥇", "🥈", "🥉"];
  const lines = ranked.slice(0, 3).map((r, p) => `${medals[p]} <b>${escapeHtml(r.entry.name)}</b> — اثر ${r.i + 1} • ❤️ ${r.votes} • ${themeById(r.entry.themeId)?.name || ""}`);
  const prize = !paid ? `\nبرای جایزه حداقل ${MIN_FOR_PRIZE} شرکت‌کننده لازمه.` : gift ? `\n🎁 جایزه‌ی ویژه‌ی نفر اول: تم «${gift}»` : "";
  await sendMessage(env.BOT_TOKEN, chatId, [`🏆 <b>نتیجه‌ی چالش «${round.topic}»</b>`, "", ...lines].join("\n") + prize, undefined, fetchImpl, { messageThreadId: round.threadId });
}

const advance = (deps: Deps, round: Round) => (round.phase === "open" ? reveal(deps, round.chatId, round.id) : finish(deps, round.chatId, round.id));

/** Called by the queue driver: moves rounds forward when their time is up. */
export async function tickChallenges(deps: Deps & { sleep?: (ms: number) => Promise<void> }): Promise<{ pending: boolean }> {
  const rounds = await updateRounds(deps.env, deps.fetchImpl, (r) => structuredClone(Object.values(r)));
  if (!rounds.length) return { pending: false };
  const due = rounds.filter((r) => r.endsAt <= Date.now());
  for (const round of due) await advance(deps, round);
  // Serverless tick routes must return promptly; the external scheduler handles the next poll.
  return { pending: true };
}

async function entryList(ctx: ChallengeContext, userId: number, chat: string, roundId: string, page: number) {
  const player = await updateGame(ctx.env, ctx.fetchImpl, (d) => d.players[String(userId)], false);
  const themes = ownedThemes(player?.owned);
  const pages = Math.ceil(themes.length / PER_PAGE);
  const current = ((page % pages) + pages) % pages;
  const shown = themes.slice(current * PER_PAGE, (current + 1) * PER_PAGE);
  const rows = [];
  for (let i = 0; i < shown.length; i += 2) rows.push(shown.slice(i, i + 2).map((t) => button(`${RARITY_ICONS[t.rarity]} ${t.name}`, `ce:${chat}:${roundId}:${t.id}`)));
  if (pages > 1) rows.push([button("◀️", `cl:${chat}:${roundId}:${current - 1}`), button("▶️", `cl:${chat}:${roundId}:${current + 1}`)]);
  return { inline_keyboard: rows };
}

export async function handleChallengeMessage(ctx: ChallengeContext, msg: TelegramMessage): Promise<{ ok: true; handled: string } | null> {
  const text = (msg.text || "").trim();
  const join = /^\/start ch_(\d+)_([a-z0-9_]+)$/i.exec(text);
  const command = /^\/challenge(?:@([A-Za-z0-9_]+))?(?:\s|$)/i.exec(text);
  if (!msg.from || (!join && !command)) return null;
  const { env, fetchImpl } = ctx;
  const chatId = msg.chat.id;
  const say = (message: string, markup?: unknown) =>
    sendMessage(env.BOT_TOKEN, chatId, message, markup as never, fetchImpl, { replyToMessageId: msg.message_id, messageThreadId: msg.message_thread_id });
  try {
    if (join) {
      if (msg.chat.type !== "private") return null;
      const chat = join[1];
      const round = await updateRounds(env, fetchImpl, (r) => r[`-${chat}`]);
      if (!round || round.id !== join[2] || round.phase !== "open") await say("این لینک چالش قدیمی یا تموم‌شده است.");
      else await say(`🏁 <b>${round.topic}</b>\nیکی از تم‌هات رو انتخاب کن؛ تا رونمایی می‌تونی عوضش کنی 🤫`, await entryList(ctx, msg.from.id, chat, round.id, 0));
      return { ok: true, handled: "challenge_join" };
    }
    if (command![1] && command![1].toLowerCase() !== (await ctx.botUsername()).replace(/^@/, "").toLowerCase()) return null;
    if (msg.chat.type === "private") {
      await say("🏁 چالش مخصوص گروه‌هاست. منو به گروهت اضافه کن و <code>/challenge</code> بزن.");
    } else if (!(await ctx.groupEnabled(chatId, msg.chat.title))) {
      return { ok: true, handled: "group_disabled" };
    } else if (!(msg.sender_chat?.id === chatId || (await ctx.isGroupAdmin(chatId, msg.from.id)))) {
      await say("🏁 شروع چالش با ادمین‌های گروهه.");
    } else if (await updateRounds(env, fetchImpl, (r) => Boolean(r[String(chatId)]))) {
      await say("یک چالش در جریانه؛ اول تمومش کنین.");
    } else {
      const sticker = msg.reply_to_message;
      const key = sticker?.sticker?.is_animated ? ctx.keyFor(chatId, sticker) : null;
      if (!key) await say("روی <b>استیکر متحرکی</b> که همه باید رنگش کنن ریپلای کن و <code>/challenge</code> بزن.");
      else {
        await sendMessage(
          env.BOT_TOKEN,
          chatId,
          "⏱ چالش چقدر طول بکشه؟",
          { inline_keyboard: [[10, 30, 60].map((m) => button(`${m} دقیقه`, `cgd:${m}:${key}`))] },
          fetchImpl,
          { replyToMessageId: sticker!.message_id, messageThreadId: msg.message_thread_id }
        );
      }
    }
  } catch {
    await say("⚠️ چالش الان در دسترس نیست؛ کمی بعد دوباره امتحان کن.");
  }
  return { ok: true, handled: "challenge" };
}

export async function handleChallengeCallback(
  ctx: ChallengeContext,
  cq: { id: string; data?: string; from: User; message?: TelegramMessage }
): Promise<{ ok: true; handled: string } | null> {
  const [kind, a, b, c] = (cq.data || "").split(":");
  if (!["cg", "cgd", "cv", "ce", "cl", "ch"].includes(kind) || !cq.message) return null;
  const { env, fetchImpl } = ctx;
  const chatId = cq.message.chat.id;
  const answer = (text?: string, showAlert = false) => answerCallbackQuery(env.BOT_TOKEN, { callbackQueryId: cq.id, text, showAlert }, fetchImpl).catch(() => undefined);
  const done = (handled: string) => ({ ok: true as const, handled });
  try {
    if (kind === "ch") await answer("این چالش قدیمیه؛ با /challenge یکی جدید بساز.", true);
    else if (kind === "cgd") {
      const source = ctx.sourceFor(b, cq.message.reply_to_message);
      if (!source || !(await ctx.isGroupAdmin(chatId, cq.from.id))) await answer("فقط ادمین، و روی استیکر درست.", true);
      else {
        const minutes = [10, 30, 60].includes(Number(a)) ? Number(a) : 10;
        const round: Round = {
          id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          chatId,
          threadId: cq.message.message_thread_id,
          title: cq.message.chat.title || "",
          topic: CHALLENGE_TOPICS[(Math.floor(Date.now() / 60_000) + challengeDay().day.length) % CHALLENGE_TOPICS.length],
          source,
          starter: cq.from.id,
          phase: "open",
          endsAt: Date.now() + minutes * 60_000,
          entries: [],
          messages: [],
          votes: {},
        };
        const created = await updateRounds(env, fetchImpl, (r) => (r[String(chatId)] ? false : Boolean((r[String(chatId)] = round))));
        if (!created) await answer("یک چالش در جریانه.", true);
        else {
          await answer("چالش شروع شد!");
          const view = card(round, await ctx.botUsername());
          const sent = await sendMessage(env.BOT_TOKEN, chatId, view.text, view.replyMarkup, fetchImpl, { messageThreadId: round.threadId });
          if (sent) {
            await updateRounds(env, fetchImpl, (r) => void (r[String(chatId)] && (r[String(chatId)].cardId = sent.message_id)));
            await telegram(ctx, "pinChatMessage", { chat_id: chatId, message_id: sent.message_id, disable_notification: true });
          }
        }
      }
    } else if (kind === "cg") {
      const round = await updateRounds(env, fetchImpl, (r) => r[String(chatId)]);
      const legacyEnd = a === "end" && round?.id.startsWith("legacy_") && cq.message.message_id === round.cardId;
      const currentControl = round && round.id === a && b === "end" &&
        (cq.message.message_id === round.cardId || cq.message.message_id === round.voteMessageId);
      if (!round || (!legacyEnd && !currentControl)) await answer("این دکمه مربوط به چالش فعلی نیست.", true);
      else if (Date.now() < round.endsAt && cq.from.id !== round.starter && !(await ctx.isGroupAdmin(chatId, cq.from.id))) {
        await answer("تا تموم شدن وقت، فقط ادمین می‌تونه.", true);
      } else {
        await answer("…");
        await advance(ctx, round);
      }
    } else if (kind === "cv") {
      const roundId = a;
      const index = Number(b);
      const result = await updateRounds(env, fetchImpl, (r) => {
        const round = r[String(chatId)];
        if (!round || round.id !== roundId || round.phase !== "voting" ||
            cq.message!.message_id !== round.voteMessageId || !Number.isInteger(index) || !round.entries[index]) return "over";
        if (round.entries[index].userId === cq.from.id) return "own";
        if (Object.prototype.hasOwnProperty.call(round.votes, String(cq.from.id))) return "already";
        round.votes[String(cq.from.id)] = index;
        return "ok";
      });
      await answer(result === "ok" ? `رأیت ثبت شد: اثر ${index + 1} ❤️` : result === "own" ? "به کار خودت نمی‌تونی رأی بدی 🙂" : result === "already" ? "رأی قبلیت قبلاً ثبت شده؛ هر نفر فقط یک رأی داره." : "این رأی‌گیری مربوط به دور فعلی نیست یا تموم شده.", result !== "ok");
    } else if (kind === "cl") {
      const chat = a;
      const roundId = b;
      const page = Number(c);
      if (cq.message.chat.type !== "private" || cq.message.chat.id !== cq.from.id) {
        await answer("این فهرست فقط در گفت‌وگوی خصوصی خودت فعاله.", true);
      } else {
        const round = await updateRounds(env, fetchImpl, (r) => r[`-${chat}`]);
        if (!round || round.id !== roundId || round.phase !== "open") {
          await answer("این فهرست مربوط به چالش فعلی نیست.", true);
        } else {
          await answer();
          await telegram(ctx, "editMessageReplyMarkup", { chat_id: chatId, message_id: cq.message.message_id, reply_markup: await entryList(ctx, cq.from.id, chat, roundId, page) });
        }
      }
    } else {
      const chat = a;
      const roundId = b;
      const themeId = c;
      if (cq.message.chat.type !== "private" || cq.message.chat.id !== cq.from.id) {
        await answer("این فهرست فقط در گفت‌وگوی خصوصی خودت فعاله.", true);
        return done("challenge_private_only");
      }
      const player = await updateGame(env, fetchImpl, (d) => d.players[String(cq.from.id)], false);
      const theme = themeById(themeId);
      if (!theme || !ownedThemes(player?.owned).includes(theme)) {
        await answer("🔒 این تم برات باز نیست.", true);
        return done("challenge_locked");
      }
      const name = [cq.from.first_name, cq.from.last_name].filter(Boolean).join(" ").slice(0, 32) || "ناشناس";
      const round = await updateRounds(env, fetchImpl, (r) => {
        const found = r[`-${chat}`];
        if (!found || found.id !== roundId || found.phase !== "open" || Date.now() > found.endsAt) return null;
        const mine = found.entries.find((e) => e.userId === cq.from.id);
        if (mine) mine.themeId = theme.id;
        else if (found.entries.length >= MAX_ENTRIES) return "full";
        else found.entries.push({ userId: cq.from.id, name, themeId: theme.id });
        return structuredClone(found);
      });
      if (round === null) await answer("مهلت این چالش تموم شده.", true);
      else if (round === "full") await answer("ظرفیت این دور پر شده.", true);
      else {
        await answer("ثبت شد ✅");
        const [bytes] = await render(ctx, round.source, [theme.id]);
        await sendSticker(env.BOT_TOKEN, { chatId, bytes, emoji: "✨" }, fetchImpl);
        await sendMessage(env.BOT_TOKEN, chatId, `✅ اثرت ثبت شد (${theme.name}). تا رونمایی مخفی می‌مونه؛ برای تغییر، تم دیگه‌ای بزن.`, undefined, fetchImpl);
        if (round.cardId) {
          const view = card(round, await ctx.botUsername());
          await editMessageText(env.BOT_TOKEN, { chatId: round.chatId, messageId: round.cardId, text: view.text, replyMarkup: view.replyMarkup }, fetchImpl).catch(() => false);
        }
      }
    }
  } catch {
    await answer("انجام نشد؛ دوباره امتحان کن.", true);
  }
  return done(`challenge_${kind}`);
}
