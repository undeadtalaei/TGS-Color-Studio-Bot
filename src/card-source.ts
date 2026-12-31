/**
 * Buttons must keep working on another server instance and when Telegram drops the reply link,
 * so a card carries its sticker inside an invisible link in its own text.
 */
import type { TelegramMessage } from "./types.js";

export function sourceLink(fileId: string, setName?: string): string {
  const url = `https://t.me/addstickers/${encodeURIComponent(setName || "x")}?tgs=${encodeURIComponent(fileId)}`;
  return `<a href="${url.replace(/&/g, "&amp;")}">&#8203;</a>`;
}

export function readSourceLink(message?: TelegramMessage | null): { fileId: string; setName?: string } | null {
  // Only the bot's own messages are trusted to name a file.
  if (!message?.from?.is_bot) return null;
  for (const entity of message.entities || []) {
    const url = (entity as { url?: string }).url;
    const match = url && /^https:\/\/t\.me\/addstickers\/([^?]+)\?tgs=([^&]+)$/.exec(url);
    if (match) {
      const setName = decodeURIComponent(match[1]);
      return { fileId: decodeURIComponent(match[2]), setName: setName === "x" ? undefined : setName };
    }
  }
  return null;
}
