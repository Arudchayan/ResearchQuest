# Performance & scalability — round 1

> Written by an independent reviewer on 26 December 2026 about the app as it was then, before the overhaul.
> Many findings are fixed since; [the roadmap](../ROADMAP.md) says what is left. Scripts and screenshots named here are not published.

## Verdict: 55/100
The seeded demo feels fine on desktop (LCP 0.3 s, typing ≤48 ms), so route splitting and budgets have worked. Real use does not hold up: signed-in users lose tasks past 100, two list virtualizers do nothing, and at 2k records a phone stalls for 0.5–1.5 s on typing and navigation. Every cold view also waits about 300 ms for no reason, and no gate measures any of this at scale.

## Measurements
Method: `NODE_PATH=$(npm root -g) node measure.cjs <url> load|coverage|views|interact|reads [--mobile] [--scale]` on 4181. Mobile = 390×844, CPU 4×, 165 ms RTT, 1012 kB/s. Scale = 2000 papers/notes, 1000 ideas/tasks, 300 topics in demo storage. Preview serves gzip. One run each on shared cores (about ±25%). The script bypasses CSP for its own predicates. INP = worst Event Timing duration.

| Cold load (kB transferred) | total | JS | CSS | fonts |
|---|---|---|---|---|
| Sign-in screen | 408 | 296 | 18 | 92 (4 files) |
| Today (desktop / mobile) | 477 / 516 | 296 / 335 | 18 | 161 (7) |
| First-run topic | 514 | 354 | 18 | 140 |

Unused JS (V8 coverage): sign-in **79%** of 967 kB parsed; Today **65%**.

| LCP / TBT ms (CLS ≈0) | desktop seed | mobile seed | desktop 2k | mobile 2k |
|---|---|---|---|---|
| Sign-in | 268/0 | 1116/147 | 340/2 | 1388/163 |
| Today | 320/0 | 1816/197 | 228/41 | 2892–3572/847–1090 |
| Topic | 616/0 | 1876/261 | 1656/681 | 4200–4620/1615–1902 |

| Click→painted ms, cold / warm (+kB) | desktop seed | mobile seed | mobile 2k | DOM seed→2k |
|---|---|---|---|---|
| Tasks (+49) | 383/57 | 660/224 | 1846/1231 | 604→4361 |
| Notes (+293) | 349/21 | 1000/138 | 1515/143 | 657→3592 |
| Papers (+29) | 347/25 | 508/192 | 778/640 | 580→1006 (3302 mobile) |
| Ideas (+28) | 347/29 | 449/115 | 945/996 | 690→4968 |
| Topics (+23) | 348/22 | 434/103 | 1751/1530 | 526→10888 |
| Feeds (+19) | 335/39 | 484/94 | 477/169 | 442 |
| Focus (+13) | 335/22 | 464/167 | 431/92 | 581 |
| Insights | 337/28 | 432/168 | 477/123 | 1102 |
| Today | –/39 | –/278 | –/160 | 1115 |

| INP ms | desktop seed | mobile seed | desktop 2k | mobile 2k |
|---|---|---|---|---|
| Paper search | 16 | 48 | 16 | 104 |
| Note search | 32 | 104 | 128 | **616** |
| Editor typing | 48 | 160 | 32 | 200 |
| Task search | 32 | 136 | 144 | **552** |
| Idea search | 40 | 80 | 96 | **456** |
| Topic search | 32 | 80 | 128 | **536** |
| Palette typing | 48 | 176 | 72 | **344** |

| Open ms | desktop seed | mobile seed | desktop 2k | mobile 2k |
|---|---|---|---|---|
| Palette first / second | 367/78 | 611/355 | 395/94 | 542/454 |
| Paper | 57 | 216 | 67 | 517 |
| Note | 118–139 | 409–524 | 125 | 803 |
| Idea | 116 | 360 | 421 | 653 |
| Topic | 105 | 297 | 399 | 1575 |

Signed-in reads (fake backend, empty data): cold tab **10** requests, 3 via gateway (papers, ideas, tasks). Revisits: Tasks 3, Feeds 6 (4 HEAD counts), Topics/Insights/Today 1, others 0. Window focus 0.

## Findings
| id | sev | experience | evidence (verified) | root cause → fix | effort |
|---|---|---|---|---|---|
| P1 | critical | Over 100 tasks, the earliest-due, overdue and undated ones vanish | `tasks-cap.cjs`: 150 tasks, 50 overdue → "0 of 100", none overdue (`tasks-cap.png`); `useTasks.ts:362`, `entities.ts:722` (`ascending:false`) | Capped gateway list, no paging; fake backend emulated that order. → read directly, paginate. Already filed as #1866 | M |
| P2 | high | Notes renders every loaded row | 2k: 100 rows, list clientHeight = scrollHeight = 15538. Patching wrapper to `height:100%` in page: rows 100→8, DOM 3589→590 | `KeepAlivePanes.tsx` wrapper div has no height → `h-full min-h-0`; add a real-browser rendered-row test | S |
| P3 | high | Below `lg`, Papers and Notes virtualizers render all 100 rows (Papers list 27,829 px tall) | probe at 390 px; `AppShell.tsx:151,241` | Page scrolls, but virtualizers watch an inner div that never scrolls → use `main` as scroll element | M |
| P4 | high | Every first visit to a view waits ~300 ms | chunk arrived at 28–44 ms, view painted at 346–362 ms | React 19 Suspense reveal throttle; navigation is not a transition and chunks are not preloaded → `startTransition` + preload on hover/idle | S |
| P5 | high | Typing stalls 0.45–0.6 s on a phone at scale | INP table | Synchronous filtering re-renders unmemoised, unvirtualised cards (`TopicList.tsx:79`, `IdeaBoardColumn.tsx:128`, TaskList) → `useDeferredValue`, memo rows | M |
| P6 | high | Topics mounts all 300: 10.9k nodes, 1.5 s on every visit | views table | no paging/virtualisation (`TopicList.tsx:79`) | S |
| P7 | medium | Every user downloads demo code; lazy screens are not lazy | sourcemap, `bundle-entry.txt` | see below | M |
| P8 | medium | Sign-in costs 296 kB JS for 76 DOM nodes | coverage | One entry holds the auth screen and whole workspace → split at the auth boundary | M |
| P9 | medium | #897: a 429 leaves library lists in error | `libraryList.ts` calls gateway with no retry (only tasks use `retryOnRateLimit`); 4xx never falls back; limit 60/min per user per isolate (`rateLimit.ts`) | Current code uses 3 gateway reads per load, 0 on navigation, so ~20 loads/min are needed: I could NOT reproduce. Realtime gap recovery UNVERIFIED. P1's fix removes the path | with P1 |
| P10 | low | Feeds refetches 6 requests on every visit | reads run | no cache/staleness window | S |

**Entry chunk** (584.7 kB raw, 187 kB gz; demo build 578.9): react-dom 203/63 (needed); `src/lib` 82/34, of which demoSupabase 31/10 + demoData 17/6; layout 60/21 (RightSidebar 12.5, Sidebar, palette shell); hooks 54/21; utils 53/24 (export, backup, citation); store 15/6; auth 12/4; Radix tooltip + floating-ui ~30/11; InsightsView 7.5 and ShortcutsDialog 7.7. Eager because: `lib/supabase.ts:2-3` imports the demo client statically; App hosts every data hook; and Insights/Shortcuts are `lazy()` yet merged back by `experimentalMinChunkSize: 48_000` (`vite.config.ts`). Also preloaded: supabase 52 gz and ui 50 gz (sonner, tailwind-merge, lucide).

## Delete list
- Client gateway list transport, fallback and rate-limit retry (keep the gateway for API keys).
- `experimentalMinChunkSize`; the dead `react-vendor` chunk (empty file).
- The `prefetchChunks` CommandPalette entry: it is statically imported, so does nothing (build warning).
- Static demo imports from production paths.

## Boldest change
One direct, cursor-paged, column-complete data layer under RLS with a request cache (TanStack Query style), replacing the hand-built gateway/list/cache paths; one shared virtual list that uses the real scroller. Cost: large (about 1–2k lines rewritten plus their tests). It fixes P1, P3, P9, P10. Do P1, P2, P4 first; they are small and independent.

## Preserve
Route splitting; NotesSidebar/Papers virtualizers and memoised cards; `libraryList` revision reconciliation; cached-first paint; CLS ≈0; zero navigation reads for library views; CodeMirror kept out of the entry; size budget gate.
