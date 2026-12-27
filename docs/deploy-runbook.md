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

Apply these before deploying a gateway version that uses them. Until they are
applied, only the opt-in feature in the last column fails (closed, with a
`500`); requests that do not use it are unaffected.

| Migration | Used by |
| --- | --- |
| `1796913700_save_idea_if_current.sql` | `If-Match` on `PATCH /ideas/:id` with a user session |
| `1796913701_api_idempotent_create.sql` | `Idempotency-Key` on entity creates |

Apply `1796915200_idea_evidence_place_quote.sql` before the web release that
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
