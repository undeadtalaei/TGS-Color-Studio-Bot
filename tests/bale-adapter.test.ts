import assert from "node:assert/strict";
import {
  resolveBaleThemeAccess,
  canUseBaleFreeColoring,
  buildBaleStatusSummary,
  extractBaleStickerCandidate,
} from "../src/bale-publish-bridge.js";

// Level-5 free coloring gate
assert.equal(canUseBaleFreeColoring({ level: 1 }), false);
assert.equal(canUseBaleFreeColoring({ level: 4 }), false);
assert.equal(canUseBaleFreeColoring({ level: 5 }), true);
assert.equal(canUseBaleFreeColoring({ level: 1, isAdmin: true }), true);

// Locked vs AI pack theme
const aiPack = resolveBaleThemeAccess("ai-pack", { level: 1 });
assert.equal(aiPack.allowed, true);
assert.equal(aiPack.isAiPackTheme, true);

const locked = resolveBaleThemeAccess("theme_099", { level: 1, ownedThemeIds: [] });
assert.equal(locked.allowed, false);

// Status summary contains required facts
const summary = buildBaleStatusSummary({ level: 2, ownedThemeIds: [] });
assert.ok(summary.includes("200"));
assert.ok(summary.includes("5"));

// Sticker candidate detection
const cand = extractBaleStickerCandidate({
  message: {
    chat: { id: 12345 },
    document: { file_id: "f1", file_name: "duck.tgs" },
  },
});
assert.equal(cand.chatId, 12345);
assert.equal(cand.fileId, "f1");
assert.equal(cand.isAnimated, true);
