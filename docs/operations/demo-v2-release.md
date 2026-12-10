# Demo v2 release and incident plan

**Release policy: forward fixes only once a v2-capable bundle has been served.**
This is a browser-local demo storage change. Signed-in Supabase data is not
part of the transition.

## Why a normal revert is unsafe

The old bundle reads and clears only `rq_demo_tables_v1`. The new bundle reads
v1 when no v2 snapshot exists and makes v2 authoritative on the first new
save. Late v1 writes cannot supersede a v2 snapshot. Exit demo in the new
bundle removes v1 and writes a v2 reset marker so a still-open old tab cannot
make the reset disappear in a v2-aware build. The v2 build uses a separate
list-cache namespace and only caches sample lists before the first save.
Saved demo data and the reset marker bypass that secondary cache so a
cached note cannot reappear after Exit demo. Signed-in caching is unchanged.

Reverting the site to a v1-only bundle after the v2 rollout can hide v2 edits.
Edits made on the old bundle then go into v1 and are hidden when a v2-aware
bundle returns. Exit demo on that old bundle does not clear v2, so cleared
content can appear again after the site moves forward. Do not try to resolve
this by dual-writing, deleting the storage keys, or copying one snapshot over
the other during an incident.

## Release gate

- Before enabling v2, the release lead confirms which production artifact is
  v2-capable and verifies that manual or automated recovery cannot select a
  pre-v2 artifact. If that cannot be guaranteed, do not release #924.
- Before any v2 bundle has been served, simply withhold the release if a gate
  fails. Once a v2 bundle has been served, do not assume there were no v2 writes:
  they are local to each browser. Keep the last known-good v2-capable artifact
  identified by its deployment and source revision.
- For a fix after release, deploy only a reviewed v2-capable build that keeps
  the authoritative snapshot and the Exit demo reset marker semantics. Re-run
  the rehearsal with the currently served v2 build and the exact
  replacement using the command below. Passing the rehearsal does
  not by itself authorize deploying or reverting anything.
- If an old artifact was served accidentally, stop serving it and restore a
  verified v2-capable build. Treat edits or resets performed during that
  interval as potentially divergent. Escalate to the release lead; do not
  claim recovery, reset browser data on a user's behalf, or publish a
  blanket storage-clearing instruction.

## Rehearse with built files

Build the legacy source, the candidate/current v2 source, and the exact
forward-fix candidate separately, using `pnpm build` from each
`researchquest/` directory and non-production Supabase placeholders. Use the
same demo flags as a regular deployment (enter demo through its button, not a
forced-demo build). Then run from the test checkout's `researchquest/`:

```sh
RQ_DEMO_LEGACY_DIST=/absolute/path/to/legacy/dist \
RQ_DEMO_CURRENT_DIST=/absolute/path/to/current-v2/dist \
RQ_DEMO_FORWARD_DIST=/absolute/path/to/forward-fix/dist \
pnpm exec playwright test --config=playwright.demo-transition.config.ts
```

The suite intercepts requests and serves only the selected built files on one
local origin. It uses new documents and shared browser storage, with no
production requests. The supported case checks that legacy Exit removes v1 storage, migration
of a v1 edit, a v2 edit, another edit after a forward fix, and a real Exit demo
and re-entry. The negative control confirms a plain v1 revert cannot show or
clear v2 and that the next v2-aware build does not import intervening v1
writes. Do not use a passing negative control as permission to revert.
