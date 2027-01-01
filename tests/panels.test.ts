import { describe, expect, it } from "vitest";
import { cleanKeyboard, splitOwner } from "../src/panels.js";
import { redirectRetired } from "../src/shortcuts.js";
import { makeRainbowLottie } from "../src/fx.js";

const keyboard = { inline_keyboard: [[{ text: "a", callback_data: "th:k:0:s" }, { text: "b", callback_data: "ai:menu:k" }], [{ text: "s", web_app: { url: "https://x/TGS-Color-Studio/" } }], [{ text: "c", callback_data: "sp:k" }]] };

describe("panels", () => {
  it("drops retired buttons and binds group buttons to the opener", () => {
    const rows = cleanKeyboard(keyboard, -100, 12345, false).inline_keyboard;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveLength(1);
    expect(splitOwner(rows[0][0].callback_data)).toEqual({ data: "th:k:0:s", owner: 12345 });
    expect(rows[1][0].callback_data).toBe("sp:k"); // anyone may spin
  });

  it("turns retired commands into the theme collection", async () => {
    const msg = { message_id: 1, chat: { id: 1, type: "private" }, from: { id: 1 }, text: "/ai" } as never as { text: string };
    await redirectRetired({} as never, msg as never);
    expect(msg.text).toBe("/themes");
  });

  it("rainbow colors everything, white and black included", () => {
    const fill = (k: number[]) => ({ ty: "fl", c: { a: 0, k } });
    const input = { ip: 0, op: 60, layers: [{ shapes: [fill([1, 1, 1, 1]), fill([0, 0, 0, 1]), fill([0.5, 0.5, 0.5, 1])] }] };
    expect(makeRainbowLottie(input, [{ hex: "#FFFFFF", role: "protected" }]).mutations).toBe(3);
  });
});
