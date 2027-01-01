import { it } from "vitest";
import assert from "node:assert/strict";
import {
  isGroupChatId,
  evaluateGroupPublishRequest,
  formatGroupJobStatusMessage,
} from "../src/group-publish-readiness.js";

assert.equal(isGroupChatId(-1001234567890), true);
assert.equal(isGroupChatId(123456), false);

const blockedHex = evaluateGroupPublishRequest({
  chatId: -100123,
  userId: 99,
  userLevel: 2,
  mode: "hex",
  isGroupAdmin: false,
  isBotAdmin: false,
});
assert.equal(blockedHex.allowed, false);

const allowedAdmin = evaluateGroupPublishRequest({
  chatId: -100123,
  userId: 99,
  userLevel: 1,
  mode: "hex",
  isGroupAdmin: true,
  isBotAdmin: false,
  aiAdminOnly: true,
});
assert.equal(allowedAdmin.allowed, true);

const sampleUrl = ["https:/", "t.me", "addstickers", "duck_by_bot"].join("/");
const msg = formatGroupJobStatusMessage({
  id: "job_1",
  userId: 1,
  chatId: -100123,
  title: "Duck Pack",
  stickerType: "regular",
  setName: "duck_by_bot",
  createdOnTelegram: true,
  status: "done",
  cursor: 10,
  total: 10,
  items: [],
  nextRunAt: 0,
  floodCount: 0,
  attemptCount: 1,
  maxAttempts: 5,
  packUrl: sampleUrl,
  createdAt: 0,
  updatedAt: 0,
});
assert.ok(msg.includes("گروه"));
assert.ok(msg.includes("duck_by_bot"));

// The assertions above run on import; this registers the file as a vitest suite.
it("assertions pass", () => {});
