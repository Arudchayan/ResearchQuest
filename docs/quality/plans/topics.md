# TOPICS and the live matrix ([issue 1868](https://github.com/Arudchayan/ResearchQuest/issues/1868); [product review](../round-1/product.md) F2, F3)
Build it on the evidence module `src/lib/ideaEvidence.ts` (branch `claude/redesign-ideas` until it is merged).

1. **List**: rows, number of linked items in the margin, counts by type on the second line. Nested topics keep their order and depth.
2. **The open topic is a place to work**: the question it is about, then the matrix, papers, notes, ideas and tasks as Sections with rows.
   Adding an existing or a new item is one action per section.
3. **Live matrix**: rows are the topic's ideas, columns its papers and notes, cells Supports / Challenges / Not yet judged / empty. Editing a cell
   edits the idea's evidence and saves at once, so nothing can be lost by navigating. It must read as a table to a screen reader, work by keyboard,
   scroll inside itself with fixed headings, and turn into a list per idea on a phone. An honest gap line: "2 ideas have no evidence against."
4. **Topic paper roles** (supports, contradicts, background…) are a second way to say the same thing. Stop offering them. Keep stored roles
   readable (show "Background" and the like as plain text where one exists) and never delete them.
5. The old claim matrix note stays a readable note. Its "save as note" becomes "Copy as Markdown" and "Export" of the live matrix.
6. **Quests** are one collapsed section at the end.
7. The return position: "Back to topic…" lands about 52px off, because content arrives after TopicDetailView restores the position. Fix it.
8. Deep Research: keep its honest wording. A lead becomes a paper or evidence only after the user checks it.
