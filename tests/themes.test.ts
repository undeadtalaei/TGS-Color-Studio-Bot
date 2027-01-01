import { describe, expect, it } from "vitest";
import { levelOf, ownedThemes, pickLocked, themeById, THEMES } from "../src/themes.js";
import { makeRainbowLottie } from "../src/fx.js";

describe("theme collection", () => {
  it("has 200 distinct themes with only 4 free", () => {
    expect(THEMES).toHaveLength(200);
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(200);
    expect(new Set(THEMES.map((t) => t.name)).size).toBe(200);
    expect(ownedThemes([])).toHaveLength(4);
  });

  it("only hands out themes the player does not have", () => {
    const owned: string[] = [];
    for (let i = 0; i < 196; i++) owned.push(pickLocked(owned, i % 4)!.id);
    expect(new Set(owned).size).toBe(196);
    expect(pickLocked(owned, 0)).toBeNull();
  });

  it("animates rarer themes and keeps common ones still", () => {
    const sticker = { ip: 0, op: 60, layers: [{ shapes: [{ ty: "fl", c: { a: 0, k: [1, 0.6, 0, 1] } }] }] };
    const animated = (id: string) => (makeRainbowLottie(sticker, [], themeById(id)!.style).lottie as any).layers[0].shapes[0].c.a;
    expect(["t1", "t107", "t161", "t189"].map(animated)).toEqual([0, 1, 1, 1]);
  });

  it("levels up with points", () => {
    expect([levelOf(0), levelOf(20), levelOf(80)]).toEqual([1, 2, 3]);
  });
});
