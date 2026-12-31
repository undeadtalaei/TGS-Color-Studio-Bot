/** Daily group challenge entries and votes, kept encrypted like the other group data. */
import { openJson, sealJson } from "./private-store.js";
import type { AppEnv } from "./types.js";
import type { FetchLike } from "./telegram-api.js";

export type ChallengeEntry = { userId: number; name: string; voters: number[] };
export type ChallengeBoard = Record<string, ChallengeEntry>; // message id -> entry
type Store = { days: Record<string, Record<string, ChallengeBoard>> }; // day -> chat id -> board

const FILE = "assets/group-challenges.json";

export class ChallengeStore {
  private memory: Store = { days: {} };

  /** Applies a change and saves it; retries when another instance saved first. */
  async update<T>(
    env: AppEnv,
    day: string,
    chatId: number,
    change: (board: ChallengeBoard) => T,
    fetchImpl: FetchLike,
    write = true
  ): Promise<T> {
    const repo = (env.GITHUB_REPO || "undeadtalaei/TGS-Color-Studio").trim();
    const branch = (env.GITHUB_BRANCH || "main").trim();
    const url = `https://api.github.com/repos/${repo}/contents/${FILE}`;
    const headers = {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "tgs-color-studio-bot",
    };
    for (let attempt = 0; ; attempt++) {
      let store = this.memory;
      let sha: string | undefined;
      if (env.GITHUB_TOKEN) {
        const res = await fetchImpl(`${url}?ref=${encodeURIComponent(branch)}`, { headers });
        if (res.ok) {
          const file = (await res.json()) as { sha: string; content: string };
          sha = file.sha;
          const raw = JSON.parse(atob(file.content.replace(/\s/g, "")));
          store = (await openJson(raw, env.BOT_TOKEN)) as Store;
        } else if (res.status !== 404) {
          throw new Error("challenge store unavailable"); // never overwrite what we could not read
        }
      }
      const chats = (store.days[day] ||= {});
      const result = change((chats[String(chatId)] ||= {}));
      // Only the last two days are kept.
      for (const old of Object.keys(store.days).sort().slice(0, -2)) delete store.days[old];
      this.memory = store;
      if (!write || !env.GITHUB_TOKEN) return result;
      const res = await fetchImpl(url, {
        method: "PUT",
        headers,
        body: JSON.stringify({
          message: "chore(bot): update group challenge",
          content: btoa(await sealJson(store, env.BOT_TOKEN)),
          branch,
          sha,
        }),
      });
      if (res.ok) return result;
      if (attempt >= 2 || (res.status !== 409 && res.status !== 422)) throw new Error("challenge not saved");
    }
  }
}
