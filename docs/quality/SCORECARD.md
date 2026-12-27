# Quality scorecard

100 points across nine areas. Each line is a check that someone else can repeat. A line earns its points when the check passes; where a
line can be counted, it earns the share that passes. The lines mix what was already good, so that it is not lost, with the faults a
review of eight independent specialists and one blind evaluator found.

The purpose being scored: **ResearchQuest helps you test your ideas against what you have read.**

Baseline: commit `605dbf3`, 26 December 2026.

| Area | Points | Baseline |
|---|---|---|
| 1. The core job | 15 | 3.0 |
| 2. Trust with data | 16 | 3.0 |
| 3. Scholarly correctness | 13 | 2.5 |
| 4. Interface and identity | 16 | 3.3 |
| 5. Accessibility | 11 | 3.5 |
| 6. Speed | 9 | 3.4 |
| 7. Security and privacy | 7 | 3.0 |
| 8. Code health | 6 | 1.0 |
| 9. Tests and delivery | 7 | 1.7 |
| **Total** | **100** | **24.4** |

This is stricter than the reviewers' own marks, because most lines were written from the faults they found. Their marks were: product 42,
design 36, scholarship 34, architecture 52, performance 55, security 58, accessibility 56, testing 56. The blind evaluator, shown only
screens, gave 36.

## 1. The core job (15)

| Check | Pts | Baseline |
|---|---|---|
| Papers can be captured by DOI, arXiv ID, BibTeX, RIS or by hand, with a review before saving | 2 | 2 |
| A new demo user gets from a paper to a cited paragraph with a counter-argument in 8 clicks or fewer | 4 | 0: the draft drops all evidence |
| One record of "supports" and "challenges", the same on papers, notes, ideas and topics | 3 | 0: three separate ones |
| A paper shows the notes and ideas that use it, and can be used as evidence without leaving it | 3 | 0 |
| Anything entered survives navigation, or the user is asked first | 2 | 1: note drafts are kept, claim matrix entries vanish |
| Pasting a DOI, arXiv ID or link into the command palette offers to add that paper | 1 | 0 |

## 2. Trust with data (16)

| Check | Pts | Baseline |
|---|---|---|
| An edit from a stale device never overwrites a newer one, in any record type | 4 | 0 |
| Lists hold every column and every row, or say what is missing; nothing is saved back from a partial copy | 3 | 0: 20 columns missing, tasks stop at 100 |
| After switching account in one tab, nothing from the first account is visible or stored | 3 | 0 |
| A library of any size the app allows can be exported, and restored into a new account | 3 | 1: only below about 5 MB, into the same account |
| A failed save keeps the text and says so; a restore is previewed and happens completely or not at all | 2 | 2 |
| Edits made offline are sent on reconnect, and sign-out always completes | 1 | 0 |

## 3. Scholarly correctness (13)

| Check | Pts | Baseline |
|---|---|---|
| APA, MLA and Chicago output matches a reference citation processor on a set of awkward records | 3 | 0 |
| BibTeX and RIS import, export and re-import give identical records | 3 | 0 |
| Every demo paper is real, with its registry metadata, checked by a test | 2 | 0: one invented, four wrong |
| Lookup keeps volume, issue, pages, subtitle and retraction status | 2 | 0.5: the rest of the record is right |
| AI research shows its sources and counts, tells an outage from no result, and claims no check it did not make | 3 | 2: "supported: true" was never checked |

## 4. Interface and identity (16)

| Check | Pts | Baseline |
|---|---|---|
| No sideways page scroll at 320px | 1 | 1 |
| No control overlaps, clips or leaves the screen in any view, at seven widths and in both themes, checked by a test | 3 | 0 |
| Every view uses the shared header, toolbar, row and inspector | 3 | 0: 14 list treatments |
| Papers shows 9 or more whole rows at 1280×720; on a phone the first record starts in the top 40% | 2 | 0: 3 rows; 90% down |
| Blind evaluators, shown only screens, average 80 or more out of 100 (5 × average ÷ 80) | 5 | 2.3 |
| No filler: no tips over content, no points on work screens, no copy that repeats its heading | 2 | 0 |

## 5. Accessibility (11)

| Check | Pts | Baseline |
|---|---|---|
| Skip link, landmarks, dialogs that hold focus, alternatives to dragging, reduced motion | 2 | 2 |
| axe finds nothing in any view, detail or dialog, on phone and desktop, in both themes | 2 | 1: 7 of 10 views clean, dialogs not checked |
| Every control shows a visible focus ring, checked from computed styles | 2 | 0: a broken shadow token erases rings |
| Focus lands somewhere sensible after create, delete, undo and close | 2 | 0.5 |
| A delete can be undone from the keyboard, without racing a timer | 2 | 0: 6 seconds, 24 Tab presses away |
| Targets are at least 24px, and 44px for main controls on touch | 1 | 0 |

## 6. Speed (9)

| Check | Pts | Baseline |
|---|---|---|
| Demo data: largest paint within 0.5 s on desktop and 2 s on a throttled phone, with no layout shift | 2 | 2 |
| Sign-in downloads 200 KB of JavaScript or less | 1 | 0: 296 KB |
| The first visit to any view paints within 150 ms on desktop | 2 | 0: about 350 ms |
| With 2,000 records on a throttled phone, typing in each of six searches responds within 200 ms | 2 | 0.3: one of six |
| With 2,000 records, each of nine views mounts 1,500 elements or fewer | 2 | 1.1: five of nine, up to 10,888 |

## 7. Security and privacy (7)

| Check | Pts | Baseline |
|---|---|---|
| Every table is limited to its owner, and no user content reaches a script, a server request or another account | 3 | 3 |
| Sign-out leaves no user text in the browser | 2 | 0 |
| API keys show when they were last used, and limits hold across server instances | 1 | 0 |
| The production bundle contains no test hooks | 1 | 0 |

## 8. Code health (6)

| Check | Pts | Baseline |
|---|---|---|
| No lint errors, a repeatable build, pinned build actions | 1 | 1 |
| App code has no strict type errors, and the total can only fall | 2 | 0: 496 in all, not enforced |
| One way to read lists and one way to save, used by every record type | 2 | 0 |
| No dead files, unused exports or personal tooling | 1 | 0 |

## 9. Tests and delivery (7)

| Check | Pts | Baseline |
|---|---|---|
| Unit, database and browser tests run on every pull request | 1 | 1 |
| Checks on `master` are green, with no retries needed | 2 | 0: 448 browser tests pass, 3 fail |
| A pull request gets its full result in 12 minutes or less | 1 | 0: 21 to 26 |
| Of 15 standard planted faults, the tests catch all | 1 | 0.7: 10 |
| An empty database can be built from the repository, in the checks | 1 | 0 |
| The README and contributing guide match the code | 1 | 0 |

## What counts as done

- 90 points or more, with every area at 80% or more of its points.
- No open critical or high finding that can be fixed inside this repository.
- A fresh review by people who did not build it finds nothing material left within that scope.

## Order of work

1. **Stop losing and corrupting work.** List reads ([1866](https://github.com/Arudchayan/ResearchQuest/issues/1866)), data safety
   ([1865](https://github.com/Arudchayan/ResearchQuest/issues/1865)), citations
   ([1863](https://github.com/Arudchayan/ResearchQuest/issues/1863)), demo papers and lookup
   ([1864](https://github.com/Arudchayan/ResearchQuest/issues/1864)). Can be released before anything else.
2. **Make the checks trustworthy.** Tests and delivery ([1869](https://github.com/Arudchayan/ResearchQuest/issues/1869)), database and backend
   ([1870](https://github.com/Arudchayan/ResearchQuest/issues/1870)).
3. **Rebuild the interface on shared parts.** One row, header and inspector, then each view
   ([1867](https://github.com/Arudchayan/ResearchQuest/issues/1867)).
4. **Make evidence the core of the product** ([1868](https://github.com/Arudchayan/ResearchQuest/issues/1868)).
5. **Review again from scratch**, score this page again, and repeat until it is done.
