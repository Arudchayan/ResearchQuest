# Domain expertise & content correctness — council round 1

> Written by an independent reviewer on 26 December 2026 about the app as it was then, before the overhaul.
> Many findings are fixed since; [the roadmap](../ROADMAP.md) says what is left. Scripts and screenshots named here are not published.

## 1. Verdict
The product is unusually honest about its AI (provenance lines, "abstracts only, no full texts"), but its scholarly output is wrong: all four reference styles are malformed, BibTeX import corrupts accented names and braced titles, and export breaks DOIs. The demo contains an invented paper by "Anthropic Research" whose DOI really belongs to McKenna et al., "Sources of **Hallucination** by Large Language Models on Inference Tasks". A researcher would find this in minutes and not trust the tool with a bibliography.

**Score: 34/100.** A reference tool is judged on whether its references can be pasted into a manuscript; today they cannot.

## 2. Findings
Paths are under `researchquest/src/` unless noted. I bundled and ran the real modules, with pandoc 3.1.3 as independent reader. Output: `evidence.txt`; scripts `t1`–`t5.cjs`, `ui2.cjs`.

| # | Sev | What happens | Evidence | Cause → fix | Eff |
|---|---|---|---|---|---|
| 1 | critical | Demo has 1 invented paper, 2 invented titles on real DOIs, 2 wrong dates, truncated author lists, no venues. Citing it gives "Research, A. (2023)" | `lib/demoData.ts:147-250`; `u2-*.png` | Hand-written seed → use `demo-corrections.json`; test seeds against registry fixtures | S |
| 2 | critical | `.bib` import: `Erd{\H{o}}s`→`Erd\Hos`, `Poincar{\'e}`→`Poincar\'e`, `{{Visualizing Data}} Using {{T-SNE}}`→`{Visualizing Data}} Using {{T-SNE}` | `utils/bibtexParser.ts:426,502`; `u3-import-preview.png` | Only umlauts decoded → full TeX→Unicode; strip case braces | M |
| 3 | critical | MLA/Chicago lack the period after the author; all styles print the publisher for journal articles; Chicago puts the year last and uses "et al." from 4 authors; APA drops the comma in "A., & B."; "arXiv. arXiv."; Jean-Paul→"J." | `utils/citation.ts:36,64,100-108,278-303,378,403`; wrong strings pinned in `test/utils/citation.test.ts:108,130`, below comments showing the right period | Bespoke formatters → CSL, or rewrite per work type against CSL fixtures | L |
| 4 | high | DOI lookup discards volume, issue and pages (columns exist), subtitle and name suffix; titles keep `<i>`, `&amp;` | `supabase/functions/fetch-paper/handler.ts:37,250`; `utils/doiLookup.ts`; `t4.cjs` | Incomplete mapping → map them, clean titles | S |
| 5 | high | BibTeX export writes `doi = {…\_1}` and `url = {…/\~user}`; pandoc reads a broken DOI. `~`,`^` become accents, `\` a line break | `utils/citation.ts:27,248`; `t3.cjs` | One escaper for every field → raw DOI/URL, correct TeX commands | S |
| 6 | high | Own export → own import turns `Q&A at 50%` into `Q\&A at 50\%`, worse each cycle | `t2.cjs`; `citation.test.ts:325-334` accepts "original or escaped" | Tolerant test → exact round-trip tests | S |
| 7 | high | biblatex `date`, `journaltitle`, `eprint`, also `school`, `institution` and `#` joins, are lost; `@article(…)` vanishes; "and others" is dropped, so partial author lists look complete | `bibtexParser.ts:69,408`; UI listed 4 of 5 entries without warning | → aliases, plus "not imported" lines in the receipt | M |
| 8 | high | No retraction handling: a record with `updated-by: retraction` imports silently | no match in `src` or `supabase`; `t4.cjs` | → store status and check date; badge papers, citations, matrix | M |
| 9 | high | An AI claim contradicting its source is returned, and exported in receipts, as `supported: true`. Only the id is checked, and the reader is not told | `deep-research/handler.ts:402`; `t4.cjs` (stubbed model). Line 366 also asks for "notable gaps" from 300-character excerpts | → rename `citesListedSource`; say "not checked against abstracts"; drop "gaps" | S |
| 10 | medium | "King, Martin Luther, Jr." from RIS (including our own export) → "Jr., K. M." | `utils/authorName.ts:29`; `t5.cjs` | Only BibTeX order parsed → accept both | S |
| 11 | medium | "Vincent Van Gogh"→"Gogh, V. V."; "Robert Downey Jr."→"Jr., R. D."; "United Nations"→"Nations, U." | `authorName.ts`; `t2.cjs` | Names stored as strings → structured fields | M |
| 12 | medium | Bare `doi.org/10…`, percent-encoded DOIs, `arXiv:2005.11401` and `/html/` links fail; DataCite DOIs such as Zenodo's say "Paper not found" | `utils/paperUtils.ts`, `utils/arxiv.ts:2`; `t2`, `t4` | → one identifier resolver; DataCite fallback | S |
| 13 | medium | "To Read" shows **33% complete**. "Quick focus session to unlock your first XP" is false: adding already pays 15 XP, and sessions under 25 min pay 0 | `PaperDetailView.tsx:256,275,571`; `gamification.ts`; `u2-invented-paper.png` | → progress only from a recorded page; delete copy | S |
| 14 | medium | "Supported" means "evidence **or linked notes**"; your own note is not evidence. Ideas use supports/challenges, the matrix supports/disputes, neither has mixed or background | `ideas/ideaStages.ts:37`; `ClaimEvidenceMatrix.tsx:12` | → one vocabulary; "Confidence" → "Strength of this evidence" | M |

## 3. Delete list
- Demo paper-0005; the unattributed "Quotes worth keeping"; "Agent safety reading list" (no safety paper in it).
- "Task Warrior: 25 tasks" on a profile with 14 completed.
- XP coaching in paper details, and "Advance task stages" (`XPExplainer.tsx:166`): tasks have no stages.
- The Harvard tab, unless it names a variant; there is no single Harvard standard.
- Tests pinning wrong output (#3, #6).

## 4. Boldest justified change
**Make CSL-JSON the canonical record**; derive cards, BibTeX, RIS and styles from it, gated by about 200 awkward real records that must round-trip exactly. This removes the causes of #2–#7, #10 and #11. Estimated cost: one additive column with backfill, 2–3k lines, and a lazy-loaded CSL engine. The JS budget has 5 KB left, so raise it for that chunk or use the engine only as a test oracle. Engine licence versus MIT: UNVERIFIED.

## 5. Preserve
- Deep Research provenance, evidence counts, receipts, screening before synthesis, outage distinct from no results.
- DOI echo check; never inventing month or day; abstract cleaning.
- Import preview, duplicate prompts, retry, kept citation keys.
- Mandatory locator and rationale in the matrix; "Link not verified" on clips.

**Limits:** Crossref, DataCite and arXiv were unreachable. Provider findings use fixtures built to Crossref's schema; demo metadata was checked by web search.
**Sources:** [2305.14552](https://arxiv.org/abs/2305.14552) · [Brand](https://cir.nii.ac.jp/crid/1360292620813046016) · [Henrich](https://henrich.fas.harvard.edu/publications/weirdest-people-world) · [Sandve](https://pmc.ncbi.nlm.nih.gov/articles/PMC3812051) · [ReAct](https://arxiv.org/abs/2210.03629) · [RAG](https://neurips.cc/virtual/2020/poster/17793) · [Crossref retractions](https://www.crossref.org/blog/retraction-watch-retractions-now-in-the-crossref-api/) · [Chicago](https://libguides.ucd.ie/chicagostyle/printjournalarticlefourormoreauthors) · [APA](https://apastyle.apa.org/blog/more-than-20-authors)
