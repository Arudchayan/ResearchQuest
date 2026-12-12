import { spawn, type ChildProcess } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PG17_AVAILABLE, startReplica, USER_A, USER_B, type Replica } from "./pg17ReplicaHarness";

const gatewayBinary = process.env.RQ_FIXTURE_POSTGREST;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const original = "a0000000-0000-4000-8000-000000000001";
const replacement = "a0000000-0000-4000-8000-000000000999";
const topic = "b0000000-0000-4000-8000-000000000001";
const links = ["topic_notes", "topic_papers", "topic_ideas"];
const tables = ["notes", "papers", "ideas", "tasks", "topics", "topic_quests", ...links];

type Backup = {
  ownerId: string;
  user: { id: string; username: string };
  rows: Record<string, { id: string; user_id: string; title?: string; note_id?: string }[]>;
};

async function loopbackPort() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const addr = listener.address();
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  if (!addr || typeof addr === "string") throw new Error("No fixture port");
  return addr.port;
}

async function until(accept: () => boolean | Promise<boolean>, failure: () => string) {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    if (await accept()) return;
    await delay(25);
  }
  throw new Error(failure());
}

describe.skipIf(!PG17_AVAILABLE || !gatewayBinary)("ordinary backup with native PostgreSQL and PostgREST", () => {
  const jwtSecret = randomBytes(32).toString("hex");
  let db: Replica | undefined;
  let gateway: ChildProcess | undefined;
  let origin: string;
  let gatewayLog = "";
  const replica = () => {
    if (!db) throw new Error("Fixture PostgreSQL was not initialized");
    return db;
  };
  const tokenFor = (sub: string) => {
    const encode = (value: Record<string, string | number>) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const content = [
      encode({ alg: "HS256", typ: "JWT" }),
      encode({ sub, role: "authenticated", exp: Math.floor(Date.now() / 1_000) + 60 }),
    ].join(".");
    return `${content}.${createHmac("sha256", jwtSecret).update(content).digest("base64url")}`;
  };
  const request = (uid?: string) => fetch(`${origin}/rpc/research_backup_snapshot`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(uid ? { authorization: `Bearer ${tokenFor(uid)}` } : {}),
    },
    body: "{}",
    signal: AbortSignal.timeout(12_000),
  });
  const unpack = async (response: Response): Promise<Backup> => {
    if (!response.ok) throw new Error(`Snapshot HTTP ${response.status}: ${await response.text()}`);
    return await response.json() as Backup;
  };

  beforeAll(async () => {
    if (!gatewayBinary) throw new Error("RQ_FIXTURE_POSTGREST must point to a local PostgREST binary");
    const pgPort = await loopbackPort();
    const password = randomBytes(24).toString("hex");
    db = startReplica({ tcpPort: pgPort });
    const httpPort = await loopbackPort();
    for (const table of links) {
      db.exec(await readFile(path.join(root, `supabase/tables/${table}.sql`), "utf8"));
      db.exec(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
    }
    for (const table of tables) {
      db.exec(`CREATE POLICY backup_fixture_owner_read ON public.${table}
        FOR SELECT TO authenticated USING (auth.uid() = user_id)`);
    }
    // Synthetic JWT claims are passed by the real HTTP gateway. No GoTrue or live account is involved.
    db.exec(`
      CREATE ROLE rq_fixture_gateway LOGIN NOINHERIT PASSWORD '${password}';
      GRANT anon, authenticated TO rq_fixture_gateway;
      CREATE OR REPLACE FUNCTION auth.uid()
      RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $fn$
        SELECT (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
      $fn$;
      INSERT INTO public.user_profiles (id, username) VALUES ('${USER_A}', 'Fixture A'), ('${USER_B}', 'Fixture B')
      ON CONFLICT (id) DO UPDATE SET username = excluded.username;
      INSERT INTO public.notes (id, user_id, title)
      SELECT ('a0000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid, '${USER_A}', 'Fixture ' || i
      FROM generate_series(1,501) AS i;
      INSERT INTO public.notes (user_id, title) VALUES ('${USER_B}', 'Fixture B note');
      INSERT INTO public.topics (id, user_id, name) VALUES ('${topic}', '${USER_A}', 'Fixture A topic');
      INSERT INTO public.topic_notes (user_id, topic_id, note_id) VALUES ('${USER_A}', '${topic}', '${original}');
    `);
    db.exec(await readFile(path.join(root, "supabase/migrations/1797063400_research_backup_snapshot.sql"), "utf8"));
    origin = `http://127.0.0.1:${httpPort}`;
    gateway = spawn(gatewayBinary, [], {
      env: {
        PATH: process.env.PATH,
        PGRST_DB_URI: `postgres://rq_fixture_gateway:${password}@127.0.0.1:${pgPort}/postgres`,
        PGRST_DB_SCHEMAS: "public",
        PGRST_DB_ANON_ROLE: "anon",
        PGRST_JWT_SECRET: jwtSecret,
        PGRST_SERVER_HOST: "127.0.0.1",
        PGRST_SERVER_PORT: String(httpPort),
        PGRST_DB_MAX_ROWS: "500",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    gateway.on("error", (error) => { gatewayLog += error.message; });
    gateway.stderr?.on("data", (chunk: Buffer) => { gatewayLog += chunk.toString(); });
    gateway.stdout?.on("data", (chunk: Buffer) => { gatewayLog += chunk.toString(); });
    await until(async () => {
      try { return (await fetch(origin, { signal: AbortSignal.timeout(500) })).ok; } catch { return false; }
    }, () => `Fixture PostgREST did not become ready: ${gatewayLog.replaceAll(password, "[redacted]").replaceAll(jwtSecret, "[redacted]")}`);
  }, 30_000);

  afterAll(() => {
    gateway?.kill();
    db?.stop();
  });

  it("returns complete isolated backups through JWT-backed PostgREST, including 501 rows", async () => {
    const [a, b, anon] = await Promise.all([request(USER_A).then(unpack), request(USER_B).then(unpack), request()]);
    expect(a.ownerId).toBe(USER_A);
    expect(a.user).toMatchObject({ id: USER_A, username: "Fixture A" });
    expect(Object.keys(a.rows).sort()).toEqual(
      ["notes", "papers", "ideas", "tasks", "topics", "topicNotes", "topicPapers", "topicIdeas", "topicQuests"].sort(),
    );
    expect(a.rows.notes).toHaveLength(501);
    expect(Object.values(a.rows).flat().every(row => row.user_id === USER_A)).toBe(true);
    expect(b.ownerId).toBe(USER_B);
    expect(b.user).toMatchObject({ id: USER_B, username: "Fixture B" });
    expect(b.rows.notes).toMatchObject([{ user_id: USER_B, title: "Fixture B note" }]);
    expect(b.rows.topicNotes).toEqual([]);
    expect([401, 403]).toContain(anon.status);
    expect(await anon.json()).toMatchObject({ code: "42501" });
  }, 15_000);

  it("does not mix versions while a replacement commits during an HTTP export", async () => {
    const [before, otherBefore] = await Promise.all([request(USER_A).then(unpack), request(USER_B).then(unpack)]);
    const writer = replica().openSession();
    let stdout = "", stderr = "";
    writer.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    writer.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    writer.on("error", error => { stderr += error.message; });
    let overlap: Promise<Backup> | undefined;
    try {
      writer.stdin?.write(`
        BEGIN;
        LOCK TABLE public.topic_notes IN ACCESS EXCLUSIVE MODE;
        DELETE FROM public.notes WHERE id = '${original}';
        INSERT INTO public.notes (id, user_id, title) VALUES ('${replacement}', '${USER_A}', 'Replacement');
        INSERT INTO public.topic_notes (user_id, topic_id, note_id) VALUES ('${USER_A}', '${topic}', '${replacement}');
        \\echo writer_ready
      `);
      await until(() => stdout.includes("writer_ready"), () => `Fixture writer did not stage the replacement: ${stderr}`);
      overlap = request(USER_A).then(unpack);
      // Attach the rejection handler now; the request can fail while lock polling is in progress.
      void overlap.catch(() => {});
      await until(() => replica().exec(`
        SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE usename = 'rq_fixture_gateway'
            AND wait_event_type = 'Lock'
            AND query LIKE '%research_backup_snapshot%'
        )
      `).trim() === "t", () => "No snapshot request blocked behind the synthetic writer");
      const writerExit = once(writer, "exit");
      writer.stdin?.end("COMMIT;\n");
      if ((await writerExit)[0] !== 0) throw new Error(`Fixture writer failed: ${stderr}`);

      const concurrent = await overlap;
      const [after, otherAfter] = await Promise.all([request(USER_A).then(unpack), request(USER_B).then(unpack)]);
      expect(otherAfter).toEqual(otherBefore);
      expect(before.rows.topicNotes).toMatchObject([{ note_id: original }]);
      expect(after.rows.topicNotes).toMatchObject([{ note_id: replacement }]);
      expect(after.rows.notes).toHaveLength(before.rows.notes.length);
      const ids = (snapshot: Backup) => ({
        notes: snapshot.rows.notes.map(row => row.id),
        links: snapshot.rows.topicNotes.map(row => row.note_id),
      });
      expect([ids(before), ids(after)]).toContainEqual(ids(concurrent));
      expect(concurrent.rows.topicNotes.every(link => concurrent.rows.notes.some(note => note.id === link.note_id))).toBe(true);
    } finally {
      writer.kill();
      await overlap?.catch(() => {});
    }
  }, 30_000);
});
