import { describe, expect, it } from "vitest";
import { gateShortcutMessage, isShortcutButton } from "../src/shortcuts.js";
import type { ExtrasContext } from "../src/extras.js";

const ctx = (admin: string) =>
  ({
    env: { BOT_TOKEN: "t", GITHUB_TOKEN: "g", ADMIN_IDS: admin },
    fetchImpl: (async (url: string) => (String(url).includes("api.github.com") ? new Response("", { status: 404 }) : Response.json({ ok: true, result: {} }))) as never,
    groupEnabled: async () => true,
  }) as unknown as ExtrasContext;
const msg = (text: string) => ({ message_id: 1, chat: { id: 5, type: "private" }, from: { id: 5 }, text }) as never;

describe("free coloring lock", () => {
  it("locks free colors for new players but not admins or other commands", async () => {
    expect((await gateShortcutMessage(ctx(""), msg("/vibe غروب")))?.handled).toBe("shortcut_locked");
    expect((await gateShortcutMessage(ctx(""), msg("/c #FF0000")))?.handled).toBe("shortcut_locked");
    expect(await gateShortcutMessage(ctx("5"), msg("/vibe غروب"))).toBeNull();
    expect(await gateShortcutMessage(ctx(""), msg("/challenge"))).toBeNull();
  });

  it("keeps AI pack theme buttons open", () => {
    expect(isShortcutButton("rc:orig:k:tpl:abc")).toBe(false);
    expect(isShortcutButton("rc:tpl:abc")).toBe(false);
    expect(isShortcutButton("rc:orig:k:random")).toBe(true);
    expect(isShortcutButton("ws:apply:AA")).toBe(true);
  });
});
