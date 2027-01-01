# Changelog (notes for anyone, human or AI, working on this bot)


## New challenge (src/challenge.ts)
- Admin starts on a sticker (10/30/60 min). Secret entries in private chat with owned themes, anonymous reveal, one vote each (3 min), podium; only the winner sticker stays. Prizes need 3+ entries. The queue driver must also watch assets/challenge.json.

## /save limits (src/save-guard.ts)
- Only stickers the bot colored for the same user, within 60 seconds. Spin stickers now carry buttons so their owner is known.

## Pack analysis flow (src/analysis-flow.ts)
- Admin: /analyze or 🧠 button -> analyze / edit by text reply -> before/after stickers -> save or reject. All themes use the saved profile. Everyone: ⚖️ compares with/without analysis (cmp:key:theme).

## Only the 200 themes; panels belong to their opener
- Removed from use: AI theme sets (/ai), /vibe, /c, /r, photo colors, old galleries and inline templates (src/shortcuts.ts, src/panels.ts). Do not bring them back.
- Free themes: sunset, sea, forest, night. Rainbow/disco are locked and recolor every color with no analysis.
- Group buttons carry the opener id (data~id).

## 2027-01-01
- Admin DM analytics: added `src/admin-analytics.ts` (overview, users, groups, queue health, themes, security/env warnings, JSON export, and inline keyboard) plus unit tests and docs.

## 2027-01-01
- Group publish readiness: added `src/group-publish-readiness.ts` (group chat detection, admin/AI-only & level-5 HEX gating, compact group queue status messages) and unit tests.

## 2027-01-01
- Mini App lock: enforced level-5 gating on free color/HEX/photo controls in TGS-Color-Studio/index.html while keeping 4 free themes and AI pack themes open.
- Synced Mini App/site (`TGS-Color-Studio/index.html`) with themes terminology (200 themes, 4 free) and level-5 free coloring gating status banner.
## Free coloring unlocks at level 5 (src/shortcuts.ts)
- /vibe, /c, /r, photo colors and their buttons are locked below level 5; AI pack themes stay open; ADMIN_IDS exempt.

## Theme collection (src/themes.ts)
- "Effects" are now "themes": 200 in total, 4 free, the rest unlocked by /spin and level-ups. Buttons th/tu/tp. Old fx/preview/pack preset buttons open the collection. "تم هوشمند" is the only AI-analyzed entry.

## Color workshop game (src/game.ts)
- /spin (once a day, 4 rarities, streaks), /me, group /top, ranks; scores in encrypted assets/game.json. Button: sp:<originKey>.

## /recolorpack no longer stalls
- A GitHub Actions workflow in the data repo (.github/workflows/recolor-driver.yml) calls POST /api/recolor/tick until the queue is empty; the bot no longer chains its own calls.

## UI: one clear sticker menu
- After sending a sticker: random, themes, effects, whole pack, up to 3 pack themes, studio, home. Themes screen links to effects and whole pack; analysis deletion is via /packs.

## 2026-12-30
- /recolorpack is now a resumable job (src/pack-jobs.ts, /api/recolor/tick): 10 stickers first, then one by one; waits out Telegram flood timers by self-kicking, scheduled publish tick as backstop, manual resume button.
- New (src/extras.ts, src/challenge-store.ts): /recolorpack (up to 50 animated stickers into a new pack), /preview (2x2 grid, falls back to separate stickers above 64 KB), colors from a photo replying to a sticker (groups need /photo caption), daily group /challenge with encrypted votes.
- Merged /vibe, /generate, /assistant into one palette card (apply/save); the last two are aliases. AI admin-only group setting now applies to /vibe too.
- Background publish queue: added PublishJobManager store, runPublishQueueWorker with lease lock and 429 FloodWait recovery, PUBLISH_CRON_SECRET env support, and /api/publish-jobs routes.
- Pack publish speed & anti-stall: createNewStickerSet now accepts up to 50 stickers in one shot, addStickerToSet fast-fails FloodWait > 4s to the client instead of sleeping into a Vercel timeout, and append chunks honor a 22s server budget with partial progress.
- Backend hardening & optimization: fixed NaN on zero-span/equal-time FX keyframes, stream deadlock in gzip TGS compression, Vision/Vibe AI_PROVIDER_ORDER & OpenRouter per-model cooldowns, GitHub store caching + 409/422 retries + write-failure cache safety, AES-GCM key caching, admin panel stable template IDs & private error reporting, UtyaDuck delete guard, parallel pack sampling, and single-pass rainbow compression.
- UI simplified: shorter home/help texts, 2-column sticker keyboard (delete-analysis moved out; use /packs), shorter command menus. All commands still work.
- Vision AI: per key+model quota cooldown, next-model fallback, 30s total budget, OpenRouter fallback and AI_PROVIDER_ORDER honoured.
- Pack fingerprint matching fixed (hex offsets).
- Groups: anonymous admins, `/تم`, cooldown 0, clearer errors for /addtogroup and missing default theme.
- Deleting a pack analysis: bot admins only; button shown only in private chat.
- group-settings.json is AES-GCM encrypted (src/private-store.ts, key from BOT_TOKEN). Keep ids out of commit messages.
- Recolor: eye whites, pupils, black and face parts stay locked (src/locked-colors.ts). Do not let AI output override this.
- Recolor: beak outline, shine and inside follow the beak color.
- Private /c and /r without a sticker show usage help.
- Webhook setup script requests callback_query, inline_query and my_chat_member.
- Template quick buttons use template ids (deleting a template no longer shifts them to the wrong one).
- Inline mode: each template names and opens its own pack instead of always UtyaDuck.
- "🚩 رنگ اشتباه" button (rep:<originKey>) sends the recolored sticker, pack and colors with roles to ADMIN_IDS.
- /rainbow (and 🌈 button): animated hue cycle; /vibe <mood>: AI picks the theme color (src/fx.ts). Re-run /setup to list the commands.
- /vibe now applies full AI palettes (3 variants in private, 1 in groups) with built-in fallbacks; added /disco. Rainbow: synced hue, darker outlines, gradients/keyframes included.
- FX menu (/fx, 🎇 button): rainbow, disco, pulse and 8 one-tap vibes; animated output falls back to fewer keyframes above 64 KB.
- Tests for these: tests/regressions.test.ts
