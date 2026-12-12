# Test quality and runtime audit (2026-12)

Measured on `master` @ `06d6880` (2026-12-10), after more than 20 PRs merged that day, and re-verified on `89da1fe` (see below). Timing figures come from the `06d6880` runs. The machine had 4 vCPU and 15 GB RAM, with Node 22.23 and pnpm 10.12.1. All commands ran from `researchquest/`.

## Baseline: full verification on master

| Step | Command | Result | Wall time |
| --- | --- | --- | --- |
| Install | `pnpm install --frozen-lockfile` | pass | 6 s (warm store) |
| Lint | `pnpm run lint` | pass: 0 errors, 386 warnings | 6 s |
| Typecheck | `tsc -b` | pass | 5 s |
| Strict typecheck (not in CI) | `pnpm run typecheck:strict` | **fail: 217 errors** | 5 s |
| Unit and coverage | `vitest run --coverage` | pass: 167 files (1 skipped); 1216 passed, 140 skipped; thresholds met | 88 s |
| Production build gate | `pnpm run test:build` | pass: 2/2 | 15 s |
| Build | `pnpm run build:prod` | pass | 12 s |
| CI gates | `lint:migrations`, `check:design-tokens`, `check:bundle-budget` (702 of 752 KB gz), migration versions, env guard | pass | ≤ 1 s each |
| E2E (Chromium, `CI=1 --retries=0`) | `playwright test` | 155 passed, 2 skipped, **1 failed (flake, see #1)** | 145 s |
| First-run e2e | `pnpm run test:first-run` | pass: 5/5 | 11 s |
| Preview smoke | `vite preview` and `pnpm run preview-smoke` | pass: 2/2 | 3 s, plus a 12 s build |
| Edge API (Deno) | `deno test supabase/functions/api/tests/` | not run: the sandbox blocks deno.land and esm.sh | n/a |

**Re-verified on `master` @ `89da1fe`.** This head adds #1610 (Tailwind v4), #1612, #1614, #1617 and Dependabot #1604–#1609.
- Install, lint (0 errors, 389 warnings), `tsc -b`, `test:build`, `build:prod` and the CI gates all pass. The bundle is 730.8 of 752 KB gz, up 29 KB.
- Unit tests: 168 files passed (1 skipped); 1232 tests passed, 140 skipped.
- E2E: 158 passed, 2 skipped, 1 failed. The failure is a second, older flake, `backup-chooser-focus.spec.ts`; see #1. With #1618 applied, a full e2e run gives 159 passed, 2 skipped, 0 failed.

The unit run spent 87 s in total, but only 42 s of that was tests. Environment setup took 68.7 s, setup files 17.2 s and module import 17.6 s; these phases are summed across workers, so they add up to more than the wall time. **Most unit-test time is harness overhead, not tests.** Coverage itself costs almost nothing: 88 s with it, 90 s without.

## Top 10 prioritized actions

Effort: XS < 1 h, S ≈ half a day, M ≈ 1–2 days.

### 1. Fix the two e2e flakes. Impact: high (flaky red build). Effort: XS. Both fixed in #1618.
- **Axe mid-animation:** `axe-interactions.spec.ts › dark · desktop › new-idea dialog…` failed in the full run with a color-contrast violation of 4.43 against 4.5 on `.animate-in`. Run on its own, it passed 20/20. Under load, axe sampled the Radix fade-in while the text was still part-transparent. The scan was added to all four theme and layout combinations by #1597.
  - **Action:** `expectNoAxeViolations` now waits for every finite animation (`document.getAnimations()`) to finish before calling `analyze()`. A stress run of the axe specs with `--repeat-each=3 --workers=4` gave 141/141.
- **Backup chooser retry:** `backup-chooser-focus.spec.ts`, added in 0acfbab, fails **20–30% of runs even in isolation**. Playwright switches file-chooser interception on and off, without awaiting it, as `filechooser` listeners are added and removed. Between the test's two `waitForEvent` calls, the keyboard retry can open a native dialog that Playwright doesn't intercept. Adding a pause makes it worse (9 of 20 failed).
  - **Action:** keep a persistent `page.on("filechooser", () => {})` listener for the whole test. Result: 30/30. Any future spec that awaits more than one file chooser should use the same pattern.
- **Files:** `researchquest/e2e/a11y.ts`, `researchquest/e2e/backup-chooser-focus.spec.ts`

### 2. Make the Playwright browser path configurable. Impact: high (environment). Effort: XS.
- **Finding:** `@playwright/test` is pinned at 1.62.1, which expects browser build `chromium_headless_shell-1234`. Any machine with a different preinstalled build fails **158/158 tests in about 1 ms** with "Executable doesn't exist". That includes agent and cloud sessions, which are now the main way `master` gets verified. CI avoids it only because it runs `playwright install` each time, which costs time and network.
- **Action:** in all three configs, set `use.launchOptions.executablePath` from an env var such as `PW_CHROMIUM_PATH` when it is set. Document it in the README. This audit used an untracked override config to point at the preinstalled Chromium.
- **Files:** `researchquest/playwright.config.ts`, `playwright.first-run.config.ts`, `playwright.preview.config.ts`

### 3. Split Vitest into `node` and `jsdom` projects. Impact: high (about −15 s of CPU per run). Effort: S–M.
- **Finding:** 53 of the 168 unit files never touch the DOM (pure `utils/`, `lib/`, `store/` logic). Under jsdom they take **about 20 s** (25.6 s of environment time for 1 s of tests). Under `node` with no setup file, 49 of them pass in **4.5 s**. The global `src/test/setup.ts` touches `window`, which is the only reason every file pays for a DOM.
- **Action:** use `test.projects` with a `unit-node` project (`environment: 'node'`, matching `src/utils/**`, `src/test/lib/**`, `src/test/store/**`, `src/test/supabase/**` and so on) and a `dom` project for the rest. Move the `matchMedia`, `IntersectionObserver` and `localStorage` shims into a jsdom-only setup file. Four files still need DOM globals and stay on jsdom: `utils/alerts.test.ts`, `store/gamificationStore.test.ts`, `lib/demoSupabase.test.ts`, `editor/extensions.test.ts`.
- **Files:** `researchquest/vitest.config.ts`, `researchquest/src/test/setup.ts`

### 4. Remove the hard-coded `maxWorkers: 2`. Impact: high (−32% unit wall time). Effort: XS.
- **Finding:** on 4 cores, the unit suite took **90 s with 2 workers and 61 s with 4 workers**, with no failures. `vitest.config.ts`, `test:run` and `vitest.build.config.ts` all pin 2. GitHub's `ubuntu-24.04` runners also have 4 vCPU.
- **Action:** remove the pin, or set `maxWorkers: process.env.CI ? 4 : '75%'`, and drop `--maxWorkers=2` from `test:run`. Re-check peak RAM once after item 3 lands.
- **Files:** `researchquest/vitest.config.ts`, `researchquest/package.json`

### 5. 137 PG17 replica tests never execute (a silent blind spot). Impact: high (coverage of the XP integrity SQL). Effort: M.
- **Finding:** `xpIntegrityHardening.test.ts` (137 of 156 tests) and `reconcileUnappliedDelta.test.ts` (2) use `describe.skipIf(!PG17_AVAILABLE)`. Local and agent machines have no PG17 (this one has PG16), and GitHub Actions is currently billing-blocked. That leaves **about 10% of the unit suite (140/1356) running nowhere**, and the only signal is a "skipped" count nobody reads.
- **Action:** add `pnpm test:pg17`, which uses a Docker `postgres:17` or a documented apt recipe, and make the skip loud: print one `console.warn` banner per run naming the skipped suites. Consider failing when `CI=1` and PG17 is missing, so a broken CI install can't go green.
- **Files:** `researchquest/src/test/supabase/pg17ReplicaHarness.ts`, `xpIntegrityHardening.test.ts`, `reconcileUnappliedDelta.test.ts`, `.github/workflows/ci.yml`

### 6. Halve the axe matrix on pull requests. Impact: medium (about −25 s of e2e CPU). Effort: S.
- **Finding:** `axe-views.spec.ts` runs 8 routes × 2 themes × 2 layouts = 32 full WCAG scans, which is **49 s, 18% of all e2e test time**. `axe-interactions` adds another 17 s. Most contrast and structure problems show up in a single layout per theme.
- **Action:** on pull requests, run the diagonal only (light · desktop and dark · mobile). Run the full 4× matrix in the existing nightly `RQ_E2E_MATRIX=1` job.
- **Files:** `researchquest/e2e/a11y.ts` (`AXE_THEMES`, `AXE_LAYOUTS`), `researchquest/e2e/axe-views.spec.ts`, `researchquest/e2e/axe-interactions.spec.ts`

### 7. Remove duplicated CI e2e and build work. Impact: medium (about −25 s per CI run). Effort: XS–S.
- **Finding:**
  - `first-run-demo.spec.ts` runs in the default `playwright test` and again in the `test:first-run` step, which boots its own dev server (11 s).
  - `test:build` (`viteProductionBuild.test.ts`) runs two complete `vite build`s (14 s), and then CI runs `build:prod` anyway.
- **Action:** drop either the `test:first-run` CI step or the spec from the default run (via `testIgnore`). Change the source-marker test to scan the `dist/` that `build:prod` already produced, or make it the build step itself.
- **Files:** `.github/workflows/ci.yml`, `researchquest/playwright.config.ts`, `researchquest/src/test/viteProductionBuild.test.ts`, `researchquest/vitest.build.config.ts`

### 8. Speed up the slowest unit files by faking time instead of waiting. Impact: medium (about −5 s). Effort: S.
- **Finding:**
  - `CommandPalette.serverSearch.test.tsx` takes 3.1 s for 8 tests, about 0.35 s each, because every test waits through the real 250 ms `GLOBAL_SEARCH_DEBOUNCE_MS` inside `waitFor`.
  - `AddPaperView.test.tsx` (3.0 s) makes 65 `userEvent` calls that type character by character.
  - `useRelatedItems.test.tsx:88` sleeps for a real 100 ms.
  - `FocusWorkspace.test.tsx` (3.5 s, 36 tests) already uses fake timers, so it is fine.
- **Action:** use `vi.useFakeTimers({ shouldAdvanceTime: true })` and `advanceTimersByTime(250)` for the debounce. Use `userEvent.setup({ delay: null })`, or `user.paste`, where keystroke semantics don't matter. Replace the sleep with `waitFor` on the asserted state.
- **Files:** `researchquest/src/test/components/CommandPalette.serverSearch.test.tsx`, `AddPaperView.test.tsx`, `src/test/hooks/useRelatedItems.test.tsx`

### 9. Delete dead and low-value tests. Impact: low–medium (noise and setup cost). Effort: XS.
- **Finding:** `src/test/integration/paperWorkflow.test.tsx` builds a full mock harness and then contains a single empty `it.skip(...)`. Its own comment says it duplicates `usePapers.test.ts` and `AddPaperView.test.tsx` and was flaky. It shows up as the "1 skipped" file in every run. The `setTimeout(…, 0)` act-flushes in `useTasksSecurityExtended.test.ts` and `usePapersSecurity.test.ts` are fragile ordering assumptions; `waitFor` is more reliable.
- **Action:** delete `paperWorkflow.test.tsx`. Replace the `setTimeout(0)` flushes with `await waitFor(...)`.
- **Files:** `researchquest/src/test/integration/paperWorkflow.test.tsx`, `src/test/hooks/useTasksSecurityExtended.test.ts`, `src/test/hooks/usePapersSecurity.test.ts`

### 10. Ratchet the strict-type and lint debt instead of letting it rot. Impact: medium (quality signal). Effort: S.
- **Finding:** `typecheck:strict` exists but is not gated, and it reports **217 errors**: 91 in `src/lib/demoSupabase.ts`, 25 in `useFeedItems.ts`, 19 in `FocusWorkspace.tsx` and 15 in `backupQuest.ts`. Lint passes with **386 warnings**, mostly `no-explicit-any` and `no-unused-vars`. Unchecked counts only go up.
- **Action:** add a baseline-count check (`tsc -p tsconfig.strict.json | grep -c 'error TS'` must be ≤ the committed baseline), and use `eslint --max-warnings <baseline>`. Lower both baselines as files are cleaned up, starting with `demoSupabase.ts`. Alternatively, delete the script if strict mode is not a goal.
- **Files:** `researchquest/tsconfig.strict.json`, `researchquest/package.json`, `researchquest/eslint.config.js`, `.github/workflows/ci.yml`

## Reference data

**Slowest e2e files (summed test time, 158 tests, 276 s in total):** axe-views 49.0 s (32 tests), responsive-layout 24.9 s (11), dialog-focus-return 22.8 s (17), axe-interactions 17.3 s (17), authenticated-crud 13.4 s (6), today-plan 11.0 s (4), realtime-updates 10.9 s (3).

**Slowest unit files:** FocusWorkspace 3.5 s, CommandPalette.serverSearch 3.1 s, AddPaperView 3.0 s, CommandPalette 2.2 s, IdeasBoardBehavior 1.3 s, ManualEntryTab 1.3 s, useFeedItems 1.2 s. No single unit file dominates. The cost is spread across about 115 jsdom files, which is why items 3 and 4 have the biggest payoff.
