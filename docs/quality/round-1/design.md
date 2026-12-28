# Design seat: UI/UX, visual identity, typography

> Written by an independent reviewer on 26 December 2026 about the app as it was then, before the overhaul.
> Many findings are fixed since; [the roadmap](../ROADMAP.md) says what is left. Scripts and screenshots named here are not published.

## 1. Verdict
The app has disciplined tokens and semantic state colours, but it reads as a wireframe: every edge, divider, chip and card uses the same 3.4:1 grey line. Core screens are broken at ordinary desktop sizes: the Notes list disappears, Papers search is unusable, and the theme toggle sits outside the sidebar. **Score: 36/100.** A paying user would hit three visible defects in the first five minutes. The foundations are sound enough to fix this in one pass.

## 2. Findings
Screenshots are in `council1/design/shots/`; `g-*` files are in `shots/before/`. All were verified in the demo build; signed-in mode was not tested.

| # | Sev | Experience | Evidence | Root cause | Fix | Effort |
|---|---|---|---|---|---|---|
| 1 | Critical | Notes → Papers → Notes shows **no notes** and no message, on desktop and mobile. Searching does not bring them back. It looks like data loss. | `keepalive-1440.png`, `x-notes-return-390.png`; rows go 10 → 0 | `KeepAlivePanes.tsx:54` wrapper has no height, so the virtualised list collapses to 0px | Add `h-full` when visible. Injecting that rule restored the rows (9 → 9). | S |
| 2 | Critical | Papers search is 90px wide and covers the sort control from 768 to 1440. "Undated" is clipped at 768 and 1024. Ideas search is also 90px at 1024. | `papers-1024-light.png`; `PapersView.tsx:462-463` | Seven controls in one row that cannot wrap | Shared `Toolbar` (section 6) | M |
| 3 | High | The desktop theme toggle is off-screen (x 245–289 in a 256px sidebar). | `Sidebar.tsx:320`; measured at 1440 and 1024 | Four 44px buttons plus the profile in one row | One account menu | S |
| 4 | High | At 1280×720 only 3 of 9 nav items are fully visible (7 of 9 at 1440×900). XP, backup and sign-out stay pinned. | `papers-1280-light.png` | Footer outranks navigation; 44px rows on desktop | 32px rows, one-line footer | S |
| 5 | High | Paper title is squeezed to 141px, seven lines. At 390, Cite and Delete are off-screen (x 398–478) inside `overflow-x-hidden`. Ideas share the pattern. | `g-paper-detail-*.png`, `idea-detail-1280-light.png` | Icon, title and actions share one row, inside a card, inside a drawer | Shared `Inspector` | M |
| 6 | High | Everything has equal visual weight. | `index.css:323-324, 432-433` | `border-subtle` equals `border-moderate`, so 260 decorative uses have control-strength contrast | Split the roles | S |
| 7 | High | At 390 the first paper starts at y=758 of 844, the first task at 753, the first idea at 806. A tip covers what remains. | `papers-390-light.png` | Every filter is always expanded; floating tip (`AppShell.tsx:250`) | Filter sheet; remove the tip | M |
| 8 | High | A "Reading" paper with no recorded position says "67% complete". The same formula gives "To Read" 33%. | `PaperDetailView.tsx:276` | Status converted into a percentage | Show progress only from a recorded position | S |
| 9 | Medium | The focus timer sits on a dense grid that strikes through its labels. Presets are 18px tall. | `focus-1440-dark.png`; `FocusWorkspace.tsx:961, 1153` | Grid drawn with the darkened border token; `md:min-h-0` cancels the height | Remove the grid; 32px presets | S |
| 10 | Medium | Note text starts at y=494 of 900, below a two-row toolbar and an open topic form. The preview uses Tailwind's blue-greys, not our palette. | `g-note-open-desktop.png` | Metadata form always open; `prose` colours never themed | Collapse to one metadata line; map `--tw-prose-*` | M |
| 11 | Medium | Titles start at x=280, 296, 312 or 360 and y=24, 56 or 73 depending on the view. Titles use Playfair, Inter bold or both. | Measured at 1440 | Each view wraps `PageHeader` differently | One `ViewHeader` | M |
| 12 | Medium | Placeholders on unstyled inputs are 2.54:1. | `index.css:288` | Hard-coded `#9ca3af`; 100 raw `<input>` against 14 `<Input>` | Use `--text-tertiary` | S |
| 13 | Medium | "Reading" is purple in the list and black in the detail. Purple also means "Mature". | `PaperCard.tsx:22` | Two status maps | One `StatusLabel` | S |
| 14 | Medium | These breakages reached master. | 0 `toHaveScreenshot` calls in `e2e/` | Screenshots are stored but never compared | Assert no clipped or overlapping controls at five widths | M |

## 3. Delete list
- Sidebar XP card, "Energy tools" and the wins panel. Keep level and streak in the profile.
- Floating tips and the welcome carousel. Empty states already teach.
- "Last checked 12:27:59 PM / Refresh" on every list. Show it only when stale or failed.
- Subtitles such as "Manage and organize your research papers"; "01 · TODAY" above "Today"; the sparkle icon; the 🌱 emoji.
- XP coaching in paper detail ("unlock your first XP").
- The repeated icon tile on every paper card, and the second heading in Add Paper.
- Playfair Display and JetBrains Mono. The note editor does not use JetBrains; it falls back to system monospace.

## 4. Boldest change
Replace the card grid with one **margin row** used by every list, plus one inspector. At 1280×720, Papers shows 3 complete cards today; the mock shows 10 rows beside an open paper (`mock-light.png`, `mock-dark.png`). Cost: about five shared primitives and edits to six list components. Stores, routes and dialogs stay as they are.

## 5. Preserve
Token architecture and semantic aliases; visible focus rings; 44px touch targets on mobile; dialog focus return; list keyboard navigation; the mobile tab bar; the Ideas stage order; the plain, honest wording in Backup and Feeds; the command palette.

## 6. Design direction: "the margin"
Scholars work in margins: citation keys, dates and marks beside a text. That becomes the structure of the product. One rule governs type: **serif is what you read, sans is what you operate.**

**Type**
- *STIX Two Text Variable*: paper titles, abstracts, quoted evidence, rendered notes. It was made for scientific publishing and has Greek and extended Latin.
- *Source Sans 3 Variable*: everything else. It separates I, l and 1, which matters in DOIs, and sets narrower than Inter.
- Code: system monospace, no download.
- Bytes (latin woff2): 30.2 + 29.0 = **59.2 KB, against 163.0 KB today**. STIX italic adds 32.5 KB when used. Import the extended Latin and Greek subsets too; they download only when a name needs them. Today only latin is imported.
- Scale (px): view title 20/26 at 650; inspector title 23/28 serif 600; paper row 17/22 serif 600; UI 15/20; metadata 13/18; reading text 16/25, 68ch maximum. Use tabular numerals. No uppercase labels, no letter-spacing.

**Palette** (contrast on base / surface / elevated)

| Token | Light | Ratio | Dark | Ratio |
|---|---|---|---|---|
| bg-base | `#EFF2F1` | | `#101514` | |
| bg-surface | `#FFFFFF` | | `#181F1E` | |
| bg-elevated | `#E6EBE9` | | `#222B29` | |
| text-primary | `#18211F` | 14.6 / 16.5 / 13.7 | `#E6ECEA` | 15.4 / 14.0 / 12.1 |
| text-secondary | `#46524F` | 7.2 / 8.1 / 6.8 | `#B0BBB8` | 9.3 / 8.5 / 7.4 |
| text-tertiary | `#5B6764` | 5.2 / 5.9 / 4.9 | `#93A09C` | 6.8 / 6.2 / 5.4 |
| border-subtle (decorative) | `#D8DEDC` | 1.2 / 1.4 / 1.1 | `#2C3634` | 1.5 / 1.3 / 1.2 |
| border-moderate (controls) | `#7A8784` | 3.3 / 3.7 / 3.1 | `#74827E` | 4.6 / 4.2 / 3.6 |
| primary-500, focus | `#0E5566` | 7.4 / 8.4 / 6.9 | `#8CC3CF` | 9.5 / 8.6 / 7.5 |
| primary-50 (selection) | `#DCEBEE` | text 13.5 | `#1B353B` | text 10.8 |
| success | `#2B6340` | 6.3 / 7.1 / 5.9 | `#7DBB92` | 8.3 / 7.5 / 6.5 |
| warning | `#8A5200` | 5.7 / 6.4 / 5.3 | `#DDA24A` | 8.2 / 7.5 / 6.5 |
| destructive | `#A3352B` | 6.0 / 6.8 / 5.6 | `#E88F84` | 7.6 / 6.9 / 6.0 |
| purple (Mature only) | `#6A3E78` | 7.2 / 8.2 / 6.8 | `#C09ACD` | 7.7 / 7.0 / 6.1 |
| highlight (new) | `#FFE27A` | text 12.9 | `#5C4A0E` | text 7.2 |

`bg-base` text on a primary button is 7.4 light, 9.5 dark. Highlight marks search matches and quoted evidence, nothing else. Petrol means action, selection or "Reading".

**Edges.** Spacing separates first, then a subtle line. Use `border-moderate` only on inputs, selects and outline buttons; change `Card` to `border-subtle` with no shadow. Shadows belong to menus, dialogs and toasts. Radius: 4px controls, 8px overlays, 0 for rows and panes. Never put a card inside a card.

**Density.** 4px grid. Desktop controls and nav rows 32px, touch 44px. View gutter 24px, 16px on mobile. Two-line rows are 59px.

**Rows or cards.** Lists are rows: Papers, Notes, Tasks, Topics, Feeds, Today. Cards are only for things you drag (the Ideas board).

**Shell.** 216px sidebar on `bg-base`: name, search, nav with counts, one account row whose menu holds theme, shortcuts, backup and sign-out. The work area is a single sheet on `bg-surface`. The inspector is 400px from 1280 up; below that it replaces the list.

**ViewHeader + Toolbar, every view**
- Header, 52px: title and count on the left; "More" (export, select) and one primary action on the right.
- Toolbar, 32px controls: search (`flex: 1 1 240px`), Filter button with active count, sort. Filters open in a popover, or a sheet on mobile. Active filters appear as removable tokens below.

**Recognising each type.** Row grid: `96px 1fr auto`, margin right-aligned at 13px.

| Type | Margin | Title | Second line |
|---|---|---|---|
| Paper | Citation key, "Yao 2022" | Serif | Authors |
| Note | Last edited | Sans | First sentence, Markdown stripped |
| Idea | Stage, "Seed ●○○○" | Sans | Description |
| Topic | Linked count | Sans with # | Counts by type |
| Task | Due date | Sans with checkbox | Project |

On mobile the margin moves above the title.

**Order of work**
1. Findings 1, 3, 9 and 12.
2. Tokens and fonts in `index.css`. Trial on the running app, with small header and nav overrides (`proto-Papers-light.png`, `proto-Today-dark.png`).
3. `ViewHeader`, `Toolbar`, `Row`, `Inspector`, `StatusLabel`.
4. Adopt them view by view, with the layout assertions from finding 14.
