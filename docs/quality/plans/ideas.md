# IDEAS: the evidence ledger ([issue 1868](https://github.com/Arudchayan/ResearchQuest/issues/1868), [product review](../round-1/product.md) F1 to F4, F13 and section 4)
This is the core of the product and the reason someone would pay for it.

1. **The idea page is a ledger.** Statement and description; stage; then "For" and "Against" side by side when there is room, stacked when not.
   Each entry: the source as a citation or note title (opens it), the reason in the user's words, the place in the source, the quotation if any.
   "Not yet judged" sources sit below with one-step judging. Then "What would change your mind" (success and falsification criteria), open
   questions, next review date, history. An honest summary line, computed: "3 for, 0 against. You have not recorded any counter-evidence."
   Never turn counts into a verdict or a score.
2. **Use as evidence**, from an open paper and an open note, and from text selected in either: choose or create an idea, Supports / Challenges /
   Not yet judged, reason, place ("p. 4", "section 3"), quotation. The page stays where it is. Fill the place marked in PaperInspector.tsx:
   "Used as evidence in" and "Your notes". Notes get the same section (coordinate through a small shared component; the Notes view has another owner).
3. **Draft from evidence**, at any stage: a note with the statement, the case for, the case against (or a plain line saying that there is none yet),
   open questions and a reference list in the chosen citation style, with in-text citations that match the list, built by the app's own citation code.
   It never invents prose: each entry is the user's reason, the quotation and the citation. Unjudged sources are listed as unjudged.
4. **Ideas list and board.** Rows with stage in the margin and "3 for, 1 against" trailing. The board stays as an option (cards are for dragging),
   with the keyboard alternative.
5. **One record of evidence**: `evidence_annotations` on the idea, through one module that every view uses (selectors: evidence of an idea, uses of
   a paper or note). Export it well: the Topics workstream builds its matrix on it.
6. **Place and quotation need the database.** `save_idea_with_links` and `save_idea_if_current` drop every key except stance and rationale. Write one
   additive, reversible migration that keeps `locator` and `quote` (bounded lengths), with tests like the existing PG17 ones, and update backup,
   export, API gateway and types. The owner applies migrations by hand, so the client must work before that: if the returned row lost the place
   or the quotation, put them into the reason ("p. 4: …") rather than lose them, and say nothing false.
7. The demo must show it: from a paper to a cited paragraph with a counter-argument in 8 clicks or fewer. Write that journey as an e2e test that
   counts the clicks. The demo has one idea with real evidence on both sides; use it as the default.
