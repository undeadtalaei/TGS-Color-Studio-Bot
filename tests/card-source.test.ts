import { describe, expect, it } from "vitest";
import { readSourceLink, sourceLink } from "../src/card-source.js";

describe("card source link", () => {
  const url = /href="([^"]+)"/.exec(sourceLink("CAACAgIAAx-_1", "Flame"))![1];
  const card = (is_bot: boolean) => ({ message_id: 1, chat: { id: 1, type: "group" }, from: { id: 2, is_bot }, entities: [{ type: "text_link", offset: 0, length: 1, url }] });

  it("recovers the sticker from the bot's own card", () => {
    expect(readSourceLink(card(true) as never)).toEqual({ fileId: "CAACAgIAAx-_1", setName: "Flame" });
  });

  it("ignores links in messages written by users", () => {
    expect(readSourceLink(card(false) as never)).toBeNull();
  });
});
