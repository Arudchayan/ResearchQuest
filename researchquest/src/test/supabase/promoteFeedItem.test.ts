import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PG17_AVAILABLE, startReplica, USER_A, USER_B, type Replica } from "./pg17ReplicaHarness";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const sqlFile = (file: string) => readFileSync(path.join(repoRoot, "supabase", file), "utf8");
const ITEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_ITEM = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type Outcome = {
  outcome: "promoted" | "already_promoted" | "not_found";
  entity?: { id: string; title: string; user_id: string };
  item?: { status: string; payload: { promotion?: { target: string; entity_id: string } } };
};

describe.skipIf(!PG17_AVAILABLE)("promote_feed_item (disposable PostgreSQL 17)", () => {
  let replica: Replica;
  const call = (user: string, item: string, target: string, row: object, role = "service_role"): Outcome =>
    JSON.parse(replica.exec(`
      SET ROLE ${role};
      SELECT public.promote_feed_item('${user}', '${item}', '${target}', '${JSON.stringify(row)}'::jsonb)::text;
      RESET ROLE;
    `).split("\n").find((line) => line.startsWith("{")) ?? "null") as Outcome;
  const count = (table: string) => Number(replica.exec(`SELECT count(*) FROM public.${table}`).trim());
  const itemStatus = (id = ITEM) => replica.exec(`SELECT status FROM public.feed_items WHERE id = '${id}'`).trim();
  const reseed = () => {
    replica.exec(`
      DELETE FROM public.tasks; DELETE FROM public.notes; DELETE FROM public.feed_items;
      INSERT INTO public.feed_items (id, user_id, type, title) VALUES
        ('${ITEM}', '${USER_A}', 'paper', 'Lead'),
        ('${OTHER_ITEM}', '${USER_B}', 'paper', 'Other lead');
    `);
  };

  beforeAll(() => {
    replica = startReplica({ through: "1765700000" });
    // The shared replica's feed_items is a stub; use the real definition.
    replica.exec(`
      DROP TABLE public.feed_items;
      ${sqlFile("tables/feed_items.sql")}
      ALTER TABLE public.feed_items ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS category text;
      ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
      INSERT INTO auth.users (id) VALUES ('${USER_A}'), ('${USER_B}') ON CONFLICT DO NOTHING;
    `);
    replica.exec(sqlFile("migrations/1796914100_promote_feed_item_transaction.sql"));
  }, 30_000);

  afterAll(() => replica?.stop());

  it("creates one destination and confirms the item in the same call", () => {
    reseed();
    const result = call(USER_A, ITEM, "task", { title: "Promoted", category: "Feeds", user_id: USER_B });
    expect(result.outcome).toBe("promoted");
    // The destination always belongs to the item's owner.
    expect(result.entity).toMatchObject({ title: "Promoted", user_id: USER_A });
    expect(result.item?.status).toBe("promoted");
    expect(result.item?.payload.promotion).toMatchObject({ target: "task", entity_id: result.entity?.id });
    expect(count("tasks")).toBe(1);
    expect(itemStatus()).toBe("promoted");
  });

  it("reports a repeat as already promoted without a second destination", () => {
    reseed();
    call(USER_A, ITEM, "note", { title: "Once", markdown_body: "# Once" });
    expect(call(USER_A, ITEM, "note", { title: "Twice", markdown_body: "# Twice" }).outcome).toBe("already_promoted");
    expect(count("notes")).toBe(1);
  });

  it("rolls everything back when the final status write fails, so a retry creates exactly one destination", () => {
    reseed();
    replica.exec(`
      CREATE FUNCTION public.fail_promotion() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'simulated failure after entity creation'; END $$;
      CREATE TRIGGER fail_promotion BEFORE UPDATE ON public.feed_items
        FOR EACH ROW WHEN (NEW.status = 'promoted') EXECUTE FUNCTION public.fail_promotion();
    `);
    expect(() => call(USER_A, ITEM, "task", { title: "Doomed" })).toThrow(/simulated failure/);
    expect(count("tasks")).toBe(0);
    expect(itemStatus()).toBe("new");

    replica.exec("DROP TRIGGER fail_promotion ON public.feed_items");
    const retry = call(USER_A, ITEM, "task", { title: "Doomed" });
    expect(retry.outcome).toBe("promoted");
    expect(count("tasks")).toBe(1);
    expect(itemStatus()).toBe("promoted");
  });

  it("rolls back a rejected destination row and leaves the item untouched", () => {
    reseed();
    expect(() => call(USER_A, ITEM, "task", { title: "Bad", no_such_column: 1 })).toThrow(/no_such_column/);
    expect(() => call(USER_A, ITEM, "task", { title: null })).toThrow(/null value/);
    expect(() => call(USER_A, ITEM, "widget", { title: "x" })).toThrow(/Unknown promotion target/);
    expect(count("tasks")).toBe(0);
    expect(itemStatus()).toBe("new");
  });

  it("does not see or promote another account's item", () => {
    reseed();
    expect(call(USER_A, OTHER_ITEM, "task", { title: "Steal" }).outcome).toBe("not_found");
    expect(call(USER_A, "cccccccc-cccc-4ccc-8ccc-cccccccccccc", "task", { title: "Ghost" }).outcome).toBe("not_found");
    expect(count("tasks")).toBe(0);
    expect(itemStatus(OTHER_ITEM)).toBe("new");
  });

  it("is invoker-rights with an empty search_path and executable only by service_role", () => {
    const meta = replica.exec(`
      SELECT prosecdef, array_to_string(proconfig, ',') FROM pg_proc WHERE proname = 'promote_feed_item'
    `).trim();
    expect(meta).toBe('f|search_path=""');
    for (const role of ["anon", "authenticated"]) {
      expect(() => call(USER_A, ITEM, "task", { title: "x" }, role)).toThrow(/permission denied/);
    }
    expect(replica.exec(`SELECT has_function_privilege('public', 'public.promote_feed_item(uuid,uuid,text,jsonb)', 'EXECUTE')`).trim()).toBe("f");
    expect(replica.exec(`SELECT has_function_privilege('service_role', 'public.promote_feed_item(uuid,uuid,text,jsonb)', 'EXECUTE')`).trim()).toBe("t");
  });
});
