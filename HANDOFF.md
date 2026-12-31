# TGS Color Studio Bot — Project Handoff

> This file is the continuity record for work across ChatGPT conversations. Read it before making changes.

## Repository
- GitHub: https://github.com/undeadtalaei/TGS-Color-Studio-Bot
- Default branch: `main`
- Production URL: https://tgs-color-studio-bot.vercel.app/

## Working rules
1. Inspect the current repository and this handoff before starting work.
2. Make small, focused changes; preserve existing Telegram group and private-chat workflows.
3. Add or update tests for behavior changes.
4. Run the available checks (at minimum `npm run typecheck` and `npm test`) when the environment permits.
5. Never claim a change is merged, deployed, or Telegram-tested unless that exact step has been verified.
6. Update this file at the end of each meaningful stage with the new state and the next concrete task.
7. Do not repeat completed work. Check open PRs and current main before editing.

## Verified history
- PR #6: semantic `/edit` support. Merged; merge commit `ee15ef72bc866fcd83242b58e6f3b67ffccc44a1`.
- PR #7: vision service 404/fallback handling. Merged; merge commit `91f6a5394e1b4ab1f172083114102aac8b3f994c`.
- User reported Telegram tests for the prior changes as successful.

## Verified current state
### PR #8 — Improve semantic sticker edit safety and validation
- URL: https://github.com/undeadtalaei/TGS-Color-Studio-Bot/pull/8
- State: MERGED.
- Vercel status before merge: SUCCESS.
- Merge commit: `df046c9a45f769bc57e8796a5a9bea23813084e7`.
- Scope: strict finite numeric confidence validation in the inclusive 0–1 range; retain candidate-path allowlisting; add tests for valid/malformed confidence and unknown paths.
- Merge is verified; production behavior and Telegram workflow have not been independently retested after this merge.

### PR #9 — Complete image cache fingerprint
- URL: https://github.com/undeadtalaei/TGS-Color-Studio-Bot/pull/9
- State: MERGED.
- Merge commit: `df75be4d70e48cd0830088dfd62071f416502632`.
- Vercel check: SUCCESS before merge.
- Scope: full-image cache fingerprint with MIME type plus regression tests for middle-only content differences, deterministic inputs, and MIME type.
- Production and Telegram behavior have not been independently retested after merge.

## Current audit findings
- PR #9 is merged; its full-image cache fingerprint work is complete.
- Call-site inspection found Telegram preview thumbnails are capped at 1 MiB and encoded with `bytesToBase64`; supported detected formats are PNG, JPEG, WebP, and GIF.
- The vision input validator accepts PNG/JPEG/WebP/GIF, canonical base64, and payloads up to 1,400,000 encoded characters.
- The original timeout helper stopped its timer after response headers. The current branch changes it to keep the abort timer active through full response-body consumption for both Gemini and OpenRouter.
- Provider order defaults to Gemini then OpenRouter; `AI_PROVIDER_ORDER=openrouter,gemini` makes OpenRouter primary. When both are enabled, 12 seconds are reserved for the secondary provider within the 30-second overall budget. Gemini cycles keys/models; OpenRouter cycles configured/default models and cools down 429 key/model pairs.
- Invalid/empty provider-order configuration can disable both providers; explicit tests for provider order/fallback are still a follow-up.

## PR #10 — Validate vision image inputs and bound response reads
- URL: https://github.com/undeadtalaei/TGS-Color-Studio-Bot/pull/10
- Branch: `fix/vision-image-input-validation`.
- Latest pushed commit: `15b6e45648d08e0ded18303456500c6b733883f6` (fix test typing and timeout coverage).
- State: OPEN; not merged.
- Previous CI run #127 failed at TypeScript typecheck because `emptyParts` inferred as `any[]`; tests were skipped. The test now has a parameter-derived explicit type.
- New timeout regression tests cover delayed response headers and a stalled response body. These tests and the fix have not yet been CI-verified.
- Latest CI run #128 is QUEUED at the time of this handoff update.
- GitHub's Vercel commit status on the original PR head was SUCCESS. The Vercel API connection returned 403 `invalidToken`, so deployment detail/check-run inspection through that API is unavailable. Recheck the latest head's Vercel status before merge.
- PR #10 remains unmerged because CI has not passed.

## Next actions (in order)
1. Wait for CI run #128; inspect job conclusions and logs. Fix any failures and repeat.
2. Add focused tests for Gemini/OpenRouter provider order and fallback/failure classification, using mocked fetch responses rather than live credentials.
3. Recheck latest PR head, GitHub CI, Vercel status, and mergeability. Squash-merge only when all required checks are successful.
4. Verify the merge commit and production deployment independently; do not infer Telegram runtime success.
5. Update this handoff with exact merge/deployment results and next task.

## Important known code areas
- `src/semantic-vision.ts`: semantic model selection, confidence validation, candidate allowlist.
- `src/semantic-tgs-edit.ts`: exact-path TGS/Lottie recoloring and animation-safe transformations.
- `src/vision-anatomy.ts`: image analysis, caching, inflight deduplication, provider fallback and timeouts.
- `src/tgs-analyzer.ts`: TGS/Lottie analysis and color utilities.
- `src/app.ts`: Telegram bot routes and interaction flows.
- `src/types.ts`: environment and application types.
- `.github/workflows/ci.yml`: CI workflow.
- `package.json`: scripts include `typecheck` and `test`.

## Chat-to-chat continuation prompt
Copy the following into a new ChatGPT conversation:

> Continue the TGS Color Studio Bot project from the GitHub repository https://github.com/undeadtalaei/TGS-Color-Studio-Bot. First read the repository's HANDOFF.md on main and inspect the live GitHub state; do not rely only on this prompt or old chat summaries. Follow the handoff's working rules and next actions in order. In particular, recheck PR #8 and its latest CI/Vercel statuses before deciding whether to merge. Do not repeat completed work, do not claim deployment or Telegram testing without verification, and update HANDOFF.md with the exact result and next task before finishing. Work directly in GitHub using the connected tools where available.
