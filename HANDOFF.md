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

## PR #10 — Validate vision image inputs and bound response reads
- URL: https://github.com/undeadtalaei/TGS-Color-Studio-Bot/pull/10
- State: MERGED via squash on 2026-12-31.
- PR head before merge: `3a68f6c312607c553255623dd0dae7681fe7ceec`.
- Squash merge commit: `9bdbcc21506a4373b46ed0a395bdc72ec1afed76`.
- CI run #129 on the final PR head: SUCCESS. Both `npm run typecheck` and `npm test` passed; all job steps completed.
- Earlier CI run #127 exposed an implicit-any test fixture; this was fixed with an explicit parameter-derived type.
- GitHub Vercel commit status on the final PR head: SUCCESS (Preview).
- GitHub Vercel status on the merge commit: PENDING at last inspection. The connected Vercel API returned 403 `invalidToken`, so deployment details/logs could not be retrieved. Production deployment is NOT yet verified.
- Scope: accept PNG/JPEG/WebP/GIF only; validate canonical base64 and cap encoded input at 1,400,000 characters; filter invalid inputs before cache/provider work.
- Timeout: keep the abort timer active through response-body consumption for both Gemini and OpenRouter. Regression tests cover delayed headers and a stalled response body.
- Telegram group/private-chat runtime behavior has not been independently retested after merge.

## Current audit findings
- Telegram preview thumbnails are capped at 1 MiB and encoded with `bytesToBase64`; supported detected formats are PNG, JPEG, WebP, and GIF.
- Provider order defaults to Gemini then OpenRouter; `AI_PROVIDER_ORDER=openrouter,gemini` makes OpenRouter primary. With both providers enabled, 12 seconds are reserved for the secondary provider within the 30-second overall budget. Gemini cycles configured keys/models; OpenRouter cycles configured/default models and applies per-key/model cooldown on HTTP 429.
- Invalid or whitespace-only `AI_PROVIDER_ORDER` can disable both providers; explicit tests for provider ordering and fallback classification remain a follow-up.

## Next actions (in order)
1. Verify the Vercel status for the production deployment from the merge commit and record the final result.
2. Add mocked tests for Gemini/OpenRouter provider ordering, secondary-provider fallback, and failure classification.
3. Independently smoke-test the relevant Telegram private-chat and group flows; do not claim these tests until performed.
4. Continue with the next scoped vision-anatomy reliability issue after the above checks.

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

> Continue the TGS Color Studio Bot project from the GitHub repository https://github.com/undeadtalaei/TGS-Color-Studio-Bot. First read the repository's HANDOFF.md on main and inspect the live GitHub state; do not rely only on this prompt or old chat summaries. Follow the handoff's working rules and next actions in order. PR #10 is already squash-merged; first verify its production Vercel deployment and continue with the next actions listed in HANDOFF.md. Do not repeat completed work, do not claim deployment or Telegram testing without verification, and update HANDOFF.md with the exact result and next task before finishing. Work directly in GitHub using the connected tools where available.
