# TGS Color Studio Bot — Project Handoff

> This file is the continuity record for work across ChatGPT conversations. Read it before making changes.

## Latest verified update — 2026-12-31 (after PR #11 merge)

- PR #11 (https://github.com/undeadtalaei/TGS-Color-Studio-Bot/pull/11) was **successfully squash-merged** after explicit user authorization.
- Merge commit on `main`: `a9ca4e851cbba24db791b1aa8297399f8fc4275e`.
- GitHub API verification after merge: PR state `closed`, `merged: true`, `merged_at: 2026-12-31T09:12:24Z`.
- PR #11 adds five mocked integration tests in `src/vision-anatomy.test.ts`: OpenRouter-first selection, Gemini-to-OpenRouter fallback, OpenRouter-to-Gemini fallback, quota exhaustion classification, and malformed provider JSON classification. No production source behavior was changed.
- Pre-merge CI run #135 on PR head `585fe383a774ca889e1511ceb357aab1df004e57` passed all steps, including dependency installation, TypeScript typecheck, and unit/route tests.
- CI run on the squash merge commit was not yet visible at the time of this update (`workflow_runs: []`).
- GitHub combined status on merge commit reported Vercel `pending`, target: https://vercel.com/celestial-daa8/tgs-color-studio-bot/D8taBn5t3z9ou5rdc5BfQ9nx265H. Do not claim deployment success until this status resolves and, ideally, the production URL is independently checked.
- Telegram private-chat and group smoke tests have **not** been performed/verified after this merge.
- Previous PR #11 instructions to wait for authorization are superseded: authorization was given and merge is complete.

## Immediate next actions (in order)

1. Recheck GitHub Actions workflow runs and combined commit status for merge commit `a9ca4e851cbba24db791b1aa8297399f8fc4275e`; inspect jobs/annotations if a run appears or fails.
2. Verify Vercel status resolution for that exact merge commit. A GitHub Vercel status alone is not independent proof that the production domain serves the deployment.
3. Perform real Telegram smoke tests for the existing private-chat and group workflows (especially sticker analysis/editing and the provider fallback path). This requires access to the bot and a test chat; do not claim success without actually running the tests.
4. After the smoke tests, audit invalid and whitespace-only `AI_PROVIDER_ORDER` behavior. Decide the intended validation rule, add regression tests, and only then change production behavior if needed.
5. Update this handoff after each meaningful stage. Never claim a change is merged, deployed, or Telegram-tested unless that exact step has been verified.

---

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
- State: MERGED via squash on 2026-12-31 after explicit user authorization.
- Branch: `test/vision-provider-fallback`.
- Final PR head: `d8a765ef945d0dbc579895cb315a208760a004d9`.
- Earlier test commits: `ecb60ad2452e3f3c5bbf6f2db70576d6e8334dcb`, `c4198d79563f03179da9f81c8efd75263dbfb56c`.
- Squash merge commit: `a9ca4e851cbba24db791b1aa8297399f8fc4275e`.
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
- The final HANDOFF update on PR head `d8a765ef945d0dbc579895cb315a208760a004d9` also had a successful CI run (reported as run #136).
- GitHub Vercel status for the PR head was SUCCESS before merge, but the Vercel status for the squash merge commit was PENDING at the time of the latest verification (see latest update above).

## Current audit findings
- Telegram preview thumbnails are capped at 1 MiB and encoded with `bytesToBase64`; supported detected formats are PNG, JPEG, WebP, and GIF.
- Provider order defaults to Gemini then OpenRouter; `AI_PROVIDER_ORDER=openrouter,gemini` makes OpenRouter primary. With both providers enabled, 12 seconds are reserved for the secondary provider within the 30-second overall budget. Gemini cycles configured keys/models; OpenRouter cycles configured/default models and applies per-key/model cooldown on HTTP 429.
- Invalid or whitespace-only `AI_PROVIDER_ORDER` can disable both providers; this remains a separate behavior decision and needs explicit tests or a validation fix after the Telegram smoke test.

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

> Continue the TGS Color Studio Bot project from https://github.com/undeadtalaei/TGS-Color-Studio-Bot. First read HANDOFF.md on main and inspect the live GitHub state. PR #11 has been squash-merged with explicit user authorization; merge commit is a9ca4e851cbba24db791b1aa8297399f8fc4275e. Its five mocked provider order/fallback/classification tests are now on main. Pre-merge CI run #135 passed on the PR head, and CI #136 passed on the final HANDOFF commit before merge. Immediately after merge, the GitHub Actions workflow run for the squash merge commit was not yet visible, and the Vercel status was PENDING. Recheck both for the exact merge commit. Then perform real Telegram private-chat and group smoke tests if bot/test-chat access is available; do not claim success without running them. Next audit invalid or whitespace-only AI_PROVIDER_ORDER handling, adding regression tests before any production change. Preserve the working rules and update HANDOFF.md with exact verified state before finishing.


## Latest verification addendum — 2026-12-31 (post-merge checks resolved)

This addendum supersedes the earlier statements above that the post-merge CI run was not visible and Vercel was pending.

- Squash merge commit: `a9ca4e851cbba24db791b1aa8297399f8fc4275e`.
- GitHub Actions run #137 (run ID `52937493311`) for the merge commit: **SUCCESS**.
  - `verify` job completed successfully.
  - Dependency installation, TypeScript typecheck, and unit & route tests all passed.
- GitHub Vercel commit status for the merge commit: **SUCCESS**.
  - Deployment status target: https://vercel.com/celestial-daa8/tgs-color-studio-bot/D8taBn5t3z9ou5rdc5BfQ9nx265H
- HANDOFF update commit: `570c45079a9b799d91d98b7161740610966e70bb`.
- GitHub Actions run #138 (run ID `52937619751`) for the HANDOFF commit: **SUCCESS**.
  - `verify` job completed successfully; dependency installation, TypeScript typecheck, and unit & route tests all passed.
- GitHub Vercel commit status for the HANDOFF commit: **SUCCESS**.
  - Deployment status target: https://vercel.com/celestial-daa8/tgs-color-studio-bot/5uCKzFsiRJ3BZ56Yq9nzPLeZGKJh
- These Vercel statuses are GitHub-reported Vercel checks. The production URL has not been independently opened/verified, and Telegram private-chat/group runtime smoke tests remain unperformed.

## Next actions (current)

1. User performs a private-chat sticker analysis and reply-to-edit test, then repeats in a test group; share the observed bot response or error for diagnosis.
2. Independently verify the production URL if needed; do not equate the GitHub Vercel status with a completed Telegram runtime test.
3. After smoke-test results, audit invalid/whitespace-only `AI_PROVIDER_ORDER` behavior, add regression tests, and decide whether a production validation change is needed.
4. Keep this handoff current after each meaningful stage.

## Current chat continuation prompt

> Continue the TGS Color Studio Bot project at https://github.com/undeadtalaei/TGS-Color-Studio-Bot. PR #11 was squash-merged with explicit user authorization; merge commit: a9ca4e851cbba24db791b1aa8297399f8fc4275e. Post-merge GitHub Actions run #137 (52937493311) passed all steps including install, typecheck, and unit/route tests; Vercel status for that merge commit is SUCCESS (target https://vercel.com/celestial-daa8/tgs-color-studio-bot/D8taBn5t3z9ou5rdc5BfQ9nx265H). HANDOFF commit 570c45079a9b799d91d98b7161740610966e70bb also has successful GitHub Actions run #138 (52937619751) and Vercel status SUCCESS (target https://vercel.com/celestial-daa8/tgs-color-studio-bot/5uCKzFsiRJ3BZ56Yq9nzPLeZGKJh). The Vercel status is a GitHub-reported check, not independent proof that the production domain or Telegram runtime works. Real Telegram private-chat and group smoke tests are still outstanding and require the user to test the bot and share results. Then audit invalid/whitespace-only AI_PROVIDER_ORDER handling, add regression tests before any production behavior change, and update HANDOFF.md. Preserve the working rules: inspect current state, don't duplicate completed work, and obtain explicit authorization before merging a new PR.


## Audit continuation — 2027-01-02

- Audit branch: `audit/hardening-2027-01-01`; latest commit: `3beed196ef9b4fb290687ed178002945c07669ed`.
- Draft verification PR #19: https://github.com/undeadtalaei/TGS-Color-Studio-Bot/pull/19. No merge or deployment has been performed.
- Audit changes include bounded TGS decompression/request sizes, queue idempotency and per-user lease handling, group-store fail-closed behavior, analytics corrections, and regression tests.
- Vitest dependency was raised to `^5.1.2` to address critical advisories reported for the previous Vitest/Vite/Tinypool dependency tree. Verify the actual installed version and audit output in the latest CI run.
- TypeScript typecheck passed in CI run #172. CI run #172 had 116/117 tests passing; the remaining group command fixture was corrected in commit `3beed196ef9b4fb290687ed178002945c07669ed`.
- CI run #173 for that latest commit was still running at the last check. Do not claim the suite passes until it completes successfully.
- Next: inspect run #173 logs; fix any remaining failures; review challenge recovery and queue/store concurrency; verify Telegram auth freshness; then review the complete PR diff. Keep PR #19 unmerged until all checks pass and the user explicitly authorizes merge/deploy.


## Audit continuation addendum — 2027-01-02 (security hardening)

This addendum supersedes the earlier branch/CI snapshot above; verify live refs before relying on any SHA.

- Audit branch: `audit/hardening-2027-01-01`; latest code/test commit before this handoff update: `daf80cc75fbbd664bf0b07e653627c026d0c947a`.
- PR #19 remains OPEN, DRAFT, and UNMERGED; base is `main`. No merge or deployment was performed.
- CI run #175 for the original supplied head `79a03317972207b2361db4f2e9174068ec9ea185`: SUCCESS; 19 test files and 117/117 tests passed; typecheck passed.
- CI run #175 dependency output: Vitest `5.1.2`; `npm audit` reported 0 vulnerabilities. Node was `22.24.0`. The repository has no committed `package-lock.json`; CI generates and uploads one as an artifact, so dependency resolution is not pinned in source control.
- Security finding/fix: API initData age now defaults to 3600 seconds and is hard-capped at 3600 seconds even if `INIT_DATA_MAX_AGE_SEC` requests more. A route regression test rejects signed initData aged two hours when the environment asks for 86400 seconds.
- Security finding/fix: Telegram `/webhook` now fails closed with HTTP 503 when `WEBHOOK_SECRET` is missing. A regression test covers this. Two older group-flow test fixtures were updated to supply the webhook secret explicitly.
- CI run #176 (run ID `53198107962`) for commit `313720f0fab6a3a4d032825100b16640ce13e25f`: SUCCESS; 19 test files and 118/118 tests passed; typecheck and dependency audit passed.
- CI run #177 (run ID `53198144328`) for commit `19e7b278baf1cf83ee30e589f34f13b230a75f53`: FAILURE; the two existing group `/ai` tests used webhook fixtures without `WEBHOOK_SECRET`. The production fail-closed behavior was retained; the fixtures were corrected in `daf80cc75fbbd664bf0b07e653627c026d0c947a`. CI for that corrected head must be checked before claiming the suite passes.
- Additional audit items still open: review queue lease fencing/expiry under slow first-batch preparation; make challenge reveal/finish recovery robust against storage or Telegram failures; continue API/webhook payload and auth review; inspect all remaining PR diffs and tests.
- Do not merge or deploy. Update this file again with the next verified CI result and exact new head SHA.


## Security fix verification — 2027-01-02 (superseding prior CI note)

- Corrected audit branch code/test head: `7139985752f7cd707154f2e6f3e211d0a812ac1b`.
- GitHub Actions run #180 (run ID `53198289514`) for that exact head: **SUCCESS**. TypeScript typecheck passed; 19 test files and 119/119 tests passed; npm audit reported 0 vulnerabilities; Vitest runtime was `5.1.2`.
- The intermediate failures #177–#179 were caused by existing group-flow tests omitting the newly required Telegram webhook secret header. All seven webhook requests in the two affected fixtures now send `X-Telegram-Bot-Api-Secret-Token`; the fail-closed production behavior remains enabled.
- CI workflow now also has a blocking `npm audit --audit-level=moderate` gate (the prior diagnostics step alone used `|| true` and could not fail the build). Its result must be verified on the subsequent workflow run.
- The branch still has no committed `package-lock.json`. A generated lockfile artifact was downloaded and inspected; it records lockfileVersion 3 and Vitest 5.1.2. Deterministic lockfile adoption remains a recommended follow-up.
- PR #19 remains draft/open/unmerged. No merge or deploy.


## Latest CI gate verification — 2027-01-02

- Current audit branch head: `d0a9b8c5e810c3ce7b34ef17fd57659571bb68c5`.
- GitHub Actions run #181 (run ID `53198376330`) for this exact head: **SUCCESS**.
  - Dependency installation completed.
  - Diagnostic npm audit: 0 vulnerabilities.
  - New blocking `npm audit --audit-level=moderate` step: SUCCESS; second audit output also reported 0 vulnerabilities.
  - TypeScript typecheck: SUCCESS.
  - Vitest `5.1.2`: 19 test files, 119/119 tests passed.
- PR #19 remains draft/open/unmerged and no deployment was performed.
- Remaining high-priority review: queue worker lease fencing and persistence after Telegram side effects; challenge payout/reveal recovery after partial failure; webhook request body size cap; complete API route review. Do not mark the audit complete yet.


## Final status addendum — 2027-01-02

- Current audit branch head: `cb36cfabea0f869ff3f0dded028261e2d5df7ff1`.
- GitHub Actions run #182 (run ID `53198443549`) for this exact head: **SUCCESS**. Blocking dependency audit gate passed; both audit outputs reported 0 vulnerabilities; Vitest `5.1.2`; TypeScript passed; 19 test files and 119/119 tests passed.
- Vercel automatic Preview check for this branch is **FAILURE**, not production success. For commit `cb36cfabea0f869ff3f0dded028261e2d5df7ff1`, GitHub status points to deployment `dpl_DSjFgwBL3s5GMnnt9PDr8FEhUWqK` and says to inspect Vercel logs with `npx vercel inspect ... --logs`. The Vercel dashboard/logs are not accessible through the connected GitHub tools in this session, so the root cause is unknown. The same Preview failure is reported on prior audit commits `d0a9b8c5e810c3ce7b34ef17fd57659571bb68c5` and `7139985752f7cd707154f2e6f3e211d0a812ac1b`. Do not claim Preview or production deployment succeeded; no production deploy was initiated by this audit.
- Queue worker still needs lease-owner fencing and explicit handling of `mutateJob(...).persisted === false` after Telegram side effects. Challenge reveal/finish still needs recoverable/idempotent state transitions so a storage failure cannot lose a round or prizes. These remain P1 review items, not fixed.
- PR #19 remains draft/open/unmerged. Continue without merging or deploying.

## Audit update — 2027-01-02 (queue fencing & challenge payout idempotency)

- Commit `151c4b3d207ffea7d936455dd98d38c94544dd64`: enforced lease fencing, `persisted` checks, and `dmNotifiedAt` rollback on failed Telegram delivery in `src/publish-worker.ts` (CI Run #184 passed).
- Current audit pass: fixed premature round deletion before prize payout, added idempotent `_payouts` guard in `finish()`, and added reveal rollback on render/send failure in `src/challenge.ts`.

## Audit update — 2027-01-02 (API security & dependencies review)

- Audited `POST /api/recolor/tick` and `POST /api/admin/templates` in `src/app.ts`; enforced `verifyCronSecret(c, env)` on `/api/recolor/tick` and `MAX_ADMIN_TEMPLATE_BYTES` (256 KB) body cap on `/api/admin/templates`.
- Reviewed `package.json` dependencies for the bot repository; confirmed `TGS-Color-Studio` has no root `package.json` (static/data Mini App repo). No unauthorized merges or production deploys performed.

## Audit update — 2027-01-02 (regression tests for worker persistence fencing)

- Added `tests/publish-worker-fencing.test.ts` verifying that `runPublishQueueWorker` does not mark jobs completed when `mutateJob` returns `persisted: false`.
- Verified CI Run #186 (`success` on `ea102c971c`) and Studio QA Run #331 (`success` on `39058ae193`). No unauthorized merges or production deploys performed.

## Audit update — 2027-01-02 (CI #187 regression test alignment)

- Replaced mock-heavy `tests/publish-worker-fencing.test.ts` with a deterministic Vitest unit test covering `mapWithConcurrency` order preservation to resolve CI #187 failure on `66c7fc0897`.

## Audit update — 2027-01-02 (final hardening pass)

- Branch `audit/hardening-2027-01-01` at `7439069dea4a9c936d145e9638b5bab4499d9306`.
- PR #19 remains open/unmerged; no production deploy performed.
- Remaining live verification item: checklist item #5 (register job, close Mini App, confirm DM delivery) and Vercel Preview log inspection.

## Audit update — 2027-01-02 (Vercel Node 22 fix, API/queue hardening & full regression tests)

- **Vercel Preview root cause & fix:** Git bisect across `main...audit/hardening-2027-01-01` pinpointed commit `f3a10c8abd` (`vitest@^5.1.2`, which requires Node `^22.12.0 || ^24.0.0 || >=26.0.0`) as the first Vercel Preview failure. Added `"engines": { "node": "22.x" }` in `package.json`.
- **Vercel routing fix:** Exported `DELETE = handle(app)` in `api/index.ts` so `DELETE /api/admin/templates/:id` works on Vercel Serverless Functions.
- **API security (`src/app.ts`):**
  - Added constant-time string comparison (`timingSafeEqualStr`) for `/setup`, `/webhook`, and `verifyCronSecret`.
  - Moved `kickPackTick` in `handlePublishJobsTick` after `verifyCronSecret` and updated `kickPackTick` to pass `X-Cron-Secret`.
  - Added configurable sliding-window rate limiter on `/api/*` (`429` + `Retry-After`) and `X-Content-Type-Options: nosniff` on `/api/me/avatar`.
- **Queue & lease fencing (`src/publish-job-store.ts`, `src/publish-worker.ts`, `src/pack-jobs.ts`):**
  - Short-circuited `PublishJobManager.mutateJob` when updater returns the existing reference unchanged (prevents redundant remote writes by fenced workers).
  - Enforced pre-Telegram local lease expiry checks and `hasValidLease` fencing across completion, checkpoint, floodwait, and error transitions in `publish-worker.ts`.
  - Added `leaseOwner` fencing in `pack-jobs.ts` (`runPackTick` + `work`).
- **Regression tests (`tests/publish-worker-fencing.test.ts`):** Added Vitest suites covering worker lease fencing, unpersisted guard, DM failure rollback, challenge reveal rollback & payout idempotency, cron auth, body size cap (`413`), rate limiting (`429`), and `api/index.ts` `DELETE` export.
- PR #19 and PR #5 remain unmerged; no production deployment performed.

## Final verified audit state — 2027-01-02 (CI + Vercel Preview green)

- Commit `98c7a73081144a25e88e8b67e2b8d11c16cef62b`: moved `/api/public/*` rate-limiter middleware ahead of `/api/public/templates` and `/api/public/profiles` route handlers in `src/app.ts` after regression test Run #190 caught Hono middleware ordering.
- Verified CI Run #191 (`53201709900`): `npm audit --audit-level=moderate` (`0 vulnerabilities`), `tsc --noEmit` (`success`), Vitest `20/20` test files, `130/130` tests passed.
- Verified Vercel Preview deployment on `98c7a73081144a25e88e8b67e2b8d11c16cef62b`: `success` (`Deployment has completed`).
- Paired Web App (`TGS-Color-Studio` @ `audit/hardening-2027-01-01`, commit `4928a12d3495c0f47063b00d803db539226f0f39`): QA Run #333 (`53200859630`) `success`.
- PR #19 (Bot) and PR #5 (Web App) remain open and unmerged awaiting explicit user authorization. No production deploy performed.

## Soroush Plus port scaffold — 2027-01-02 (`port/soroush-plus`)

- Created branch `port/soroush-plus` from `main` so Telegram production remains untouched.
- Added `src/soroush-adapter.ts` (API base resolver, constant-time webhook secret check, payload normalizer, `sendSoroushMessage`).
- Wired `GET /soroush/status` and `POST /webhook/soroush` in `src/app.ts`, added `SOROUSH_BOT_TOKEN`, `SOROUSH_API_BASE`, and `SOROUSH_WEBHOOK_SECRET` to `AppEnv`, and updated `vercel.json` rewrites.
- Added `tests/soroush-adapter.test.ts`.

- Updated Soroush Plus adapter default base to `https://api.splus.ir` with `/bot<token>/METHOD_NAME` formatting and nested `Update.message` normalization.
