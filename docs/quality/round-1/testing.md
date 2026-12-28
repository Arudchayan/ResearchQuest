# Testing & DX seat

> Written by an independent reviewer on 26 December 2026 about the app as it was then, before the overhaul.
> Many findings are fixed since; [the roadmap](../ROADMAP.md) says what is left. Scripts and screenshots named here are not published.

## Verdict — 56/100
The unit suite is better than its size suggests: it caught 10 of 15 injected bugs, including dropped rollbacks, missing user_id filters and date off-by-ones. The delivery signal around it is broken: master CI is red on its latest run, takes 21–26 minutes, and most master commits are cancelled before verification. Coverage floors measure only imported files, debt gates are absent (strict errors 217→496 since 2026-12-10), and docs have drifted.

## Findings
| id | sev | what is experienced | evidence (verified) | root cause / fix | eff |
|--|--|--|--|--|--|
|T1|critical|Master red; a real PR also fails after 26 min|`gh run view 51872556427`: backup-chooser-focus.spec.ts:29, evidence-clip.spec.ts:52, paper-bibliographic-metadata.spec.ts:140 fail twice each. Backup spec was "fixed" (#1618) and still fails; also the one failure on PR run 51936421738|Timing-dependent specs. Make the three deterministic (gate on app state/routes), quarantine only with an issue; `--fail-on-flaky-tests` once green|M|
|T2|high|20+ min feedback; most master pushes never verified|Last 60 master CI runs: 19 success, 5 failure, 36 cancelled. Run 51857771771: coverage 5.4 min, e2e 12.2 min, serial in one job|ci.yml single job; `cancel-in-progress` applies to master. Split lint/type, unit, e2e (sharded 3–4) jobs; cancel only PRs; e2e against the built dist|M|
|T3|high|Coverage floors (60/50/55/60) overstate: untested files are invisible|vitest 4.1 removed `coverage.all`; vitest.config.ts still sets it. One-test coverage run reported 2 files of 383|Add `coverage.include:['src/**/*.{ts,tsx}']`; re-baseline floors from the true number|S|
|T4|high|Lost-update, duplicate-row and privacy regressions can ship|Survivors: removed `updated_at` precondition in useTasks saveChecklistEdit (49 files green); removed `dedupeById` in useEntityCrud create (80 files green — the duplicate-task bug in CHANGELOG); removed realtime `user_id=eq` filter for tasks; `await`→`void` in signOut.ts cache clear; default paper status "To Read"→"Reading"|Hand mock (src/test/mocks/supabase.ts) ignores filters and payloads, so only explicit `eq` spies catch them. Add five behaviour tests; move hook tests to the stateful demoSupabase|S then L|
|T5|high|"Isolation" e2e gives false assurance; it cannot fail for any auth/RLS bug|e2e/multi-user-isolation.spec.ts: two browser contexts, each its own in-memory demo. realtime-updates.spec.ts "independent scopes" is the same|Delete, or replace with a two-user RLS test on the PG17 harness|S/M|
|T7|medium|16 MB / 78 PNGs "snapshots" never compared|e2e/redesign-visual.spec.ts is skipped without RQ_VISUAL_QA, only writes screenshots; no toHaveScreenshot anywhere; playwright.redesign.config.ts has no testMatch/webServer|Delete all three; if wanted, 8 real `toHaveScreenshot` views|S|
|T8|medium|Type and lint debt grows unchecked|strict 217 (docs/test-audit-2026-12.md)→496; lint 386→437 (269 `any`, 257 of them in tests; 12 in src). e2e (12.5k lines) is in no tsconfig except one smoke spec. tsconfig.strict.json excludes files that no longer exist|Ratchet: `--max-warnings`, strict error baseline; add tsconfig.e2e. Fixing test `any`s removes most warnings|S|
|T9|medium|Slow local loop (≈3–6 min here)|unit1/unit2: environment 256 s + setup 61 s + import 71 s vs tests 265 s; `maxWorkers:2` pinned; every pure utils/lib/scripts test boots jsdom with `css:true`. CI: env 181 s, tests 283 s|`test.projects` node/dom split, `css:false`, unpin workers. Already recommended in the audit doc, still not done|S|
|T10|medium|Redundant work|first-run-demo runs inside default e2e (not in testIgnore) and again as test:first-run; builds happen in test:build, build:prod, preview-smoke, Lighthouse; Lighthouse assert is `continue-on-error`|Ignore one; reuse dist artifact; make assert blocking or drop|S|
|T11|medium|Edge gateway tests (1,681-line service-role router) not runnable offline; unpinned remote imports|`deno test supabase/functions/api/tests/` fails on deno.land/esm.sh; `--no-lock` in CI. Paper (45) and delete-account (6) tests pass offline. Edge mutations therefore UNVERIFIED|Commit a lockfile, npm: specifiers via package.json|S|
|T12|medium|New contributor is misled|README says Tailwind 3 (package.json: 4) and feed source UI "incomplete" (FeedSourcesPanel.tsx exists); CONTRIBUTING says happy-dom default (jsdom) and lists components/analysis (absent); no PG17/Deno/Playwright setup; CHANGELOG is one "Unreleased" block|Rewrite to one short accurate page; add `pnpm check` (lint+type+unit)|S|
|T13|low|Style/source-text tests break on refactor, not on bugs|layoutWrappers.test.ts (greps TSX for class strings); 73 `toHaveClass` (NotesView.rerender, TaskManagerLayout `.closest(".p-4, .p-3")`, AppShellA11y)|Replace with e2e layout/axe checks or delete|S|

## Delete list
multi-user-isolation.spec.ts; "independent scopes" realtime test; redesign spec, config, 16 MB snapshots; pm-tour.mjs/pm-tour2.mjs (356 lines, hard-coded C:/Users/DELL paths); integration/paperWorkflow.test.tsx (one empty skip); layoutWrappers class greps; duplicate first-run run; strict-gate fixtures and stale excludes if strict is not adopted; docs/test-audit once actioned.

## Boldest change
Make one stateful fake backend (demoSupabase, already contract-tested in demoContract.test.ts) the only test double for hooks and views, replacing per-file `vi.mock` chains (511 `vi.mock` calls, ~1,046 `toHaveBeenCalled*`). Tests then assert stored rows, not builder calls, and many single-bug files merge. Cost: 1–2 weeks, incremental by domain; run mutation spot checks before and after. Do T1–T4 first.

## Preserve
PG17 replica tests (they do run in CI: only 1 skip there); SQL/RLS audit and migration/CORS/CSP guard scripts; useEntityCrud failure tests (ordering, rejected, missingRow); timezone tests (dueDateBerlin, time); axe sweeps; test:build marker gate; bundle budget; preview smoke and browser matrix; pinned action SHAs.

Method: mutations ran one at a time in a throwaway copy (now deleted); logs testing/mut-*.txt, ci-*.log. PG17 and api Deno tests not run locally; e2e not run locally (CI logs used).
