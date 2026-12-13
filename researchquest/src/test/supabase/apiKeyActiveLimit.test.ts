import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PG17_AVAILABLE, startReplica, USER_A, USER_B, type Replica } from "./pg17ReplicaHarness";

const migration = (file: string) => readFileSync(path.resolve(process.cwd(), "../supabase/migrations", file), "utf8");

describe.skipIf(!PG17_AVAILABLE)("API key quota and owner isolation on PostgreSQL 17", () => {
  let db: Replica;
  beforeAll(() => {
    db = startReplica();
    db.exec("DROP TABLE public.api_keys, public.api_key_audit;");
    db.exec(migration("1764600000_api_keys.sql"));
    db.exec(migration("1765900000_api_key_active_limit.sql"));
  }, 20_000);
  afterAll(() => db?.stop());
  beforeEach(() => db.exec("DELETE FROM public.api_keys;"));

  const insert = (owner: string, tag: string, count = 1, expires = "NULL") => `
    INSERT INTO public.api_keys (user_id, name, key_prefix, key_hash, scopes, expires_at)
    SELECT '${owner}', '${tag}', 'rq_fixture', '${tag}' || n, ARRAY['notes:read'], ${expires}
    FROM generate_series(1, ${count}) n;`;

  it("caps each owner separately; revoked and expired rows do not consume capacity", () => {
    db.exec("SET ROLE service_role;" + insert(USER_A, "a", 10) + insert(USER_B, "b", 10));
    expect(() => db.exec("SET ROLE service_role;" + insert(USER_A, "over"))).toThrow("API key active limit reached");
    db.exec("SET ROLE service_role;" + insert(USER_A, "expired", 1, "'2000-01-01'::timestamptz"));
    db.exec("SET ROLE service_role; UPDATE public.api_keys SET revoked_at = now() WHERE key_hash = 'a1';" + insert(USER_A, "replacement"));
    expect(() => db.exec("SET ROLE service_role;" + insert(USER_A, "over"))).toThrow("API key active limit reached");
    expect(db.exec(`SELECT count(*) FROM public.api_keys WHERE user_id='${USER_B}'`).trim()).toBe("10");
  });

  it("keeps table writes gateway-only and rejects another owner's key rows", () => {
    db.exec("SET ROLE service_role;" + insert(USER_A, "a") + insert(USER_B, "b"));
    expect(db.jsonAs(USER_A, "SELECT count(*) AS total FROM public.api_keys")).toEqual({ total: 1 });
    expect(db.jsonAs(USER_A, `SELECT count(*) AS total FROM public.api_keys WHERE user_id='${USER_B}'`)).toEqual({ total: 0 });
    expect(() => db.execAs(USER_A, insert(USER_A, "client"))).toThrow(/row-level security/i);
    db.execAs(USER_A, "UPDATE public.api_keys SET revoked_at = now()");
    expect(db.exec("SELECT count(*) FROM public.api_keys WHERE revoked_at IS NOT NULL").trim()).toBe("0");
  });
});
