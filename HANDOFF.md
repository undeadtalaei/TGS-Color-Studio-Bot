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

### Current next change — vision cache fingerprint correctness
- Branch: `fix/vision-cache-image-fingerprint`.
- Finding: `src/vision-anatomy.ts` previously fingerprinted only the first and last 1024 base64 characters of each image. Two different images with matching edges but different middle content could share a cache key and reuse an incorrect visual-anatomy result.
- Proposed fix: hash the full base64 image payload, retain MIME type in the key, and add regression tests for middle-only differences, deterministic identical inputs, and MIME-type differences.
- PR: https://github.com/undeadtalaei/TGS-Color-Studio-Bot/pull/9 (OPEN, not merged).
- PR head at handoff update: `9d05d2630f6565a647706f00bcf771f13b51b1da`.
- Vercel status at last check: PENDING. Mergeability had not yet resolved; do not merge until checks are green and GitHub reports mergeable.

## Next actions (in order)
1. Recheck PR #9 metadata and latest head SHA.
2. Recheck Vercel/CI status; wait while pending, fix failures, and merge only after green checks and mergeability.
3. After merge, verify the merge commit and main branch state.
4. Continue audit of vision provider fallback, input validation, and timeout behavior in `src/vision-anatomy.ts`.
5. Update this handoff with exact PR, commit, CI, merge, and deployment state.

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
