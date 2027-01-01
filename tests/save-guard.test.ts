import { describe, expect, it } from "vitest";
import { saveRefusal } from "../src/save-guard.js";

const now = 1_000_000_000_000;
const msg = (over: Record<string, unknown>, owner = 7) =>
  ({
    chat: { id: -1, type: "supergroup" },
    from: { id: 7 },
    reply_to_message: { from: { id: 99 }, sticker: {}, date: now / 1000 - 30, reply_markup: { inline_keyboard: [[{ callback_data: `th:k:0:s~${owner.toString(36)}` }]] }, ...over },
  }) as never;

describe("save guard", () => {
  it("allows only your own freshly colored sticker", () => {
    expect(saveRefusal(msg({}), "99:x", now)).toBeNull();
    expect(saveRefusal(msg({}, 8), "99:x", now)).toContain("خودت");
    expect(saveRefusal(msg({ date: now / 1000 - 61 }), "99:x", now)).toContain("مهلت");
    expect(saveRefusal(msg({ from: { id: 7 } }), "99:x", now)).toContain("ربات");
  });
});
