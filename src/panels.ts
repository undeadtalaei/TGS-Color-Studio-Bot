/**
 * Every outgoing keyboard passes through here: retired buttons are removed, and in groups
 * each button is bound to the person who opened the panel.
 */
import { RETIRED_BUTTON } from "./shortcuts.js";
import type { FetchLike } from "./telegram-api.js";

const ANONYMOUS_ADMIN = 1087968824;
const SHARED = /^(sp:|ch:|cg:|cv:|pkr:|nav:noop)/; // meant for everyone

export function splitOwner(data: string): { data: string; owner: number | null } {
  const match = /^(.*)~([0-9a-z]+)$/.exec(data);
  return match ? { data: match[1], owner: parseInt(match[2], 36) } : { data, owner: null };
}

type Button = { callback_data?: string; url?: string; web_app?: { url: string } };

export function cleanKeyboard(markup: any, chatId: number, actorId: number | undefined, keepStudio: boolean, isAdmin = false): any {
  if (!Array.isArray(markup?.inline_keyboard)) return markup;
  const rows = (markup.inline_keyboard as Button[][])
    .map((row) =>
      row
        .filter((b) => {
          if (b.callback_data) {
            if (b.callback_data.startsWith("lrn:go:")) return false; // replaced by the analysis screen
            return !RETIRED_BUTTON.test(b.callback_data) && (isAdmin || !b.callback_data.startsWith("an:"));
          }
          const url = b.web_app?.url || b.url || "";
          return keepStudio || !(b.web_app || /startapp=|TGS-Color-Studio\//.test(url));
        })
        .map((b) => {
          if (!b.callback_data || chatId >= 0 || !actorId || actorId === ANONYMOUS_ADMIN || SHARED.test(b.callback_data)) return b;
          const bound = `${b.callback_data}~${actorId.toString(36)}`;
          return new TextEncoder().encode(bound).length <= 64 ? { ...b, callback_data: bound } : b;
        })
    )
    .filter((row) => row.length);
  return { ...markup, inline_keyboard: rows };
}

export function panelFetch(base: FetchLike, actorId: number | undefined, isAdmin: boolean): FetchLike {
  const clean = (markup: any, chatId: number) => cleanKeyboard(markup, chatId, actorId, isAdmin && chatId > 0, isAdmin);
  return ((url: any, init?: any) => {
    const target = String(url);
    if (!target.includes("api.telegram.org") || !init?.body) return base(url, init);
    let body = init.body;
    if (typeof body === "string") {
      try {
        const json = JSON.parse(body);
        if (json.reply_markup) json.reply_markup = clean(json.reply_markup, Number(json.chat_id));
        if (target.endsWith("/answerInlineQuery")) json.results = []; // old template gallery
        body = JSON.stringify(json);
      } catch {
        /* not JSON: send as is */
      }
    } else if (body instanceof FormData && typeof body.get("reply_markup") === "string") {
      const markup = JSON.parse(body.get("reply_markup") as string);
      body.set("reply_markup", JSON.stringify(clean(markup, Number(body.get("chat_id")))));
    }
    return base(url, { ...init, body });
  }) as FetchLike;
}
