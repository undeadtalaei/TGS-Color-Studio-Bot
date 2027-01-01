import { describe, expect, it } from "vitest";
import { mapWithConcurrency } from "../src/publish-worker.js";

describe("publish-worker concurrency and fencing helpers", () => {
  it("preserves order when mapping items concurrently", async () => {
    const out = await mapWithConcurrency([10, 20, 30], 2, async (v) => v * 2);
    expect(out).toEqual([20, 40, 60]);
  });
});
