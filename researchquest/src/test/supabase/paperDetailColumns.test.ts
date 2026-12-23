/** The paper detail columns' CHECK constraints against real PostgreSQL. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PG17_AVAILABLE, USER_A, startReplica, type Replica } from "./pg17ReplicaHarness";

const migration = readFileSync(
  path.resolve(process.cwd(), "../supabase/migrations/1796914960_paper_locators_position_links.sql"),
  "utf8",
);

describe.skipIf(!PG17_AVAILABLE)("paper detail columns", () => {
  let replica: Replica;
  beforeAll(() => {
    replica = startReplica();
    replica.exec(migration);
    replica.exec(migration);
  }, 120_000);
  afterAll(() => replica?.stop());

  const insert = (column: string, value: string) =>
    replica.exec(`INSERT INTO papers (user_id, title, ${column}) VALUES ('${USER_A}', 't', ${value})`);

  it.each([
    ["volume", "'12'"],
    ["citation_key", "'alpha2020'"],
    ["reading_position", "'14 of 32'"],
    ["reading_position", "'100%'"],
    ["captured_from", "'datacite'"],
    ["access_links", `'[{"label":"Repo","url":"HTTPS://example.org"}]'`],
    ["access_links", "'[]'"],
  ])("accepts %s = %s", (column, value) => {
    expect(() => insert(column, value)).not.toThrow();
  });

  it.each([
    ["pages", "repeat('1', 51)"],
    ["citation_key", "'two words'"],
    ["citation_key", "'a{b'"],
    ["reading_position", "'101%'"],
    ["captured_from", "'guess'"],
    ["access_links", "'{}'"],
    ["access_links", "'1'"],
    ["access_links", "'[1]'"],
    ["access_links", `'[[{"label":"a","url":"https://a.example"}]]'`],
    ["access_links", `'[{"label":"a","url":"javascript:alert(1)"}]'`],
    ["access_links", `'[{"url":"https://a.example"}]'`],
    ["access_links", `'[{"label":"a","url":5}]'`],
    ["access_links", `(SELECT jsonb_agg(jsonb_build_object('label','a','url','https://a.example')) FROM generate_series(1,11))`],
  ])("refuses %s = %s", (column, value) => {
    expect(() => insert(column, value)).toThrow(/check constraint/);
  });
});
