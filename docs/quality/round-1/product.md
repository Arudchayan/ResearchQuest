# Product strategy seat, round 1

> Written by an independent reviewer on 26 December 2026 about the app as it was then, before the overhaul.
> Many findings are fixed since; [the roadmap](../ROADMAP.md) says what is left. Scripts and screenshots named here are not published.

## 1. Verdict: 42/100

ResearchQuest contains one job rivals leave open, **testing a claim against your own reading**, but builds it three times, hides it, and drops the result when you start writing. What users see first is a gamified to-do app (Today's input suggests "Gym, CS homework, read a paper…"), where it loses to Sunsama, Zotero and Obsidian on their own ground. Points are for real plumbing; they are lost because a researcher has no reason to switch today.

**Why switch?** Zotero owns capture, PDFs and citing, and [v8 made annotations searchable](https://forums.zotero.org/discussion/comment/508488). Elicit extracts at scale but [needs human oversight](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/C97DAEC70C3173A260F0B12E729E7250). Universities teach [synthesis matrices](https://www.sheffield.ac.uk/study-skills/writing/critical/literature-review), by hand. Obsidian users call question/claim/evidence setups [high-friction](https://forum.obsidian.md/t/questions-claim-evidence-discourse-graph-in-obsidian/48685). That gap is the opening. *(Search extracts only: page fetches were blocked. No solid complaint evidence found for Readwise; Paperpile, ResearchRabbit, Notion and Sunsama not researched.)*

**Journeys walked (demo, 4181)**
- **(a) New PhD student:** 1 click in, then a topic admin page with 62 visible controls. The one distinctive feature is a collapsed, empty "Claim-to-evidence draft".
- **(b) 20 minutes:** Today leads with 4 overdue tasks. Neither paper marked "Reading" is listed.
- **(c) Capture → argument:** 5 clicks to a note, about 9 more to attach one paper with a stance, then a dead end (F1).

## 2. Findings

| id | sev | Experience | Evidence | Root cause | Fix | Effort |
|---|---|---|---|---|---|---|
| F1 | critical | "Start writing" yields only title + description. Evidence, stance and rationale vanish. It appears only on "Mature" ideas. | I saved a "challenges" stance and rationale, then clicked it: `c-writing.png`; `IdeaDetailView.tsx:328-345, 490` | Writing treated as note creation, not the payoff | Draft with claim, for, against, gaps, references; offer at any stage | M |
| F2 | critical | Three unconnected ways to say "this paper supports/contradicts" | Idea stance (`IdeaEvidenceSection.tsx`); topic paper role (`1796913501_topic_paper_roles.sql:12`); matrix (`ClaimEvidenceMatrix.tsx:12`) | Built per ticket, no shared model | One evidence ledger on ideas; others become views | L |
| F3 | high | Matrix claims are lost on leaving the topic, with no prompt | Added claim → Papers → back: gone. `d-matrix-after.png`; state at `ClaimEvidenceMatrix.tsx:27` | Held in component state; user told to save a note or JSON | Persist through F2 | M |
| F4 | high | Paper page shows none of its notes or ideas (ReAct has 3 backlinks) and no "use as evidence" | `c-context.png`: backlinks only in a closed panel, above "Energy tools" | Detail built around metadata | "Your notes" and "Used in" at top of paper | M |
| F5 | high | A just-added, unread paper reads "33% complete"; "Reading" reads 67% | `c-added.png`; `PaperDetailView.tsx:272-273` | Status index shown as progress | Show progress only from a recorded position | S |
| F6 | high | XP and levels on every desktop screen, even in paper copy ("unlock your first XP") | Sidebar, Today §07, `PaperDetailView.tsx:250-270` | Engagement layer outranks outcome | Remove from primary surface | M |
| F7 | high | Opening the main demo topic removes the sidebar, even after entering the workspace | `e-nav-trap.png`; `AppShell.tsx:47-49` tests path only, ignores `hasEnteredDemoWorkspace` | First-run state inferred from URL | Check the flag, or drop chromeless mode | S |
| F8 | medium | Mobile Quick add offers Note, Idea, Task, **not Paper** | `g-mobile-add.png`; `MobileTabBar.tsx` `createItems` | Capture not treated as core | Add Paper first | S |
| F9 | medium | Pasting a DOI in ⌘K offers only "Create note '10.1371/…'" | `f-palette-doi.png` | No identifier detection | "Add paper with this DOI" | S |
| F10 | medium | Today omits papers in "Reading" | `Dashboard.tsx:278` filters `To Read` | Today is task-first | Lead with "Continue reading" + last note | S |
| F11 | medium | "Create linked note" twice makes two identically titled notes | Repro on ReAct: 2; `usePaperLinkedNote.ts` never checks | No lookup | Open existing; offer "new" second | S |
| F12 | medium | Feeds has a main nav slot but admits it does not ingest | On-screen alpha notice; 4,305 lines vs 975 for claims/evidence (filename match) | Investment inverted | Remove from nav | S |
| F13 | medium | Demo never shows the point: no seeded stances; content on portfolios and interview prep | `demoData.ts:278, 381, 480`; no `evidence_annotations` | Generic seed data | Seed one real contested claim, verified papers | M |

Crossref is blocked in this sandbox, so capture used a stubbed response. Its JATS markup showed raw in the demo (`doiLookup.ts:75` does not strip it; the server path does).

## 3. Delete or merge

**Cut from the primary surface**
- XP card, streaks (Today shows both 7 and 12 days), "Energy tools", "Gentle reminder", XP copy. At most an opt-in in Profile.
- Topic Quests: app-generated chores.
- Feeds and Insights from nav. Keep routes and data.
- "Reading rhythm" and "Develop Your Idea" tip cards.

**Merge**
- Tasks + Focus Studio → Today (timer as an action on an item).
- Topic paper roles + claim matrix → evidence ledger. Migrate roles; keep saved matrix notes importable.
- Idea tabs (Board/Priority/Review/Archived) → one list sorted by evidence state.
- Research Projects → Topics.

**Nav, 9 items → 4:** Today · Library (papers, notes) · **Claims** (today's Ideas) · Topics.

## 4. Boldest change: make the Claim the product

Rename Ideas to **Claims** and make each a one-page ledger: *the claim · evidence for · evidence against · what would change my mind · unread papers that could decide it → Draft this section*, with citations.

- **Reachable from everywhere:** "Use as evidence" on papers and notes.
- **Honest status:** "3 for, 0 against: you have not looked for a counter-example" replaces self-declared Seed/Mature.
- **Cost:** L. First slice (F1, F4, demo claim) uses existing data, no backend change. Page locators need one additive migration, because `save_idea_with_links` drops every key except stance and rationale (`1796912607…sql`, ~210).
- **Risk:** not every idea is a claim; allow "Question". I have no usage data, so test the rename with users.

**Acceptance test:** a new demo user goes from paper to cited paragraph with a counter-argument in ≤8 clicks without opening a menu.

## 5. Preserve

- Stance + rationale and falsification criteria: rare and good.
- DOI/arXiv/BibTeX/RIS capture with review before adding; citation tools.
- Backlinks, markdown editor, topic brief, backup, no-account demo.
- Candid copy about limits: it earns trust.
- All user records, including XP history.
