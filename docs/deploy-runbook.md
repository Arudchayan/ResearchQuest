# Deployment Runbook (Edge Hardening)

## RLS audit — stale `USING(true)` policies (PR20-82)

Early migration `1762555347` created permissive `topics` policies
(`SELECT USING (true)`, `UPDATE USING (true)`, `DELETE USING (true)`,
`INSERT WITH CHECK (true)`). Later hardening may have replaced them; run this
retroactive check against **prod** on every deploy and treat any hit as a
release blocker:

```sql
-- Retroactive check: flag any permissive USING(true) / WITH CHECK(true)
-- policies, with emphasis on the known-stale topics policies.
SELECT schemaname, tablename, policyname, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND (
    qual = 'true'
    OR with_check = 'true'
    OR qual ILIKE '%USING (true)%'
  )
ORDER BY tablename, policyname;
```

Expected result: **zero rows** (or only rows with a documented waiver).
If `topics` rows appear, re-apply the owner-scoped policies before releasing.

Produce the release receipt instead of eyeballing the query: from
`researchquest/`, run `pnpm run check:policy-receipt -- --database-url "$READ_ONLY_URL"`
against staging (it runs the query above in a READ ONLY transaction). Waivers
live in `supabase/policy-waivers.json` with an owner and an expiry; an expired
waiver or any unwaived policy fails the receipt. See `docs/schema-operations.md`.

Release preparation also runs `pnpm run check:migration-recovery -- --strict`
(every migration links a rollback or names its forward-only recovery).

## `api_keys` RLS intent (PR20-83)

`api_keys` / `api_key_audit` expose **SELECT-only** RLS policies by design.
Mint/revoke/audit writes go through the Edge gateway with the service role so
clients cannot forge `key_hash`, `scopes`, or audit rows (see migration
`1764900000`, `COMMENT ON TABLE`). The absence of INSERT/UPDATE/DELETE
policies is intentional default-deny — do not "fix" it by adding permissive
policies. Any future client-write path needs an explicit policy **plus**
updated Edge guards.

## `source_url` SSRF note (PR20-90)

The Edge gateway validates `source_url`/`url` as `http(s)` scheme-only
(`isHttpUrl`, `promotedPaperSourceUrl`) and **never fetches them
server-side**, so there is no SSRF surface today. Private-range/intranet hosts
are deliberately allowed (users file intranet papers). If the gateway ever
fetches these URLs (previews, embeds), add private-range + redirect-chain
blocking first.

## Edge error contract (PR20-89)

All Edge errors return `{ error: { code, message[, details] } }` with the
status code matching the failure (`401` auth, `403` scope, `400` validation,
`404` not found, `409` conflict, `500` internal). Frontend
`extractApiErrorMessage` reads `error.message` with a fallback — tests assert
this shape, not exact copy.

### Tracing a reported API failure

Every error from the `api` function also carries `error.request_id`, repeated in
the `X-Request-Id` header. Search the function's logs for that id. It matches
exactly one structured event:

```json
{"event":"api_error","request_id":"…","method":"GET","route":"/notes/:param","status":500,"code":"INTERNAL_ERROR","stage":"get notes","cause_code":"57014"}
```

`cause_code` is the database (SQLSTATE or PostgREST) code or the runtime error's
class name; `stage` names the step that failed. The event deliberately omits
error messages, raw paths, request bodies, user ids and tokens, because those
can hold research content or credentials. Keep it that way: log failures through
`_shared/requestReference.ts`, not `console.error(error)`.

Failures that did not change the response (an audit row or a reading task that
could not be written) are logged as `api_side_effect_failed` without a
reference.

## Migrations the `api` function depends on

Apply these before deploying a gateway version that uses them. Until the first
two are applied, only the opt-in feature in the last column fails (closed, with
a `500`). Without the third, each instance counts for itself.

| Migration | Used by |
| --- | --- |
| `1796913700_save_idea_if_current.sql` | `If-Match` on `PATCH /ideas/:id` with a user session |
| `1796913701_api_idempotent_create.sql` | `Idempotency-Key` on entity creates |
| `1796915400_shared_request_limits.sql` | Request limits in every function, and the daily AI limit |

## Rolling out shared limits, live deletes and pinned imports

Nine migrations and four edge functions. No step is automatic. Run the commands
from `researchquest/`; `LIVE_URL` and `COPY_URL` are connection strings of
production and of the copy made in step 2.

### 1. Find out what production has

**`pnpm run ledger:propose` cannot answer this.** It compares names, so a file it
lists as `unmapped-file` is either not applied or was applied under another name.
The history map stops at 2026-09-28. Ask the schema itself instead (read-only):

```bash
psql "$LIVE_URL" -f ../docs/sql/check-applied-migrations.sql
```

It lists every migration newer than the map with `t` or `f`, judged by one column,
function or index that the file creates. Each file runs in one transaction, so one
is enough. If the result surprises you, read what was run under the other name:
`SELECT version, name, statements FROM supabase_migrations.schema_migrations ORDER BY version`.

Everything before `1796915300` has to be `t`. Rehearse and apply what is missing
first, in file order.

### 2. Rehearse on a copy of production

A project made with `db:bootstrap` is no rehearsal: it already has these
migrations. Copy production into a new project instead, in one of two ways:

- **With its data** (paid plans with physical backups): Database → Backups →
  Restore to a new project. It holds everyone's research and its scheduled jobs
  run, so limit who can reach it and delete it afterwards.
- **Schema only** (any plan, no personal data; needs Docker), into an empty project:

  ```bash
  pnpm exec supabase db dump --remote="$LIVE_URL" -f live-schema.sql
  psql "$COPY_URL" --single-transaction -v ON_ERROR_STOP=1 -c "
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;" -f live-schema.sql
  psql "$LIVE_URL" -At -c "SELECT pg_get_triggerdef(oid) || ';' FROM pg_trigger
    WHERE tgrelid = 'auth.users'::regclass AND NOT tgisinternal" | psql "$COPY_URL"
  ```

  The second command keeps the copy from granting more than production does. It is
  one transaction, so pasting the wrong address by mistake changes nothing. The
  last one brings the trigger that creates a profile at sign-up, which the dump
  leaves out.

`check-applied-migrations.sql` must give the same answer on the copy as on
production. Then do steps 4 to 7 there, with the copy's reference, and the checks
at the end of this section. Also run each rollback once.

### 3. Take a backup

### 4. Apply the migrations

With `apply_migration`, one at a time, in this order. The migration's name is the
file name without number and ending, so that the ledger tool finds it later. Run
`check-applied-migrations.sql` after each one: its row must turn to `t`.

| Migration | Effect | Waits for it | Rollback in `docs/sql/` |
| --- | --- | --- | --- |
| `1796915300_realtime_delete_owner_notes.sql` | Deleted notes disappear on the owner's other devices | Writes to `notes` while an index is built, then everything on `notes` for a moment | `rollback-realtime-delete-owner.sql` |
| `1796915301_realtime_delete_owner_papers.sql` | The same for papers | The same for `papers` | the same file |
| `1796915302_realtime_delete_owner_ideas.sql` | The same for ideas | Everything on `ideas` for a moment | the same file |
| `1796915303_realtime_delete_owner_tasks.sql` | The same for tasks | The same as notes, for `tasks` | the same file |
| `1796915304_realtime_delete_owner_feed_items.sql` | The same for feed items | The same as notes, for `feed_items` | the same file |
| `1796915400_shared_request_limits.sql` | Limits hold across instances | Nothing | `rollback-shared-request-limits.sql` |
| `1796915500_clear_without_table_locks.sql` | Clearing an account locks only its own rows | Nothing | `rollback-clear-without-table-locks.sql` |
| `1796915600_pin_definer_search_path.sql` | Hardening, no visible effect | Nothing | `rollback-pin-definer-search-path.sql` |
| `1796915700_idea_evidence_place_quote.sql` | Evidence keeps its place and quotation | Nothing | `rollback-idea-evidence-place-quote.sql` |

The five `realtime_delete_owner` files give up when their table stays busy for three
seconds, and then have changed nothing; run the file again.

**Large tables.** Building the index took 0.2 seconds for 200,000 rows on a test
machine, and saving waits that long. If a table has millions of rows, build its
index beforehand without holding up writes. This cannot run through
`apply_migration`, only over a direct connection:

```bash
psql "$LIVE_URL" -c "CREATE UNIQUE INDEX CONCURRENTLY notes_id_user_id_key ON public.notes (id, user_id)"
psql "$LIVE_URL" -c "CREATE UNIQUE INDEX CONCURRENTLY papers_id_user_id_key ON public.papers (id, user_id)"
psql "$LIVE_URL" -c "CREATE UNIQUE INDEX CONCURRENTLY tasks_id_user_id_key ON public.tasks (id, user_id)"
psql "$LIVE_URL" -c "CREATE UNIQUE INDEX CONCURRENTLY feed_items_id_user_id_key ON public.feed_items (id, user_id)"
```

The migration then only switches to it. It refuses an index that such a command
left unfinished and says how to remove it.

**Never drop one of these five indexes on its own**, for example because a report
calls it unused. Every update and delete on the table fails from then on. The
rollback does it in the right order.

### 5. Record the live versions

Add the nine rows to `supabase/MIGRATION_HISTORY_MAP.md`.

### 6. Deploy the edge functions

Optionally set the daily AI limit first (see "Request limits").

```bash
pnpm exec supabase secrets set DEEP_RESEARCH_DAILY_AI_LIMIT=50 --project-ref <ref> --workdir ..
pnpm exec supabase functions deploy api fetch-paper deep-research delete-account --project-ref <ref> --workdir ..
```

### 7. Deploy the web app

### In another order

Nothing breaks. Without `1796915700` the app works, but saving an idea removes the
place and quotation of its evidence. Functions without `1796915400` count per
instance and log `shared_limits_unavailable`. Migrations without the functions
change nothing but deletes and clearing. An older web app reports the daily AI
limit as a failed AI summary and keeps the selection.

### Rolling back

Each step can be undone on its own; go from the last to the first.

- **Web app:** promote the previous deployment in the hosting dashboard.
- **Functions:** deploy them from the commit that was live before. Afterwards the
  secret has no effect and can go.

  ```bash
  git worktree add ../../previous-release <previous release sha>
  pnpm exec supabase functions deploy api fetch-paper deep-research delete-account \
    --project-ref <ref> --workdir ../../previous-release
  pnpm exec supabase secrets unset DEEP_RESEARCH_DAILY_AI_LIMIT --project-ref <ref> --workdir ..
  ```

- **Migrations:** apply the file named in the table with `apply_migration`, under its
  own name, and add it to the map as "Live-only". For the deletes, apply one block
  of the file at a time. `check-applied-migrations.sql` then shows `f` again. The
  functions keep working when `1796915400` is undone. To apply a migration again
  later, use its file as it is.

### Check on the copy

Nothing in the repository can confirm these:

- With the app open in two browsers, delete a note in one. It disappears in the
  other without a reload, and the event's `old` holds only `id`.
- The four functions deploy and answer. They import supabase-js from npm.
- Call the API with a key: Settings shows when it was last used.
- The logs hold no `shared_limits_unavailable`.
- Send 31 requests with a made-up key inside a minute: the last gets `429`, and a
  request with a valid key still succeeds. If all 31 get `401`, the platform does
  not pass on `cf-connecting-ip` and refused keys are not counted.

## Request limits

| Caller | Limit | Per |
| --- | --- | --- |
| API key | 60 requests | minute |
| Signed-in session using the `api` function | 300 requests | minute |
| Refused API keys from one network address (one /64 for IPv6) | 30 refusals; valid keys are not affected | minute |
| `fetch-paper` / `deep-research` | 30 / 10 requests | person and minute |
| AI summaries in `deep-research` | 50, or `DEEP_RESEARCH_DAILY_AI_LIMIT` | person and 24 hours from the first |
| Account deletion | 3 attempts | person and minute |

`DEEP_RESEARCH_DAILY_AI_LIMIT` is an edge function secret holding a whole number.
`0` turns AI summaries off while search keeps working; anything else that is not
a whole number is ignored. Failed AI calls count, because they can still cost
money. A log event `shared_limits_unavailable` means that an instance is counting
for itself: `cause_code` `PGRST202` says the migration is missing.

Apply `1796915700_idea_evidence_place_quote.sql` before the web release that
records the place and quotation of evidence. The app also works without it, but
until then every save through `save_idea_with_links` removes both from the idea
it saves. An older version of the app does that, and so does `PATCH /ideas/:id`
with a user session.

## Check the deployed API contract

CI proves that the checkout's OpenAPI fixture matches its generator. It cannot
see whether staging still serves an older function. After deploying `api` to
staging, run this from the commit you released:

```bash
deno run --no-lock --allow-net supabase/functions/api/check_deployed_contract.ts \
  "https://<staging-ref>.supabase.co/functions/v1/api/v1/openapi.json"
```

- Exit `0`: the deployed contract matches the release.
- Exit `1`: it differs. Each line names a method and path and where it differs.
  Redeploy the function, or run the check from the commit that is deployed.
- Exit `2`: the check could not run (unreachable, not JSON, not an OpenAPI
  document). Treat this as not verified.

Server URLs, key order, descriptions and examples are ignored. The endpoint is
public, so no key is needed.

## `create-admin-user` (retired 410)

Production already serves this function as **410 Gone** with `verify_jwt =
true`. Keep it that way:

```bash
# From repo root. Deploys the stub in supabase/functions/create-admin-user.
# Do not restore Admin API user-creation in this function.
supabase functions deploy create-admin-user --project-ref zsjczlmzhyzewpehmngc
```

`supabase/config.toml` has `[functions.create-admin-user] enabled = true` and
`verify_jwt = true` so a catch-all `supabase functions deploy` cannot revive
the old privileged endpoint. Create users from the Supabase Dashboard or CLI.

## Live demo hosts

Canonical public demo: `https://research-quest-wine.vercel.app`.
`https://rq.arudchayan.com` is an alias on the same Vercel project
(`research-quest`). Do not delete the historical Vercel twin without checking
aliases and DNS. `ALLOWED_ORIGINS` must include both hosts.


## Release verification receipts

Every build writes `dist/build-identity.json` (`commit`, `lockfileSha256`,
`receiptId`; no environment values). CI uploads the matching
`release-receipt` artifact with the run id and job. Recompute the digest with
`sha256sum researchquest/pnpm-lock.yaml` at that commit.

Compare both public hosts after a promotion (read-only, from `researchquest/`):

```bash
pnpm run verify:hosts -- --expect-commit <release sha> \
  --host https://research-quest-wine.vercel.app --host https://rq.arudchayan.com
```

The same command checks the hosting boundary on each host: the document and a
built `/assets/*.js` file must carry the headers from `researchquest/vercel.base.json`
(the CSP must be present), and each `--route` deep link (for example
`--route /topics/topic-ai-agents`) must return the SPA shell, not a plain 404.
Failures name the host and route.

A host serving another commit, or no identity, fails and the report prints
both hosts' identities. Nothing in CI reaches these hosts; this is a manual
step until a deploy hook can run it.

## Edge function settings receipt

Before promoting, compare the deployed functions with `supabase/config.toml`
(read-only; it only prints slug, version and `verify_jwt`):

```bash
# Export the staging function list first (Management API GET, or the dashboard), then:
pnpm run check:function-settings -- --actual functions.json
# or let the script GET it (SUPABASE_ACCESS_TOKEN is read from the environment, never printed):
pnpm run check:function-settings -- --url https://api.supabase.com/v1/projects/<staging-ref>/functions
```

A function whose deployed mode differs, is missing, or is deployed without
being declared (for example the retired `create-admin-user`, which must stay
`verify_jwt = true`) fails with the function name and current vs expected mode.
A failing receipt blocks promotion.

## Compatibility and rollback record

For each promoted release, store the output of (read-only):

```bash
pnpm run release:compat-record -- --frontend-sha <release sha> --functions functions.json \
  --previous previous-record.json --out record.json
```

It records the frontend SHA, deployed function versions and modes, the API
contract version and the migration head. With the previous release's record it
names the frontend to roll back to, checks the contract and function modes,
and lists forward-only migrations added since (marked `-- rq:forward-only`, or
containing a destructive statement such as a drop, rename, type change or
`SET NOT NULL`); it exits 1 when that rollback is not compatible. Detection is
a review aid: a staging rehearsal (deploy the previous frontend, run the smoke
and the `verify-hosts` check) still has to confirm it.
