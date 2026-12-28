# PALETTE, UNDO, FEEDS, INSIGHTS, PROFILE, DATA and DIALOGS ([a11y review](../round-1/a11y.md) A2, A3; product F9, F12; design)

1. **Command palette**: one ranked list, best match first. "new task" + Enter opens the new task form, "papers" + Enter opens Papers, a title opens its record.
   Commands and places win over records on an equal match. Pasting a DOI, arXiv ID or a link to a paper offers "Add paper with this DOI" first, or "Open" when
   it is already in the library. Late search results must never move the highlight or change what Enter does: today, about 280 ms after typing, they
   do, and Enter opens the wrong thing (e2e dialog-focus-return "Data Management opened from Search"). Fix the cause.
2. **Undo**: Ctrl+Z (not while typing) undoes the last delete or status change, and says what it undid. "Recently deleted" in the account menu lists what was
   deleted in this session and restores it, with its links to topics, notes and ideas. Topic links are lost on undo today. One module, used by every view.
3. **Feeds**: rows (a feed item is a paper title, so serif), source and date, Save. The honest notice that nothing is fetched automatically stays short.
4. **Insights** (account menu): what was read, written and decided, over time. Only figures that help someone decide something. Read the dataviz skill first.
5. **Profile**: level, streak and badges live here only, quietly.
6. **Data and backup, shortcuts, install, conflict and restore dialogs**: shared Dialog, plain words, every behaviour kept.
7. "Sign out everywhere" beside Sign out, in the account menu's Profile: signing out now ends only this device's session.
