import { describe, expect, it } from "vitest";
import { collectLottieColorOccurrences, recolorLottieSemanticColors } from "./semantic-tgs-edit.js";

describe("recolorLottieSemanticColors", () => {
  it("recolors static fill and stroke colors while preserving other Lottie data", () => {
    const source = {
      layers: [
        {
          ty: 4,
          ks: { p: { a: 0, k: [10, 20, 0] } },
          shapes: [
            { ty: "fl", c: { a: 0, k: [1, 0, 0, 1] } },
            { ty: "st", c: { a: 0, k: [0, 0, 1, 1] } },
          ],
        },
      ],
      fr: 30,
      op: 90,
    };

    const result = recolorLottieSemanticColors(source, [{ from: "#FF0000", to: "#0000FF" }]);
    const shapes = (result.lottie.layers as Array<{ shapes: Array<{ c: { k: number[] } }> }>)[0].shapes;

    expect(shapes[0].c.k.slice(0, 3)).toEqual([0, 0, 1]);
    expect(shapes[1].c.k).toEqual([0, 0, 1, 1]);
    expect(result.changedColorValues).toBe(1);
    expect(result.matchedSourceColors).toEqual(["#FF0000"]);
    expect((result.lottie.layers as unknown[])[0]).not.toBe(source.layers[0]);
    expect(result.lottie.fr).toBe(30);
    expect(result.lottie.op).toBe(90);
  });

  it("recolors animated keyframe start and end values without touching timing", () => {
    const source = {
      layers: [{
        shapes: [{
          ty: "fl",
          c: { a: 1, k: [
            { t: 0, s: [1, 0, 0, 1], e: [1, 0, 0, 1] },
            { t: 12, s: [1, 0, 0, 1] },
          ] },
        }],
      }],
    };

    const result = recolorLottieSemanticColors(source, [{ from: "#FF0000", to: "#00FF00" }]);
    const keyframes = (result.lottie.layers as Array<any>)[0].shapes[0].c.k as Array<any>;

    expect(keyframes[0].t).toBe(0);
    expect(keyframes[1].t).toBe(12);
    expect(keyframes[0].s.slice(0, 3)).toEqual([0, 1, 0]);
    expect(keyframes[0].e.slice(0, 3)).toEqual([0, 1, 0]);
    expect(keyframes[1].s.slice(0, 3)).toEqual([0, 1, 0]);
    expect(result.changedColorValues).toBe(3);
  });

  it("does not mutate the source or alter unrelated colors", () => {
    const source = {
      layers: [{ shapes: [{ ty: "fl", c: { a: 0, k: [0, 0, 1, 1] } }] }],
    };

    const result = recolorLottieSemanticColors(source, [{ from: "#FF0000", to: "#00FF00" }]);

    expect(source.layers[0].shapes[0].c.k).toEqual([0, 0, 1, 1]);
    expect(result.changedColorValues).toBe(0);
  });

  it("can target one exact shape path when the same source color is reused elsewhere", () => {
    const source = {
      layers: [{
        nm: "Character",
        shapes: [
          { ty: "fl", nm: "Hair", c: { a: 0, k: [1, 0, 0, 1] } },
          { ty: "fl", nm: "Accessory", c: { a: 0, k: [1, 0, 0, 1] } },
        ],
      }],
    };
    const occurrences = collectLottieColorOccurrences(source);
    const hair = occurrences.find((item) => item.shapeName === "Hair");
    expect(hair).toBeDefined();

    const result = recolorLottieSemanticColors(source, [{
      from: "#FF0000",
      to: "#0000FF",
      targetPaths: [hair!.path],
    }]);
    const shapes = (result.lottie.layers as Array<any>)[0].shapes;

    expect(shapes[0].c.k.slice(0, 3)).toEqual([0, 0, 1]);
    expect(shapes[1].c.k).toEqual([1, 0, 0, 1]);
    expect(result.changedColorValues).toBe(1);
  });
  it("finds and recolors shapes inside Lottie precomposition assets", () => {
    const source = {
      layers: [{ ty: 0, refId: "comp_1" }],
      assets: [{
        id: "comp_1",
        layers: [{
          nm: "Hair precomp",
          shapes: [{ ty: "fl", nm: "HairFill", c: { a: 0, k: [1, 0, 0, 1] } }],
        }],
      }],
    };
    const occurrence = collectLottieColorOccurrences(source).find((item) => item.shapeName === "HairFill");
    expect(occurrence?.path).toContain("/assets/0/layers/0/");

    const result = recolorLottieSemanticColors(source, [{
      from: "#FF0000",
      to: "#0000FF",
      targetPaths: [occurrence!.path],
    }]);
    const nestedShape = (result.lottie.assets as Array<any>)[0].layers[0].shapes[0];
    expect(nestedShape.c.k.slice(0, 3)).toEqual([0, 0, 1]);
    expect(result.changedColorValues).toBe(1);
  });

});
