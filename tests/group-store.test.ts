import { describe, expect, it } from "vitest";
import { openStore, sealStore } from "../src/group-store.js";
import type { AppEnv } from "../src/types.js";

const env = { BOT_TOKEN: "1:test" } as AppEnv;
const store = { version: 1, updatedAt: 1, groups: { "-100123": { chatId: -100123, title: "secret group" } } } as never;

describe("group store encryption", () => {
  it("hides ids and titles and round-trips", async () => {
    const sealed = await sealStore(env, store);
    expect(sealed).not.toContain("-100123");
    expect(sealed).not.toContain("secret group");
    expect(await openStore(env, JSON.parse(sealed))).toEqual(store);
  });
  it("still reads the legacy plain file", async () => {
    expect(await openStore(env, store)).toEqual(store);
  });
  it("rejects a wrong key", async () => {
    const sealed = JSON.parse(await sealStore(env, store));
    await expect(openStore({ BOT_TOKEN: "2:other" } as AppEnv, sealed)).rejects.toThrow();
  });
});
