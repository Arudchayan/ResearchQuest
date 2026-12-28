# Product and design decisions (lead's ruling after council round 1)

## The product in one sentence
**ResearchQuest helps you test your ideas against what you have read.** Papers and notes go in; each idea keeps its evidence for
and against; out comes a cited draft. Everything on a primary surface must serve that loop or today's work on it.

Core loop: capture a paper → read and note → use as evidence (for/against, why, where) → see the balance → draft with references.

## Rulings where seats disagreed
- Rename Ideas to "Claims" (product) vs. keep (API, backups, users' vocabulary): KEEP "Ideas". The idea page becomes the evidence ledger.
- Cut nav to 4 items (product) vs. preserve: nav is Today, Tasks, Focus · Papers, Notes, Ideas, Topics, Feeds. Insights moves to the
  account menu and palette; its route stays.
- Gamification: off every primary surface (no XP/level/streak card in the sidebar, Today, or detail views; no XP coaching copy). XP keeps
  being recorded; level, streak, achievements live in Profile. Topic quests stay but as a collapsed, secondary section.
- One vocabulary for evidence everywhere: "Supports" / "Challenges" (never disputes/contradicts/competes). Unclassified = "Not yet judged".
- Claim matrix as a throwaway draft (loses work) → replaced by a live matrix on each topic: rows = the topic's ideas, columns = papers and
  notes, cells = stance, derived from idea evidence. Existing saved matrix notes stay readable as notes.
- Paper cards → rows. Cards only for things you drag (Ideas board).

## Visual direction: "the margin"
Scholars work in margins. Every list row has a right-aligned margin column (citation key, date, stage), then the text.
**Serif is what you read, sans is what you operate.** The full spec, palette with contrast ratios, type scale, density, edges, shell,
header and toolbar, row grid and type recognition is section 6 of [design review](../round-1/design.md).
It is adopted as written, with these amendments:
- "Reading" status is petrol (primary), "Read" is success green, "To read" is plain secondary text. Purple means Mature only.
- Fonts via @fontsource-variable/stix-two-text and @fontsource-variable/source-sans-3 (latin, latin-ext, greek subsets with unicode-range).
  font-display: swap with metric-compatible fallbacks so CLS stays ≤0.02.
- Nothing floats over content: no tips, no welcome carousel. Teaching happens in empty states and the demo's own content.
- "Last checked … Refresh" shows only when a list is stale, offline or failed; a manual refresh lives in the view's More menu.
- No subtitles that restate the title. No uppercase eyebrows, no letter-spaced labels, no numbered section labels, no sparkle/emoji.
- Motion: 120–160 ms opacity/transform for overlays only; none under prefers-reduced-motion.

## Interaction rules
- Selecting a row opens the Inspector beside the list from 1280px; below that the detail replaces the list, with Back restoring focus/scroll.
- One primary action per view header. Everything secondary sits in "More". Destructive actions are never beside Close and always undoable.
- Icon-only buttons only for universally known marks (close, search, back, more) and always with an accessible name + tooltip.
- Filters live in one Filter popover (sheet on mobile) with an active count and removable tokens; never a permanent row of selects.
- Search fields never shrink below 200px; nothing overlaps or clips at 320, 390, 768, 1024, 1280, 1440, 1920 px, or at 200% text.
- Keyboard: arrow keys / j k move through rows, Enter opens, Escape closes the inspector and returns focus to the row.
