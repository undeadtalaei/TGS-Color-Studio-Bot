import { describe, expect, it } from "vitest";
import { handleAnalysisCallback, type AnalysisContext } from "../src/analysis-flow.js";
import { BUILTIN_UTYA_PROFILE } from "../src/pack-store.js";
import { compressLottieToTgs } from "../src/tgs-analyzer.js";

describe("analysis flow", () => {
  it("shows before and after, and saves only after approval", async () => {
    const tgs = await compressLottieToTgs({ v: "5.5.2", fr: 60, ip: 0, op: 60, w: 512, h: 512, layers: [{ ty: 4, shapes: [{ ty: "fl", c: { a: 0, k: [1, 0.8, 0.1, 1] } }] }] });
    const sent: string[] = [];
    const saved: string[] = [];
    const ctx = {
      env: { BOT_TOKEN: "t" },
      fetchImpl: (async (url: string) => {
        if (String(url).includes("/file/")) return new Response(tgs as never);
        const method = String(url).split("/").pop()!;
        sent.push(method);
        return Response.json({ ok: true, result: method === "getFile" ? { file_path: "a.tgs" } : { message_id: 2 } });
      }) as never,
      sourceFor: () => ({ fileId: "f", setName: "Duck" }),
      isAdmin: (id: number) => id === 1,
      findProfile: async () => null,
      saveProfile: async (p: { setName: string }) => void saved.push(p.setName),
      analyze: async () => ({ profile: { ...BUILTIN_UTYA_PROFILE, setName: "Duck" } }),
    } as unknown as AnalysisContext;
    const tap = (data: string, id = 1) => handleAnalysisCallback(ctx, { id: "c", data, from: { id }, message: { message_id: 1, chat: { id: 1, type: "private" } } as never });

    expect((await tap("an:run:k", 2))?.handled).toBe("analysis_forbidden");
    await tap("an:run:k");
    expect(sent.filter((m) => m === "sendSticker")).toHaveLength(2);
    expect(saved).toHaveLength(0);
    await tap("an:ok:k");
    expect(saved).toEqual(["Duck"]);
  });
});
