# ResearchQuest design contract

ResearchQuest helps you test your ideas against what you have read. The interface is a research notebook: a list with a margin, a record beside it, and nothing in the way.

This file says what to build with. `src/components/papers/` is the reference: copy its structure. `pnpm run check:design-tokens` and `e2e/layout-guard.spec.ts` check most of what follows.

## Principles

1. **Serif is read, sans is operated.** STIX Two Text for paper titles, abstracts, quotations and rendered notes. Source Sans 3 for everything you use: controls, metadata, ideas, tasks, topics.
2. **The margin.** Every list row starts with one short fact in a right-aligned column, like a note in a margin. It is the same column in every view.
3. **Rows, not cards.** Cards are for things you drag (the idea board). Lines and space separate everything else.
4. **Nothing floats over content.** No tips, floating buttons, banners over text or welcome carousels. Overlays are menus, dialogs, sheets and toasts.
5. **One primary action per view.** Everything else is in More.
6. **Colour says something.** Petrol: action, selection, "Reading". Green: done or supported. Amber: due or offline. Red: overdue, failed, destructive. Purple: a Mature idea, nothing else. Yellow: a search match or quoted evidence.
7. **Progress is quiet.** XP, level, streak and badges are in Profile only. Never announce XP.

## Tokens (`src/index.css`)

| Use | Token |
| --- | --- |
| Page, sidebar | `bg-bg-base` |
| Panes, controls, overlays | `bg-bg-surface` |
| Hover, quiet fill | `bg-bg-elevated` |
| Text; secondary; placeholder and hints | `text-text-primary`, `-secondary`, `-tertiary` |
| Line between things | `border-border-subtle` |
| Edge of a control (3:1) | `border-border-moderate`, hover `-strong` |
| Action, link, current | `text-primary-500`, `bg-primary-500`, hover `-600` |
| Selected | `current-fill` (fill, 3px edge, visible in forced colours) |
| Match, quoted evidence | `<mark>` or `bg-highlight` |
| States | `text-success`, `-warning`, `-destructive` and their `-bg` |

Both themes come from these. Never write `dark:`, a hex value, a Tailwind palette class or an arbitrary value (`text-[11px]`, `bg-[#fff]`): the token gate reads all of `src` and fails on any name `index.css` does not define.

| Text | Class | Size |
| --- | --- | --- |
| Open record's title | `font-serif text-record font-semibold` | 23/28 |
| View title, dialog title | `text-title font-semibold` | 20/26 |
| Paper row | `font-serif text-row font-semibold` | 17/22 |
| Reading text, at most 68 characters wide | `reading` | 16/25 |
| Interface text | `text-body` (default) | 15/20 |
| Controls | `text-small` | 14/20 |
| Metadata | `text-caption` | 13/18 |
| Markdown source | `font-mono text-code` | 14/20 |

- Weights: 400 and 600. Numbers are `tabular-nums`, not mono; mono is for code. No uppercase, letter-spacing, italics for emphasis or text below 13px.
- Radius: `rounded-control` (4px) on controls, `rounded-surface` (8px) on overlays, none on rows and panes.
- Shadow: `shadow-md` on menus, `shadow-lg` on dialogs. The primitives set them.
- Motion: `animate-fade-in` and `animate-slide-in` on overlays, 120 to 160 ms. Nothing else moves.
- Density: `control-size` is 32px, and 44px with a coarse pointer, whatever the text size. `gutter` is 24px, and 16px below 768px. Titles, toolbars and rows all start at the gutter; nothing is centred.
- Long text to read: the `reading` class. Rendered Markdown: `prose`, which has the same face and both themes; no `dark:prose-invert`.

## Layout

```tsx
<SplitView inspector={open && <Inspector …/>}>
  <ViewHeader title="Papers" count={12} countLabel="papers" more={…} action={<Button>Add paper</Button>} />
  <Toolbar noun="papers" … />
  <ScrollPane>
    <RowList label="Papers" …>{(paper) => <Row …/>}</RowList>
  </ScrollPane>
</SplitView>
```

- A view fills its pane and has **one** `ScrollPane`. Never give a list its own height or `overflow`: virtual lists measure the nearest ScrollPane.
- The inspector is 400px beside the list when the pane has room for both, otherwise it replaces the list. SplitView keeps the list mounted, so search, scroll and focus survive. `focus="record"` gives a record that is worked in, such as an idea, the room and narrows the list. `instead` always replaces the list, for a board.
- A page without a list (Today, Focus, Insights) has a ViewHeader and then `gutter` content, left-aligned.
- Style for the space a component has, not the window: `@md:` and `@max-md:` container variants inside rows and panes (`max-@md:` does not exist and generates nothing).

## Rows

| Record | Margin | Title | Second line | Trailing |
| --- | --- | --- | --- | --- |
| Paper | Citation, "Yao 2022", from `surname(parseAuthorName(…))`: "van der Berg 2023", "World Health Organization 2023" | Serif | Authors | Reading status, page |
| Note | Last edited, "2 days ago" | Sans | First sentence, Markdown stripped | — |
| Idea | Stage | Sans | Description | Evidence, "3 for, 1 against" |
| Topic | Linked items, "12" | Sans | Counts by type | — |
| Task | Due date | Sans, with checkbox | Project | Priority, only when high |
| Feed item | Published | Serif (it is a paper title) | Source | Save |

Two lines, 59px. When the list is narrow the margin moves above the title by itself. `margins` on RowList sets the column for all rows: `default` (6rem), `wide` (7rem, for a stage or a date in words) or `none`. A row without a margin keeps the empty column, so titles stay aligned. The title takes at most 40rem and the trailing fact follows it, so on a wide screen the two stay together.

## Primitives (`src/components/ui`)

**ViewHeader** — title (the page's one `h1`, and the sidebar's word for the view; Today greets instead), count, More, one action.
Do take `count` from `useRecordCount` (null while unknown or failed, "100+" while partial) and pass `matches` while a search or filter narrows the list: the header shows "3 of 14" and announces it. Don't count the rows yourself.
Do put export, selection, refresh and settings in `more`. Don't add a subtitle, an icon or a second button.

**Toolbar** — `search`, `filters` (`FilterField`s), `active` tokens, `sort`.
Do give every active filter a label that reads on its own ("Reading", "2019 to 2023"). Don't put filter controls on the page, or a sort order in the header. On a phone the sort moves into the filter sheet by itself.

**RowList, Row, RowAction, RowListSkeleton** — one tab stop; arrows, j/k, Home, End, Enter; virtual from 80 rows.
Do pass `label` (the plain title), `verb` ("Open note") and stable keys (the record's id). Do use `checked` for selection mode or a task's done state, `menu` for the row's own menu. Don't nest a link or button in `title`, and don't wrap a Row in a card. Undated or grouped rows get a `heading`.

**Inspector, MetaList** — one open record: up to three text actions, one MoreMenu, title, facts, then `Section`s.
Do leave out facts with no value (MetaList does). The record's main action is `<Button variant="main">`; the others are `ghost`, and the menu is a RecordMenu, so it is not a second "More". Pass `serif={false}` for ideas, tasks and topics. Don't put Delete beside Close: it goes last in More.

**Section** — a titled part, separated by space. Headings take the right level by nesting. Don't box it.

**StatusLabel, ReadingStatusLabel, StageLabel** — a state in words. Don't use a pill, an icon or colour alone. The state that needs nothing from you is quiet: "Read" is grey, "Reading" is petrol.

**Menu, MoreMenu, RecordMenu** with **MenuItem, MenuLink, MenuRadioGroup, MenuCheckbox, MenuSub, MenuLabel, MenuSeparator**.
Do name items with a verb and a noun: "Select papers". One submenu level at most. `destructive` items come last after a separator.

**ExportMenuItems** in `<MenuSub label="Export">`, **RefreshMenuItem** in More, **OfflineMenuItems** with `useOfflineCopy` in an inspector's More.

**Button** — `default` for the view's primary action, `main` for an open record's, `outline` beside it, `ghost` in headers and rows, `destructive` only in a confirmation. Text, not icons. **IconButton** only for close, search, back and more; `label` is its name and tooltip.

**Field** with **Input, Textarea, Select** — the label is always visible; hint and error are wired up. Don't use a placeholder as a label. **Checkbox** takes its label as children. **SegmentedControl** for two to four choices worth seeing at once, **Select** for more.

**TabList, TabPanel** — parts of a dialog, one at a time. Render only the open panel. Don't use tabs inside a view: use Sections, a filter or a SegmentedControl.

**Dialog** (`DialogContent title`, `DialogActions`), **FormDialog, ConfirmDialog** — Cancel first, then the action. Don't build another overlay. A dialog opens on its first field, asks about its own unsaved forms, and leaves room for a toast on a phone. **ConfirmDialog** only when undo is impossible or work would be lost.

**EmptyState** — what goes here and the one way to start. Two sentences at most. Different words for "nothing yet" and "nothing matches".

**Progress** — a bar, with the numbers in text beside it. **Badge** — a count or a kind inside running text. **Card** — only for things you drag.

## Behaviour

- **Focus.** Opening a record focuses its title; Escape, Close and Back return focus to its row. When something removes the focused element, call `focusRecord(id)` or `beforeRemoval(id)` from `src/lib/recordFocus.ts`. `useUndoDelete` does this for deletes.
- **Deleting** is undoable from the toast. Use `useUndoDelete`; the time stops while the toast has the pointer or focus.
- **Toasts.** One per action, from the hook that did the work. A follow-up updates it through the same `id` (`createdToastId`). None for something the screen already shows, such as a status you just chose.
- **Loading** shows `RowListSkeleton`; keep old rows on screen while refreshing. **Failure** shows `<SyncErrorNotice error={…}>` above the rows with a way to try again. Don't show "last checked" when all is well (the notice's `resource` prop does; the last view to migrate deletes it).
- **The address follows the record.** `const { open, close } = useRecordRoute("papers", selected, select)`: opening pushes, Back returns to the list, a reload opens the record, and a deleted record leaves no dead link. Never only set state. Navigation is an `<a href>`, so it opens in a new tab.
- **Unsaved text.** A form calls `const release = useUnsavedForm(dirty ? { label, save } : null)`. Row changes, navigation, Back, Close, Escape and sign-out then ask by themselves. A form counts as saved once it closes or is empty, so what fails stays open with its message. Call `release()` when you close it after saving; use `askBeforeLeaving(leave)` for another way out. A field that saves by itself says `autosaves: true` and is saved instead of asked about.
- **Lazy parts.** Views load through `src/lib/viewChunks.ts`, and extras the page can do without through `lazyOptional`, which never takes the workspace down. Never import a view, the editor or `lib/demoSupabase` from the shell.

## Accessibility

- WCAG 2.2 AA in both themes. Text 4.5:1, control edges 3:1.
- Targets are at least 24px, and 44px with a coarse pointer. `control-size` does it.
- Names start with the visible text and include the record: "Open note: Reading log". Twenty buttons called "Edit" are not named.
- One `h1`, no skipped levels. Landmarks: sidebar, `Primary` navigation, `main`.
- The focus ring is global. Move it with `-outline-offset-2` where it would clip; never remove it from something that takes keyboard focus.
- Everything works at 320px, at 200% text, in forced colours and with reduced motion.

## Words

Short, plain, sentence case. No exclamation marks, emoji, hype or "successfully". Buttons say what happens: "Add paper", not "Submit". Errors say what went wrong and what to do. Same word for the same thing: *Add* a paper, *New* note, idea, topic or task; *To read, Reading, Read*; *Supports, Challenges, Not yet judged*; *Keep offline*.

## What is not rebuilt

Papers, Notes and Ideas are built from the primitives above. Notes and Ideas leave `scripts/design-tokens.pending.txt` and the guard's `PENDING` list as they land. Today, Tasks, Focus, Topics, Feeds and Insights have the shell, header, tokens and buttons, but still their own cards and toolbars. When you rebuild one:

1. Replace controls with Toolbar, cards with RowList, the detail pane with Inspector, and delete what you replaced. The last user of `PageHeader`, `ui/Skeleton.tsx` or `resource` on SyncErrorNotice deletes that too.
2. They already pass `e2e/layout-guard.spec.ts` at every width, in both themes and with enlarged text; keep them passing.
3. In specs, find an open record with `inspector(page)` from `e2e/inspector.ts`, and header actions with `chooseMore(page, "Export", "CSV (.csv)")`.
