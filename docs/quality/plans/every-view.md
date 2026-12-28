# What every rebuilt view must meet

Read, in this order: redesign.md (binding product and design decisions),
`researchquest/DESIGN.md` (the contract; branch `claude/redesign-foundation` until it is merged), src/components/papers/ (the reference: copy its structure), then your own brief.

## What "done" means for a view
1. Built only from the shared primitives. If one lacks something, extend it in one small commit of its own, and say so in the hand-back.
2. Your entries are gone from `PENDING` in e2e/layout-guard.spec.ts and from scripts/design-tokens.pending.txt, and both checks pass.
3. Everything the old view could do is still possible, unless redesign.md or your brief removes it. List what you moved and where.
4. Keyboard, phone (390px, touch), 320px, 200% text, dark theme, forced colours: you walked each journey yourself. Focus lands somewhere
   sensible after create, delete, undo and close. axe finds nothing in the view, its open record and its dialogs.
5. With 2,000 records: at most 1,500 elements mounted, and typing in search responds within 200 ms at 4x CPU slowdown.
6. All states are designed: empty, nothing matches, loading, refreshing, failed with rows kept, offline.
7. Dead code of the old view is deleted: components, hooks, styles, tests that only pinned old looks. Specs that test behaviour are updated, not dropped.
8. Total JavaScript does not grow. Deleting the old view should pay for the new one. Never touch the budget.
9. You took screenshots at 390, 768, 1280 and 1440 in both themes, looked at every one, and fixed what a demanding designer would send back.

## Judgement
- Think from the person's job, not from the old screen. Remove before you rearrange. If a control has no clear use, say so and leave it out.
- Words: plain and specific. No subtitle that restates a title, no coaching, no XP.
- Do not reach into another workstream's view. If you need a change there, note it in the hand-back.
- Commit in reviewable steps.
