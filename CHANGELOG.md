# Changelog

User-visible changes, newest first. Releases are dated when they are tagged.

## Unreleased

### Added

- Edits made offline are kept on the device and sent when the connection
  returns, also after closing the tab.
- When the same field was changed in two places, you choose which text to keep.
  Changes to different fields are combined.
- The import lists every field of a BibTeX or RIS record that it leaves out.
- DOI lookup keeps the volume, issue, pages and subtitle, and marks papers that
  Crossref lists as retracted.
- A backup can be restored into another account, with its links.

### Changed

- Backups have no size limit. A large restore is stored in several steps; if one
  fails, importing the same file again adds the rest.
- Signing out works offline, asks about unsaved text first, and ends the session
  on this device only.
- The demo library holds only real publications, and its lead idea has evidence
  for and against.

### Fixed

- Lists no longer blank long notes, idea descriptions and other fields when a
  record is saved, stop after 100 tasks, or appear empty after an error.
- A device that was asleep no longer overwrites newer work.
- APA, MLA, Chicago and Harvard references follow the published styles, and
  BibTeX and RIS records survive being exported and imported again.
- An error in one view no longer replaces the whole app.
- A restore no longer stops before the topic links when an older database refuses
  the research goals.
- Demo workspace: edits made in the morning no longer seem to disappear after a
  reload. Sample records were stamped with a time later that day.

### Security

- Signing out and switching accounts remove the previous account's data from the
  device.
- The production bundle no longer lets a page script skip the sign-in screen or
  reach the app's state.

## 0.1.0

The starting point of this file. Earlier changes are in the git history.
