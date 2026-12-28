# NOTES and the editor ([design review](../round-1/design.md) finding 10; [accessibility review](../round-1/a11y.md) A7; [product review](../round-1/product.md) F4, F11)

1. **List**: rows with "last edited" in the margin, first sentence with Markdown stripped, search, one Filter, sort. Remember scroll and selection.
2. **The open note is a page to write on.** Text starts in the top 20% of a 900px window. Title, then the text. One toolbar row at most;
   topics, links to records, offline copy, focus mode and history go to More or a quiet Details section, closed by default.
   Edit, side by side and preview stay. The preview uses `prose` from DESIGN.md: serif, both themes, tables, footnotes, code, KaTeX if it was there.
3. **Linked records**: a "Linked" section with the papers, ideas and topics the note uses or is used by. "Create linked note" opens the existing
   note of a paper and offers a new one second.
4. **Tab** indents and Esc then Tab leaves the editor: say so where a keyboard user finds it (`aria-describedby` and the shortcuts list).
5. **Citing** while writing: inserting a citation is one shortcut and a few letters, and the reference list can be made from the note.
6. Conflicts, drafts and unsaved text: the data-safety code already does the work; give its notices the shared look and keep every behaviour.
   Its tests must pass unchanged unless they pin markup.
7. The editor may load only when a note opens. Measure the time from a click on a row to a blinking cursor, before and after.
