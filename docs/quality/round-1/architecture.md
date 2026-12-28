# Architecture & code quality

> Written by an independent reviewer on 26 December 2026 about the app as it was then, before the overhaul.
> Many findings are fixed since; [the roadmap](../ROADMAP.md) says what is left. Scripts and screenshots named here are not published.

## 1. Verdict: 52/100
Discipline inside modules is unusually good: no dead production files, about 1% `any`, careful sync-conflict rules. But the main production read path drops columns and rows without an error, and one ordinary edit then erases stored data. Demo mode skips that path and the parity test cannot see the gap, so 58,000 lines of tests miss it; that is why the score is not in the 70s.

## 2. Findings
Paths are under `researchquest/src` unless noted. VERIFIED = I ran it or read the full code path. Gateway results come from the repo's edge route run in a harness; whether the deployed gateway matches is **UNVERIFIED**.

| # | Sev | What happens | Evidence | Root cause → fix | Effort |
|---|---|---|---|---|---|
| 1 | Critical | After a reload, archived ideas return as active. Idea pins, ratings, criteria and review dates look empty, as do paper venue, volume, links and reading position. | VERIFIED, ran the real route: it omits 10 idea and 10 paper columns. `supabase/functions/api/routes/entities.ts:79-133`; `lib/libraryList.ts:206` | Hand-kept column list. Notes alone were patched. → Read lists directly under RLS. | S |
| 2 | Critical | Editing one evidence note on an idea erases the idea's other evidence notes. | VERIFIED in the UI: with two stored, the save sent only `{"n1":{"rationale":…}}`. The SQL replaces the whole map (read, not run): `migrations/1796912607…sql:194`; `ideas/IdeaEvidenceSection.tsx:266` | #1 plus whole-map writes → fix #1; send per-key patches. | S |
| 3 | Critical | Past 100 tasks, the earliest-due and undated ones vanish with no error. | VERIFIED: 100 of 150 returned; all 20 undated and the 30 earliest-due missing. `hooks/useTasks.ts:362` | Limit 100, due date descending, no paging → page tasks like the library. | S |
| 4 | High | Demo, E2E and manual review cannot show #1–3. | VERIFIED: `lib/apiGateway.ts` skips the gateway in demo. `library-window-parity.test.ts` runs the real route, but on 4-field rows and without tasks. Unknown demo RPCs return success (`demoSupabase.ts:1681`). | Demo is a second backend → test that client columns ⊆ projection; make unknown RPCs fail. | S |
| 5 | High | When two views save the same note and both saves fail, a title that was never stored stays on screen. | VERIFIED by test: two `useNotes` instances fail, one instance is correct. | Save ordering lives in per-hook `useRef`s (`useEntityCrud.ts`) → module-level ledger keyed `table:id`. | M |
| 6 | Medium | Deleting a topic leaves its quest in the owner's list until reload. | VERIFIED by test; also 4 quest reads for 4 mounts. | `useTopics.ts` (908 lines) mixes CRUD, quests and links → one quest store; move CRUD to the shared factory. | M |
| 7 | Medium | List fixes must be made twice. | VERIFIED: `useTasks.ts` (521) repeats cache, merge and recovery from `libraryList.ts` (303), without its stale-revision check on realtime rows. | → Move tasks onto `createLibraryList`. | M |
| 8 | Medium | State is hard to trace. | VERIFIED: 57 production files use the facade; 72 `setSelected*` calls store entity copies. | → One store; select by id. | M |
| 9 | Medium | Schema drift compiles. | VERIFIED: about 132 `.from()` calls return untyped rows (`lib/supabase.ts:118`). | No `Database` generic → generate types. | M |
| 10 | Medium | The client branches on missing columns or RPCs. | VERIFIED: 9 files. | App ships before migrations → enforce order, then delete branches. | M |
| 11 | Medium | API and agent users cannot tell that a record is archived. | VERIFIED: `openapi.ts` (1,229) never mentions `archived_at`; `agentExplore.ts` (1,156) is a second manual. | → Generate both from the entity config. | M |
| 12 | Low | Oversized components are slow to change safely. | VERIFIED: `FocusWorkspace` 1,316-line function; `DataManagementDialog` complexity 138. | → Split when next touched. | L |

**Strict errors (496):** 342 are TS4111, a style rule about dot access. 189 of the 496 are in `demoSupabase.ts`. I sampled the possibly-undefined ones in five files and found no real bug. CI never runs this check. Keep only `noUncheckedIndexedAccess`, in the app config.

**Issues**

| Issue | Verdict |
|---|---|
| #872 | Close. By its own metric the code is now 63,181 lines against a 38,759 baseline. Use per-module budgets. |
| #873 | Appears done; verify, then close. |
| #874 | Matters. Rewrite as #1–3 and make it P0. |
| #1519 | Close; `useAppStore.setState` has no production callers. |
| #1520 | Matters; do it as facade removal. |
| #1522 | Matters; the main state-ownership fix. |
| #1526 | Close; ids never need decoding. |
| #1530 | Close; `layout/useOpenRecord.ts` implements it. |

**Plan (after = estimate)**

| Order | Change | Lines before → after |
|---|---|---|
| 1 | Direct list reads; tasks on the library engine | `apiGateway` + `useTasks` + `rateLimitRetry`: 976 → ~500 |
| 2 | Shared save ledger; quest store | `useTopics`: 908 → ~500 |
| 3 | Load the demo client on demand | ~15 KB gzip off the entry chunk |
| 4 | Generated database types; delete `strict-gate` | – |
| 5 | One store | 594 → 395 (measured in a spike) |

Store spike, on a copy: production code type-checks. 1,244 of 1,326 store, hook and component tests passed; 27 files failed, 19 of them because their mocks lack the new exports. Behaviour behind those mocks is **UNVERIFIED**.

## 3. Delete list
- `pm-tour.mjs`, `pm-tour2.mjs`: hardcoded personal Windows paths, no references.
- `e2e/snapshots` (81 files, 16 MB): written, never compared; 30 show a view that no longer exists.
- Client gateway list transport and `lib/rateLimitRetry.ts`: cause of #1–3.
- `src/strict-gate` and its configs: not in CI; they exclude 7 files that don't exist.
- Eight unused skeletons in `ui/Skeleton.tsx`; `NetworkError`; types `DailyLog`, `Link`, `Achievement`.
- Decide, ship or delete: signed-in project editing (off by default; 937 lines including the read view), API-key panel (255), account deletion (67).

## 4. Boldest justified change
Replace the five entity-specific data paths with one: direct RLS reads, one list engine, one save ledger, generated row types, selection by id. **Cost:** L, about five PRs, touching 57 production files and many of the 127 test files that use the facade. Findings 1–3 must ship first as a small hotfix.

## 5. Preserve
- `libraryList.ts` reconciliation and `rowRevisions.ts`.
- Per-field rollback in `useEntityCrud`.
- `boundedRead` and its honest failure messages.
- Account-deletion handling in `idbCache`.
- Lazy routes, keep-alive panes and the router.
- Migration tooling and the app-contract test.
