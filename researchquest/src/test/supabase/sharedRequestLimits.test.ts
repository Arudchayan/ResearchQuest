/** `consume_request_limit`, called with the arguments the edge functions send. */
import { spawn } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bootstrapScratch } from "../../../scripts/lib/new-environment.mjs";
import { PG_AVAILABLE, startScratch } from "../../../scripts/lib/scratch-pg.mjs";

interface Count {
  allowed: boolean;
  remaining: number;
  reset_after_seconds: number;
}

const call = (key: string, limit: number, seconds = 60) =>
  `SELECT public.consume_request_limit(p_key => '${key}', p_limit => ${limit}, p_window_seconds => ${seconds})`;

describe.skipIf(!PG_AVAILABLE)("shared request limits", () => {
  let scratch: ReturnType<typeof startScratch>;
  const asService = (sql: string) => scratch.exec(`SET ROLE service_role; ${sql}`);
  const consume = (key: string, limit: number, seconds?: number): Count =>
    JSON.parse(asService(call(key, limit, seconds)));

  beforeAll(() => {
    scratch = startScratch({ bootstrap: "platform" });
    bootstrapScratch(scratch);
  }, 60_000);
  afterAll(() => scratch?.stop());
  beforeEach(() => void scratch.exec("TRUNCATE public.request_limits"));

  it("allows the limit, then refuses until the window that the first request opened ends", () => {
    expect([1, 2, 3, 4].map(() => consume("key:a", 3))).toEqual([
      { allowed: true, remaining: 2, reset_after_seconds: 60 },
      { allowed: true, remaining: 1, reset_after_seconds: 60 },
      { allowed: true, remaining: 0, reset_after_seconds: 60 },
      { allowed: false, remaining: 0, reset_after_seconds: 60 },
    ]);
    expect(consume("key:b", 3).allowed).toBe(true);

    scratch.exec("UPDATE public.request_limits SET resets_at = now() + interval '20 seconds' WHERE key = 'key:a'");
    const refused = consume("key:a", 3);
    expect(refused.allowed).toBe(false);
    expect(refused.reset_after_seconds).toBeLessThanOrEqual(20);

    scratch.exec("UPDATE public.request_limits SET resets_at = now() WHERE key = 'key:a'");
    expect(consume("key:a", 3)).toEqual({ allowed: true, remaining: 2, reset_after_seconds: 60 });
  });

  it("never lets simultaneous requests past the limit", async () => {
    const request = () =>
      new Promise<string>((resolve, reject) => {
        const psql = spawn(path.join(scratch.binDir, "psql"), [
          "-h", scratch.socketDir, "-U", "postgres", "-d", "postgres", "-XqAt", "-c",
          `SET ROLE service_role; ${call("key:busy", 5)} FROM generate_series(1, 5)`,
        ]);
        let out = "";
        psql.stdout.on("data", (chunk) => (out += chunk));
        psql.on("error", reject);
        psql.on("close", () => resolve(out));
      });
    const answers = (await Promise.all(Array.from({ length: 6 }, request))).join("").trim().split("\n");
    expect(answers).toHaveLength(30);
    expect(answers.filter((line) => (JSON.parse(line) as Count).allowed)).toHaveLength(5);
  });

  it("clears out callers who have not come back", () => {
    scratch.exec(
      "INSERT INTO public.request_limits SELECT 'old:' || n, 1, now() - interval '1 minute' FROM generate_series(1, 25) n",
    );
    for (const key of ["key:a", "key:b", "key:c"]) consume(key, 3);
    expect(scratch.exec("SELECT string_agg(key, ',' ORDER BY key) FROM public.request_limits").trim()).toBe(
      "key:a,key:b,key:c",
    );
  });

  it.each(["anon", "authenticated"])("is out of reach for %s", (role) => {
    expect(() => scratch.exec(`SET ROLE ${role}; ${call("key:a", 3)}`)).toThrow(/permission denied/);
    expect(() => scratch.exec(`SET ROLE ${role}; SELECT * FROM public.request_limits`)).toThrow(/permission denied/);
  });

  it("rejects a limit or window that would let everyone through or lock them out", () => {
    for (const sql of [call("key:a", 0), call("key:a", 1, 0), call("key:a", 1, 86401)]) {
      expect(() => asService(sql)).toThrow(/limit must be at least 1/);
    }
  });
});
