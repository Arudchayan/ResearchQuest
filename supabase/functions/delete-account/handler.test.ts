import { strict as assert } from "node:assert";
import { createDeleteAccountHandler, type DeleteAccountDependencies } from "./handler.ts";
import { _resetRateLimits } from "../_shared/rateLimit.ts";

const user = { id: "account-a", email: "fixture@example.invalid" };
const valid = { confirmation: "DELETE", password: "synthetic-only" };

function fixture(override: Partial<DeleteAccountDependencies> = {}) {
  _resetRateLimits();
  const deleted: string[] = [];
  const audited: string[] = [];
  const verified: string[] = [];
  const handle = createDeleteAccountHandler({
    enabled: true,
    cors: () => ({}),
    getUser: (token) => Promise.resolve(token === "fixture-jwt" ? user : null),
    reauthenticate: (email, password) => {
      verified.push(email);
      return Promise.resolve(password === valid.password ? user.id : null);
    },
    deleteUser: (id) => { deleted.push(id); return Promise.resolve(true); },
    audit: (outcome) => { audited.push(outcome); },
    sharedLimits: () => Promise.resolve(null),
    ...override,
  });
  return {
    deleted, audited, verified,
    run(body: unknown = valid, token: string | null = "fixture-jwt") {
      return handle(new Request("https://fixture.invalid/delete-account", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: JSON.stringify(body),
      }));
    },
  };
}

Deno.test("valid password and typed consent delete only the verified session owner", async () => {
  const f = fixture();
  const response = await f.run();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { deleted: true });
  assert.deepEqual(f.verified, [user.email]);
  assert.deepEqual(f.deleted, [user.id]);
  assert.deepEqual(f.audited, ["deleted"]);
});

Deno.test("missing, invalid, and API-key credentials never reach password verification", async () => {
  const f = fixture();
  for (const token of [null, "invalid", "rq_synthetic"]) {
    assert.equal((await f.run(valid, token)).status, 401);
  }
  assert.deepEqual(f.verified, []);
  assert.deepEqual(f.deleted, []);
});

Deno.test("rejects wrong confirmation and a caller-supplied deletion target", async () => {
  const f = fixture();
  assert.equal((await f.run({ ...valid, confirmation: "delete" })).status, 400);
  assert.equal((await f.run({ ...valid, userId: "account-b" })).status, 400);
  assert.deepEqual(f.verified, []);
  assert.deepEqual(f.deleted, []);
});

Deno.test("re-authentication failure or a different identity cannot authorize deletion", async () => {
  const f = fixture();
  assert.equal((await f.run({ ...valid, password: "wrong-synthetic" })).status, 403);
  assert.deepEqual(f.deleted, []);
  const other = fixture({ reauthenticate: () => Promise.resolve("account-b") });
  assert.equal((await other.run()).status, 403);
  assert.deepEqual(other.deleted, []);
});

Deno.test("the fourth attempt is rate-limited before re-authentication", async () => {
  const f = fixture();
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal((await f.run({ ...valid, password: "wrong-synthetic" })).status, 403);
  }
  const response = await f.run();
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "60");
  assert.equal(f.verified.length, 3);
  assert.deepEqual(f.deleted, []);
});

Deno.test("disabled deployments and admin failures never report deletion success", async () => {
  const disabled = fixture({ enabled: false });
  assert.equal((await disabled.run()).status, 404);
  assert.deepEqual(disabled.deleted, []);
  const failed = fixture({ deleteUser: () => Promise.resolve(false) });
  const response = await failed.run();
  assert.equal(response.status, 500);
  assert.deepEqual(failed.audited, ["failed"]);
  assert.equal(JSON.stringify(await response.json()).includes(user.email), false);
});
