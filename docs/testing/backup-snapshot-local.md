# Local HTTP verification for ordinary backups

The read-only snapshot RPC can be exercised with real PostgreSQL and PostgREST without a Supabase project, account credentials, or production data. Install PostgreSQL 17 tools (`initdb`, `pg_ctl`, `psql`) on the test runner and provide the path to a local PostgREST binary (tested with 14.6):

```sh
cd researchquest
RQ_FIXTURE_POSTGREST=/path/to/postgrest pnpm exec vitest run src/test/supabase/researchBackupSnapshotPostgrest.test.ts
```

The suite prints skipped when either prerequisite is absent. A verification receipt should show both tests executed. It creates its own temporary database, uses loopback listeners and random fixture secrets, signs short-lived tokens for two synthetic identities, and shuts down the fixture when done. Do not point this test at a hosted database or reuse real tokens.

The checks cover caller isolation, the authenticated and anonymous HTTP responses, 501 items with a 500-row HTTP limit, and a relationship replacement that commits while the snapshot request is waiting on the writer's lock. The overlapping response must match either complete state rather than combining them.

The fixture uses the repository replica schema and a local JWT-claims implementation of `auth.uid()`. This does not certify Supabase Auth sign-in, the deployed schema or policies, browser download/reminder wiring, or the separate destructive Clear All path. Keep the hosted two-account acceptance check separate.
