# Roadmap

What the overhaul of December 2026 has finished, what is under way, and what comes next. The target is 90 of 100 points on the
[scorecard](SCORECARD.md); the app had 24.4 before it began.

**The product in one sentence:** ResearchQuest helps you test your ideas against what you have read. Papers and notes go in, each idea
keeps its evidence for and against, and a cited draft comes out.

## Releases

| Release | What it brings | Where |
|---|---|---|
| 1. Lists that lose nothing | Lists read whole records, and stay when a refresh fails | On `master` ([1871](https://github.com/Arudchayan/ResearchQuest/pull/1871)) |
| 2. Never lose work | Checked saves, offline edits, full backups, correct references, a demo of real papers, faster checks | On `master` ([1872](https://github.com/Arudchayan/ResearchQuest/pull/1872)) |
| 3. Backend | A database that can be built from the repository, shared request limits, a daily AI limit | On `master` ([1880](https://github.com/Arudchayan/ResearchQuest/pull/1880)); the owner still has to apply it ([1876](https://github.com/Arudchayan/ResearchQuest/issues/1876)) |
| 4. Redesign | One layout for every list and record, rebuilt Papers, Notes and Ideas, evidence with its place and quotation, cited drafts | [Pull request 1879](https://github.com/Arudchayan/ResearchQuest/pull/1879) ([1867](https://github.com/Arudchayan/ResearchQuest/issues/1867), [1868](https://github.com/Arudchayan/ResearchQuest/issues/1868)) |

## Next, in this order

1. [1876](https://github.com/Arudchayan/ResearchQuest/issues/1876) The owner applies the database changes and deploys the backend functions.
2. [1059](https://github.com/Arudchayan/ResearchQuest/issues/1059) Undo brings back a deleted record with its links. Then [1513](https://github.com/Arudchayan/ResearchQuest/issues/1513) and [1514](https://github.com/Arudchayan/ResearchQuest/issues/1514), so that Undo outlives its message.
3. [1874](https://github.com/Arudchayan/ResearchQuest/issues/1874) Topics around a live matrix of ideas and sources ([plan](plans/topics.md)).
4. [1873](https://github.com/Arudchayan/ResearchQuest/issues/1873) Today, Tasks and Focus ([plan](plans/today-tasks-focus.md)).
5. [1875](https://github.com/Arudchayan/ResearchQuest/issues/1875) Feeds and Insights, with the command palette ([plan](plans/palette-undo-feeds-insights.md)).
6. [1877](https://github.com/Arudchayan/ResearchQuest/issues/1877) Review everything again from scratch and score it, until it reaches 90.

## Plans

- [Product and design decisions](plans/redesign.md): what the product is, what was decided and why.
- [What every rebuilt view must meet](plans/every-view.md).
- Per view: [Ideas](plans/ideas.md), [Notes](plans/notes.md), [Topics](plans/topics.md), [Today, Tasks and Focus](plans/today-tasks-focus.md),
  [Palette, Undo, Feeds and Insights](plans/palette-undo-feeds-insights.md).

## The first review

Eight reviewers examined the app independently before any code changed: [accessibility](round-1/a11y.md),
[architecture](round-1/architecture.md), [design](round-1/design.md), [scholarly correctness](round-1/domain.md),
[performance](round-1/performance.md), [product](round-1/product.md) and [testing](round-1/testing.md). The security review is not
published here, because `SECURITY.md` keeps such reports out of public view; the project owner has it.

## How work is done

- One issue, one branch and one owner for each piece of work, with tests that fail without the change.
- Someone who did not write it tries to break it before it is merged. For anything that saves or deletes, they do it in a real browser and
  a real database.
- The checks on GitHub are the gate. The limits for errors, warnings and download size only move in the good direction.
