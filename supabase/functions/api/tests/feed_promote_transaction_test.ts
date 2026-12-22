import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type { AuthContext } from "../_shared/auth.ts";
import { handleFeedRoute } from "../_shared/feedRoutes.ts";

const USER_ID = "00000000-0000-4000-8000-000000000001";
const ITEM_ID = "00000000-0000-4000-8000-000000000002";
const ENTITY_ID = "00000000-0000-4000-8000-000000000003";

const itemRow = {
  id: ITEM_ID,
  user_id: USER_ID,
  source_id: null,
  type: "paper",
  title: "A lead",
  summary: "Summary",
  url: "https://example.com/lead",
  payload: {},
  status: "new",
  external_id: null,
  published_at: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function makeCtx(rpcResult: { data?: unknown; error?: unknown }) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const writes: string[] = [];
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: () => Promise.resolve({ data: itemRow, error: null }),
    insert: () => Promise.resolve({ error: null }),
    update: () => {
      writes.push("update");
      return query;
    },
  };
  const ctx = {
    userId: USER_ID,
    apiKeyId: null,
    scopes: ["feeds:write", "tasks:write", "papers:write", "notes:write"],
    authMode: "jwt",
    supabaseAdmin: {
      from: () => query,
      rpc: (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        return Promise.resolve({ data: rpcResult.data ?? null, error: rpcResult.error ?? null });
      },
    },
  } as unknown as AuthContext;
  return { ctx, calls, writes };
}

const promote = (ctx: AuthContext) =>
  handleFeedRoute(
    ctx,
    new Request(`https://x.test/v1/feed-items/${ITEM_ID}/promote`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target: "task" }),
    }),
    `/feed-items/${ITEM_ID}/promote`,
    {},
  );

Deno.test("promote: one RPC creates the destination and confirms the item, with no separate writes", async () => {
  const { ctx, calls, writes } = makeCtx({
    data: {
      outcome: "promoted",
      entity: { id: ENTITY_ID, title: "A lead" },
      item: { ...itemRow, status: "promoted", payload: { promotion: { target: "task", entity_id: ENTITY_ID } }, secret: "x" },
    },
  });
  const response = await promote(ctx);
  strictEqual(response?.status, 201);
  const body = await response!.json();
  strictEqual(body.entity.id, ENTITY_ID);
  strictEqual(body.item.status, "promoted");
  strictEqual("secret" in body.item, false);
  strictEqual(calls.length, 1);
  strictEqual(calls[0].name, "promote_feed_item");
  deepStrictEqual(
    { user: calls[0].args.p_user_id, item: calls[0].args.p_item_id, target: calls[0].args.p_target },
    { user: USER_ID, item: ITEM_ID, target: "task" },
  );
  strictEqual(writes.length, 0);
});

Deno.test("promote: a failed transaction is a 500 and nothing else is written", async () => {
  const { ctx, writes } = makeCtx({ error: { message: "boom" } });
  const response = await promote(ctx);
  strictEqual(response?.status, 500);
  strictEqual((await response!.json()).error.code, "INTERNAL_ERROR");
  strictEqual(writes.length, 0);
});

Deno.test("promote: lost race and vanished item keep their 409 and 404 shapes", async () => {
  const lost = await promote(makeCtx({ data: { outcome: "already_promoted" } }).ctx);
  strictEqual(lost?.status, 409);
  const gone = await promote(makeCtx({ data: { outcome: "not_found" } }).ctx);
  strictEqual(gone?.status, 404);
});
