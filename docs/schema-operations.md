# Schema operations

Tooling and runbooks for changing and recovering the database. Everything here
that can run without a hosted Supabase project runs against a throwaway local
PostgreSQL cluster (`researchquest/scripts/lib/scratch-pg.mjs`): no secrets, no
network. CI already installs PostgreSQL 17, so the Vitest suites below run
there with nothing extra; locally any installed PostgreSQL works (set
`RQ_PG_BIN=/path/to/bin` to choose one; on PG < 17 the PG17-only `MAINTAIN`
keyword is stripped and the step reports `ADJUSTED`).

| Need | Command (from `researchquest/`) | Issue |
| --- | --- | --- |
| Clean install and recorded live order both reach the same schema | `pnpm run check:migration-replay` | #931 |
| Propose live-ledger rows from a read-only history dump | `pnpm run ledger:propose -- --live dump.txt` | #1069 |
| Every migration links a rollback or names its forward-only recovery | `pnpm run check:migration-recovery [-- --strict]` | #1066 |
| Resumable batched backfill SQL | `pnpm run backfill:render -- --job … --table …` | #1067 |
| Old/new client compatibility across expand → backfill → contract | `src/test/supabase/expandContractCompat.test.ts` | #1068 |
| Frontend shapes and RPC signatures vs the migrated schema | `pnpm run check:app-contract` | #980 |
| Deployed permissive-policy receipt with waivers | `pnpm run check:policy-receipt -- --database-url …` | #1071 |
| Backup → clean destination drill (local) | `src/test/supabase/restoreRehearsal.test.ts` | #1065 |

## Two migration paths (#931)

`supabase/MIGRATION_HISTORY_MAP.md` records that live was applied in a
different order than filename order (`1765600000`, `1765500000`, `1765700000`).
`check:migration-replay` replays the window from `--from` (default
`1765500000`) twice, each on a fresh scratch database:

- **repo order** — filename order, what a clean install runs;
- **live order** — the order of the recorded live stamps in the map; files
  never applied live are left out, files newer than the map are appended.

Each order passes or fails on its own, then the resulting schema contracts
(columns, functions, policies; `scripts/lib/schema-projection.mjs`) are
compared. Migrations before `--from` are represented by the baseline: the
bootstrap in `scripts/lib/scratch-bootstrap.sql` plus the table snapshots in
`supabase/tables/*.sql`, because the original base schema was created live and
has no migration file.

## Ledger proposal (#1069)

```bash
psql "$READ_ONLY_URL" -At -F ' | ' \
  -c "select version, name from supabase_migrations.schema_migrations order by version" \
  | pnpm run ledger:propose -- --live -
```

The command reads the dump and the repository only. It has no database
connection and writes nothing, so it cannot touch migration history. It
resolves each live row to a repo file by name, prints rows to paste into the
map, and flags a live name with no repo file (`missing`), a name matching
several files (`ambiguous`), a stamp the map points at a differently named file
(`name-mismatch`), a second apply of a mapped file (`duplicate-apply`) and map
rows absent from the dump (`stale-row`). Files not applied yet are listed as
`unmapped-file` without failing.

## Rollback or forward-only (#1066)

`supabase/MIGRATION_RECOVERY.json` has one entry per migration at or above
`requiredFrom`:

```json
"1765900010_task_subtasks.sql": { "decision": "reversible", "rollback": "docs/sql/rollback-task-subtasks.sql" }
"1796913503_paper_work_type.sql": { "decision": "forward-only", "recovery": "Drop it in a new forward migration …" }
```

`check:migration-recovery` fails when a `reversible` entry's artifact is not in
the repository, a `forward-only` entry names no recovery, an entry has no
migration, or a migration declares `-- Rollback:` without an entry. CI runs it
without flags (an unrecorded migration is only a warning there). **Release
preparation runs `pnpm run check:migration-recovery -- --strict`**, where every
migration needs its entry. Add the entry in the same PR as the migration.

## Staged backfills (#1067)

Use for a future backfill that touches many rows. `backfill:render` prints four
statements for one job; review and run them with the service role:

1. progress table (`public.schema_backfill_progress`, RLS on, no policies);
2. **register** once — records `rows_total`, the estimate operators watch;
3. **batch** — repeat until it returns `status = done`. Each run is one
   transaction: it takes the next N rows after `last_key` that still match the
   pending predicate, updates them and advances `last_key`/`rows_done` together;
4. **verify** — `still_pending` must be 0 and `rows_done = rows_total`.

Stopping at any point is safe: a crashed batch rolls back with its progress
update, and a resumed run never reselects a row that already changed (the
pending predicate must become false after the `SET`). A batch must be small
enough to hold row locks briefly; start at 500–1000. Drop the progress row
(or table) once verified. Proven by `src/test/scripts/backfillTemplate.test.ts`.

## Expand and contract (#1068)

1. **Expand** — additive only: new nullable column, new table, new function
   overload. Old calls must keep working: run the old client call set and the
   new one before backfill.
2. **Backfill** — staged as above. Both call sets must still pass after it.
3. **Contract** — `SET NOT NULL`, drop, rename. Only after old calls are
   retired. Run the *old* call set against the narrowed schema first: any
   failure means they are not safe to retire.

`scripts/lib/client-compat.mjs` runs a call set with each call in a
rolled-back transaction. `expandContractCompat.test.ts` is the worked fixture,
including the narrowed schema it must catch.

## App contract (#980)

`supabase/app-contract.json` lists, per frontend shape (`Task`, `Paper`, …),
the columns the app reads with their type family and nullability, plus the RPC
signatures the client calls. `check:app-contract` compares it with the migrated
scratch schema and with the interfaces in `src/types/database.ts`, naming the
shape and the SQL signature that drifted. When you intentionally change either
side, update the contract in the same PR and review the diff.

## Deployed policy receipt (#1071)

The owner-policy inventory from `docs/deploy-runbook.md` as a pass/fail receipt:

```bash
pnpm run check:policy-receipt -- --database-url "$STAGING_READ_ONLY_URL"
```

It runs inside a `READ ONLY` transaction, applies `supabase/policy-waivers.json`
(each waiver: `table`, `policy`, `owner`, `reason`, `expires` as `YYYY-MM-DD`)
and prints the receipt. Waivers show with owner and expiry; an expired or
incomplete waiver, or any unwaived permissive policy, fails. Paste the output
into the release review.

## Project-level recovery rehearsal (#1065)

Local drill (runs in CI): `rehearseRestore` dumps a seeded scratch database,
restores it into a clean second database, and records backup, restore, schema
validation and workspace-load timings, whether a disposable identity loads its
workspace, and whether another tenant's rows stay invisible.

Hosted rehearsal (needs a staging project; not automated). Never point this at
production.

1. Seed the independent **staging** project with a disposable test identity and
   a seeded workspace (tasks, notes, papers).
2. Take a backup of staging (dashboard backup or `pg_dump`) and note the time.
3. Restore it into a **new, clean** project (or restore the staging project from
   its backup). Record restore duration.
4. Validate the schema: run `check:policy-receipt` against it and compare
   `check:app-contract`'s signatures (or the schema diff from `pg_dump -s`).
5. Sign in as the disposable identity and load the seeded workspace in the app
   pointed at the restored project. Record time to first usable workspace.
6. Confirm only the seeded tenant's rows are visible and production data/keys
   were never configured on the destination.
7. Record the receipt below and delete the destination project.

```
Recovery rehearsal receipt
Date / operator:
Source (staging) project ref:   Destination project ref:
Backup timestamp:                Restore duration:
Schema validation (policy receipt, contract): pass / fail
Sign-in with disposable identity: pass / fail   Workspace load time:
Cross-tenant check (production data absent, other tenant invisible): pass / fail
Follow-ups:
```
