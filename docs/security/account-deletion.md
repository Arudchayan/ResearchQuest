# Self-service account deletion

The edge function and UI are off unless the corresponding server-side
`ENABLE_ACCOUNT_DELETION=true` and build-time
`VITE_ENABLE_ACCOUNT_DELETION=true` flags are set. Validate first on an isolated
preview project. Do not enable this on production as part of preview QA.

The function validates the caller's access token, derives the account ID and email
from Supabase Auth, requires the current password and the exact phrase `DELETE`,
and hard-deletes only that account. The service-role credential is server-only.
Its event log records only a fixed outcome, not passwords, tokens, email, or IDs.
The rate limit is per account and per Edge isolate; Supabase Auth also applies its
own sign-in limits. Keep the platform JWT check enabled.

The IndexedDB purge and a marker for the deleted account commit in one
transaction. The marker stores only a SHA-256 digest of the account ID so a
late write from another tab cannot restore its cached research. It survives
ordinary cache clearing and is removed if the browser clears site data. The
optional cross-tab notification also discards matching in-memory cache entries
and clears the active library lists, selections, and pagination. Before
publishing a first or older library page from the network, the browser checks
the same durable marker. This covers a pending library read in a tab that
misses the notification when IndexedDB is available; it does not substitute
for checking the authenticated session in a disposable preview.

Supabase Auth deletion cascades through the account-owned database tables. The
app currently has no attachment storage feature. Before adding an attachment
bucket (or using this against a project with stored objects), add an owner-scoped
object cleanup and verify it against the storage API; user deletion can fail if
they still own objects. Existing downloaded backup files are not removed.

## Verification before enabling

1. Prepare two synthetic accounts in an isolated Supabase project, never a real
   account. Seed every deployed owner table, including API keys, feeds, topic
   junctions and quest progress. Use the shipped schema, not only the local
   PostgreSQL replica's subset.
2. Sign in to both, and pre-populate local lists and a persisted Focus run for
   the first. In the danger zone verify backup entry, focus trap, initial Cancel
   focus, wrong-password handling, and that only a correct password plus
   `DELETE` permits continuation.
3. Delete the first account. Verify that sign-in fails, its previous browser
   session cannot regain access, its rows no longer exist, the second account
   is unchanged, and the first browser has no matching IndexedDB lists or
   persisted workspace state on reload. Check a second tab for stale UI data.
   If the browser denies local storage cleanup, clear that site's browser data.
4. Retry with a previously valid token and confirm the feature does not attempt
   another deletion. Separately confirm that a signed-out demo resets only
   local demo data and never calls the edge function.
