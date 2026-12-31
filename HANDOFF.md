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

### PR #10 — Validate vision image inputs and bound response reads
- URL: https://github.com/undeadtalaei/TGS-Color-Studio-Bot/pull/10
- State: MERGED via squash on 2026-12-31.
- PR head before merge: `3a68f6c312607c553255623dd0dae7681fe7ceec`.
- Squash merge commit: `9bdbcc21506a4373b46ed0a395bdc72ec1afed76`.
- CI run #129 on the final PR head: SUCCESS. Both `npm run typecheck` and `npm test` passed; all job steps completed.
- GitHub Vercel commit status on the final PR head: SUCCESS (Preview).
- GitHub Vercel commit status on the merge commit: SUCCESS (target: https://vercel.com/celestial-daa8/tgs-color-studio-bot/FiYQxXTfea3b9YfbqvwkkSECH6gJ).
- The Vercel status is a GitHub-reported deployment check; it does not by itself establish that the production domain is serving this exact deployment. Direct Vercel API access returned 403 `invalidToken`, so production deployment details/logs remain unverified.
- Scope: accept PNG/JPEG/WebP/GIF only; validate canonical base64 and cap encoded input at 1,400,000 characters; filter invalid inputs before cache/provider work.
- Timeout: keep the abort timer active through response-body consumption for both Gemini and OpenRouter. Regression tests cover delayed headers and a stalled response body.
- Telegram group/private-chat runtime behavior has not been independently retested after merge.

### PR #11 — Mocked vision provider order, fallback, and failure classification
- URL: https://github.com/undeadtalaei/TGS-Color-Studio-Bot/pull/11
- State: OPEN; not merged.
- Branch: `test/vision-provider-fallback`.
- Latest head commit at handoff update: `585fe383a774ca889e1511ceb357aab1df004e57`.
- Earlier test commits: `ecb60ad2452e3f3c5bbf6f2db70576d6e8334dcb`, `c4198d79563f03179da9f81c8efd75263dbfb56c`.
- Commit message: `test: cover vision provider order and fallback`.
- Scope: five mocked integration tests in `src/vision-anatomy.test.ts`:
  1. OpenRouter-first selection when explicitly configured.
  2. Gemini-to-OpenRouter fallback.
  3. OpenRouter-to-Gemini fallback.
  4. Gemini quota exhaustion classification.
  5. Malformed provider JSON classification.
- No production source behavior was changed in this PR.
- GitHub Actions run #132 (run ID `52936826520`) completed FAILURE: TypeScript typecheck passed, but the malformed-JSON classification test inherited Gemini model cooldown state from the preceding quota test and received `quota_exceeded` instead of `parse_error`.
- Fixed test isolation by giving the parse-classification test a unique mock Gemini API key.
- GitHub Actions run #135 (run ID `52936985740`) on head `585fe383a774ca889e1511ceb357aab1df004e57` completed SUCCESS. Dependency installation, TypeScript typecheck, unit & route tests, and all job steps passed.
- GitHub Vercel commit status for this PR head: SUCCESS; target `https://vercel.com/celestial-daa8/tgs-color-studio-bot/GxV1LGb3HVG7XqH1JSHYTGot2AYB`. This is a GitHub-reported Vercel status, not independent proof that the production domain serves this deployment.
- Vercel Preview Comments check reported SUCCESS, but the combined Vercel commit status was still PENDING. Do not treat the Preview Comments check as deployment success.
- Do not merge PR #11 without explicit user authorization after reviewing CI.

## Current audit findings
- Telegram preview thumbnails are capped at 1 MiB and encoded with `bytesToBase64`; supported detected formats are PNG, JPEG, WebP, and GIF.
- Provider order defaults to Gemini then OpenRouter; `AI_PROVIDER_ORDER=openrouter,gemini` makes OpenRouter primary. With both providers enabled, 12 seconds are reserved for the secondary provider within the 30-second overall budget. Gemini cycles configured keys/models; OpenRouter cycles configured/default models and applies per-key/model cooldown on HTTP 429.
- Invalid or whitespace-only `AI_PROVIDER_ORDER` can disable both providers; this remains a separate behavior decision and needs explicit tests or a validation fix after PR #11.

## Next actions (in order)
1. PR #11 is OPEN, mergeable, and CI run #135 passed; report this and wait for explicit user authorization before merging.
2. After PR #11 is resolved, independently smoke-test relevant Telegram private-chat and group flows; do not claim these tests until performed.
3. Then address invalid/whitespace-only `AI_PROVIDER_ORDER` handling with a deliberate validation rule and regression tests.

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

> Continue the TGS Color Studio Bot project from https://github.com/undeadtalaei/TGS-Color-Studio-Bot. First read HANDOFF.md on main and inspect the live GitHub state. PR #10 is merged. PR #11 is open and mergeable on branch test/vision-provider-fallback with mocked provider order/fallback/classification tests. Its first CI run #132 failed because the parse-classification test inherited Gemini cooldown state; a unique mock key fixed test isolation. CI run #135 on head 585fe383a774ca889e1511ceb357aab1df004e57 passed completely, including typecheck and unit/route tests. Wait for explicit user authorization before merging PR #11. Do not merge PR #11 without explicit user authorization. Preserve the working rules, do not claim deployment or Telegram testing without verification, and update HANDOFF.md with exact current state before finishing.
