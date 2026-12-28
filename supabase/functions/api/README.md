# ResearchQuest Agent API (Edge Gateway)

Supabase Edge Function gateway for agents and app integrations. The canonical
runtime contract is exposed by `GET /explore` and `GET /openapi.json`; use those
endpoints as the source of truth for schemas, examples, scope mappings, and
workflow recipes.

Append the paths below to the deployed prefix: `/functions/v1/api/v1`.

## Endpoints

| Method | Path | Auth / scope | Description |
| --- | --- | --- | --- |
| GET | `/health` | none | Health check with gateway version and timestamp |
| GET | `/openapi.json` | none | OpenAPI 3.1 document |
| GET | `/explore` | none | Agent-friendly discovery document; supports `resource`, `action`, and `include` filters |
| GET | `/keys` | JWT or API key with `keys:read` | List API keys for the authenticated user |
| POST | `/keys` | JWT only | Mint a scoped API key; the secret is returned once |
| DELETE | `/keys/:id` | JWT or API key with `keys:write` | Revoke an API key |
| GET | `/{resource}` | `{resource}:read` | List entities; page with `limit` and either `offset` or [`cursor`](#paging-through-a-collection) |
| POST | `/{resource}` | `{resource}:write` | Create one entity |
| GET | `/{resource}/:id` | `{resource}:read` | Fetch one entity by UUID |
| PATCH | `/{resource}/:id` | `{resource}:write` | Update one entity |
| DELETE | `/{resource}/:id` | `{resource}:write` | Delete one entity |
| POST | `/{resource}:batchCreate` | `{resource}:write` | Create up to 50 entities; body may be an array or contain `items`/`data` |
| POST | `/topics/:id/attach` | `topics:write` | Attach a note, paper, or idea to a topic |
| POST | `/topics/:id/detach` | `topics:write` | Detach a note, paper, or idea from a topic |
| GET | `/feed-sources` | `feeds:read` | List feed sources |
| POST | `/feed-sources` | `feeds:write` | Create a feed source |
| GET | `/feed-sources/:id` | `feeds:read` | Fetch one feed source |
| PATCH | `/feed-sources/:id` | `feeds:write` | Update one feed source |
| DELETE | `/feed-sources/:id` | `feeds:write` | Delete one feed source |
| GET | `/feed-items` | `feeds:read` | List feed items; optional `type` and `status` filters |
| POST | `/feed-items` | `feeds:ingest` | Ingest one feed item |
| POST | `/feed-items:batchCreate` | `feeds:ingest` | Ingest 1-100 feed items, deduplicating by `external_id` |
| PATCH | `/feed-items/:id` | `feeds:write` | Triage a feed item to `new`, `triaged`, or `archived` |
| POST | `/feed-items/:id/promote` | `feeds:write` plus target write scope | Promote a feed item to a paper, task, or note |

Entity resources are `notes`, `papers`, `ideas`, `tasks`, `topics`, and
`goals`. The `research_goals` path is accepted as an alias for `goals`.

Topic attach/detach accepts:

```json
{
  "entity_type": "note",
  "entity_id": "00000000-0000-4000-8000-000000000000"
}
```

`entity_type` may be `note`, `paper`, or `idea`.

Detach is safe to repeat. If the link is already gone, the response is the same
`200` with `{ "data": { "detached": true } }`. A `404` means the topic or the
entity itself does not exist or is not yours.

## Discovery endpoints

Use these before making authenticated calls:

- **`GET /explore`** — Start here for LLM agents and automation. Returns inline
  schemas, required fields, scope mappings, copy-paste examples, and workflow
  recipes. Supports optional filters: `?resource=notes`, `?action=create`,
  `?include=schemas,examples,workflows,scopes`.
- **`GET /openapi.json`** — Full OpenAPI 3.1 machine contract for codegen,
  Schemathesis fuzz testing, and strict schema validation.

```bash
curl "$SUPABASE_URL/functions/v1/api/v1/explore"

curl "$SUPABASE_URL/functions/v1/api/v1/explore?resource=notes&action=create"

curl "$SUPABASE_URL/functions/v1/api/v1/openapi.json"
```

## Auth, scopes, and limits

- **User JWT** — from Supabase Auth. Grants `*` and is required to mint new API
  keys.
- **API key** — `Authorization: Bearer rq_...`; hashed at rest and restricted to
  its configured scopes.
- **Scopes** — available scopes are `keys:read`, `keys:write`, `notes:read`,
  `notes:write`, `papers:read`, `papers:write`, `ideas:read`, `ideas:write`,
  `topics:read`, `topics:write`, `tasks:read`, `tasks:write`, `goals:read`,
  `goals:write`, `feeds:read`, `feeds:write`, and `feeds:ingest`.
- **Rate limiting** — 60 requests per minute for an API key and 300 for a
  signed-in session, counted in the database across all instances
  (`consume_request_limit`). While that count is unavailable, for example before
  its migration is applied, each instance counts for itself.
- **Refused keys** — after 30 invalid, revoked or expired API keys in a minute
  from one network address (one /64 for IPv6), further refused keys from it get
  `429` instead of `401` until the minute is over. Valid keys used from the same
  address are not affected.

### When you are throttled

A throttled request gets `429` with error code `RATE_LIMITED` and these headers:

| Header | Meaning |
| --- | --- |
| `Retry-After` | Whole seconds to wait before the next request (cooldown) |
| `X-RateLimit-Reset` | Unix time, in seconds, when a slot frees up (reset) |
| `X-RateLimit-Limit` | Requests allowed per window |
| `X-RateLimit-Remaining` | Always `0` on a `429` |

`Retry-After` and `X-RateLimit-Reset` describe the same moment: your next request
is counted in a new window from then on. Both are rounded up to a whole second,
so they can differ by up to one second. Prefer `Retry-After`; it does not depend
on your clock matching the server's.

```ts
async function send(request: () => Promise<Response>): Promise<Response> {
  for (;;) {
    const response = await request();
    if (response.status !== 429) return response;
    const seconds = Number(response.headers.get("Retry-After") ?? "60");
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }
}
```

## Paging through a collection

Entity lists (`notes`, `papers`, `ideas`, `tasks`, `topics`, `goals`) support two
ways to page. `limit` is 1-200 (default 100) for both.

**Offset** (`?limit=100&offset=100`) is the default and is unchanged: most
recently updated first (tasks by due date), and the response is `{ "data": [] }`.
If something is added or edited while you page, rows can shift between pages and
be repeated or missed.

**Cursor** is opt-in and safe for a full export or sync. Start with
`?cursor=start`, then pass back `next_cursor` until it is `null`:

```bash
curl "$SUPABASE_URL/functions/v1/api/v1/notes?limit=100&cursor=start" \
  -H "Authorization: Bearer $RQ_API_KEY"
# { "data": [ ... ], "next_cursor": "WzEsIm5vdGVzIi..." }

curl "$SUPABASE_URL/functions/v1/api/v1/notes?limit=100&cursor=WzEsIm5vdGVzIi..." \
  -H "Authorization: Bearer $RQ_API_KEY"
```

- Rows are ordered newest created first, with `id` breaking ties, so each row
  that exists for the whole traversal is returned exactly once. Rows created
  after you started are normally left for your next traversal.
- A cursor is an opaque position. It works only for the collection that issued
  it, does not expire, and grants no access by itself.
- Sending `cursor` together with `offset`, or a cursor that is not valid for the
  collection, returns `400`.

## Retrying a create safely

If a create times out or the connection drops, you cannot tell whether it took
effect. Send an `Idempotency-Key` and you can repeat the request without
creating anything twice. This is opt-in; a create without the header behaves as
before.

```bash
curl -X POST "$SUPABASE_URL/functions/v1/api/v1/notes" \
  -H "Authorization: Bearer $RQ_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 0f8b1a52-8b1e-4d6e-9d0c-6f3f0a5f3c11" \
  -d '{"markdown_body": "Key takeaways from today..."}'
```

- **Use a new key for each new create** (a random UUID is a good choice) and the
  same key for every retry of it. 1-255 printable ASCII characters.
- A retry returns the original status and body plus `Idempotency-Replayed: true`,
  even if the item has been edited or deleted since. A batch replays its
  original `errors` too; to retry only the failed items, send them with a new
  key.
- The same key with a different body returns `409` `CONFLICT`. A request that
  fails outright (`4xx` or `5xx`) does not use up its key.
- **Scope**: a key counts only for the same API key (or the same signed-in
  user) and the same operation. Retrying with a different API key creates again.
- **Retention**: 24 hours. The stored result, which repeats the created content,
  is then no longer replayed and is removed as later keyed creates run.
- **Supported on** `POST /{resource}` and `POST /{resource}:batchCreate` for
  notes, papers, ideas, tasks, topics and goals. Other operations ignore the
  header. For feed items, use `external_id` to avoid duplicates.

## Avoiding overwritten edits

The app and other tools can edit the same items as your client. To make sure an
update does not overwrite a newer edit, send the revision you read. This is
opt-in; a `PATCH` without `If-Match` still applies unconditionally.

1. Fetch the item. Its revision is the `ETag` header, which is its `updated_at`
   in quotes. Items from a list have the same `updated_at`.
2. Send it back in `If-Match` with your `PATCH`.
3. `200` means your edit was applied; the response carries the new `ETag`.
   `412` with code `PRECONDITION_FAILED` means the item changed first and
   nothing was written.
4. After a `412`, fetch the item again, reapply your change and retry.

```bash
curl -X PATCH "$SUPABASE_URL/functions/v1/api/v1/notes/$NOTE_ID" \
  -H "Authorization: Bearer $RQ_API_KEY" \
  -H "Content-Type: application/json" \
  -H 'If-Match: "2026-12-21T10:15:30.123456+00:00"' \
  -d '{"title": "Revised title"}'
```

```json
{
  "error": {
    "code": "PRECONDITION_FAILED",
    "message": "This item changed after the revision you sent. Fetch it again, reapply your edit and retry.",
    "details": { "current_revision": "2026-12-21T10:16:02.654321+00:00" },
    "request_id": "6f1f0f0e-3c1c-4b53-9a0e-0d8a1f3f7c55"
  }
}
```

`If-Match` applies to `PATCH` on notes, papers, ideas, tasks, topics and goals.
Other operations ignore it.

## Errors and request references

Every error uses the same envelope:

```json
{
  "error": {
    "code": "INTERNAL_ERROR",
    "message": "Failed to list notes",
    "request_id": "6f1f0f0e-3c1c-4b53-9a0e-0d8a1f3f7c55"
  }
}
```

`request_id` is a random reference generated for that response and repeated in
the `X-Request-Id` header. Quote it when you ask for help: it matches one entry
in the gateway's logs. It says nothing about your data, and an `X-Request-Id`
you send is ignored.

## Curl examples

Set these once in your shell:

```bash
export SUPABASE_URL="https://your-project.supabase.co"
export RQ_API_KEY="rq_your_agent_key"
```

### Health and key management

```bash
curl "$SUPABASE_URL/functions/v1/api/v1/health"

curl "$SUPABASE_URL/functions/v1/api/v1/keys" \
  -H "Authorization: Bearer $RQ_API_KEY"
```

Minting new API keys requires a signed-in user JWT, not another API key:

```bash
export USER_JWT="eyJ..."

curl -X POST "$SUPABASE_URL/functions/v1/api/v1/keys" \
  -H "Authorization: Bearer $USER_JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Local research agent",
    "scopes": ["notes:write", "tasks:write", "feeds:ingest"]
  }'
```

### Entity CRUD and bulk writes

```bash
curl -X POST "$SUPABASE_URL/functions/v1/api/v1/notes" \
  -H "Authorization: Bearer $RQ_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Transformer scaling notes",
    "markdown_body": "Key takeaways from today...",
    "tags": ["agent", "literature"]
  }'

curl "$SUPABASE_URL/functions/v1/api/v1/notes?limit=25&offset=0" \
  -H "Authorization: Bearer $RQ_API_KEY"

curl -X POST "$SUPABASE_URL/functions/v1/api/v1/tasks:batchCreate" \
  -H "Authorization: Bearer $RQ_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "items": [
      {
        "title": "Summarize new retrieval papers",
        "description": "Create notes for the top five relevant papers.",
        "priority": "high"
      },
      {
        "title": "Prepare experiment checklist",
        "description": "Turn agent findings into implementation tasks.",
        "priority": "medium"
      }
    ]
  }'
```

### Topic links

```bash
curl -X POST "$SUPABASE_URL/functions/v1/api/v1/topics/$TOPIC_ID/attach" \
  -H "Authorization: Bearer $RQ_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "entity_type": "paper",
    "entity_id": "'"$PAPER_ID"'"
  }'
```

### Feed ingest, triage, and promote

```bash
curl -X POST "$SUPABASE_URL/functions/v1/api/v1/feed-items:batchCreate" \
  -H "Authorization: Bearer $RQ_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "items": [
      {
        "type": "paper",
        "title": "New preprint to review",
        "summary": "Short abstract or agent summary",
        "url": "https://example.com/paper",
        "external_id": "arxiv:0000.00000",
        "payload": {"source": "agent"}
      }
    ]
  }'

curl -X PATCH "$SUPABASE_URL/functions/v1/api/v1/feed-items/$FEED_ITEM_ID" \
  -H "Authorization: Bearer $RQ_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"status": "triaged"}'

curl -X POST "$SUPABASE_URL/functions/v1/api/v1/feed-items/$FEED_ITEM_ID/promote" \
  -H "Authorization: Bearer $RQ_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "target": "paper",
    "status": "To Read"
  }'
```

Promotion targets are `paper`, `task`, and `note`. The request must include
`feeds:write` and the target write scope, for example `papers:write` when
promoting to a paper.

Promotion is one database transaction (`public.promote_feed_item`): the
destination row and the item's `promoted` status are written together or not
at all, so a failed request can be retried and yields exactly one destination.
A second promote of the same item returns `409 CONFLICT`.

## Env

- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (standard)
- `ALLOWED_ORIGINS` — comma-separated CORS allowlist of `scheme://host`
  entries with no paths or wildcards (e.g.
  `"https://app.example.com,https://preview.example.com"`). When unset (or
  fully malformed) the functions fall back to the production app origins plus
  localhost dev ports and log a warning.

## Tests

```bash
deno test --lock=supabase/functions/deno.lock --frozen --allow-env supabase/functions/api/tests/
```

Remote imports name an exact version, because each deploy resolves them again.
`supabase/functions/deno.lock` holds their checksums for CI; it sits above the
functions so that it is not bundled with them. After changing an import, run
the command above with `--frozen=false` and commit the lockfile.

To compare a deployed gateway with this checkout's contract, see "Check the
deployed API contract" in `docs/deploy-runbook.md`.

## Future live contract testing

Once the gateway is deployed in an environment with test credentials, run
Schemathesis against the live OpenAPI endpoint:

```bash
schemathesis run "$SUPABASE_FUNCTIONS_URL/api/v1/openapi.json" \
  --base-url "$SUPABASE_FUNCTIONS_URL/api/v1" \
  --header "Authorization: Bearer $RQ_API_KEY"
```
