import { deepStrictEqual as assertEquals } from "node:assert/strict";
import {
  afterCursorFilter,
  decodeCursor,
  encodeCursor,
} from "../_shared/cursor.ts";
import { callGateway, MemoryDatabase, OWNER } from "./gateway_harness.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (n: number) => `2026-01-01T00:00:00.${String(n).padStart(6, "0")}+00:00`;
const note = (n: number, created: string | null, user_id = OWNER) => ({
  id: id(n),
  user_id,
  title: `Note ${n}`,
  created_at: created,
  updated_at: at(n),
});

function library() {
  const db = new MemoryDatabase();
  // 3-5 share a creation time, 8 and 9 have none, 7 belongs to someone else.
  db.tables.notes = [
    note(1, at(100)),
    note(2, at(200)),
    note(3, at(300)),
    note(4, at(300)),
    note(5, at(300)),
    note(6, at(400)),
    note(7, at(350), id(999)),
    note(8, null),
    note(9, null),
  ];
  return db;
}

async function page(db: MemoryDatabase, query: string) {
  const response = await callGateway(`/notes?${query}`, {}, db.answer);
  return { status: response.status, body: await response.json() };
}

async function traverse(
  db: MemoryDatabase,
  limit: number,
  betweenPages: (pageNumber: number) => void = () => {},
): Promise<string[]> {
  const seen: string[] = [];
  let cursor: string | null = "start";
  for (let number = 1; cursor; number += 1) {
    const { status, body } = await page(db, `limit=${limit}&cursor=${cursor}`);
    assertEquals(status, 200);
    seen.push(...body.data.map((row: { id: string }) => row.id));
    cursor = body.next_cursor;
    betweenPages(number);
  }
  return seen;
}

const EXPECTED = [6, 3, 4, 5, 2, 1, 8, 9].map(id);

Deno.test("a cursor traversal returns every owned row once for any page size", async () => {
  for (const limit of [1, 2, 3, 7, 8, 200]) {
    assertEquals(await traverse(library(), limit), EXPECTED);
  }
});

Deno.test("inserting and editing between pages neither repeats nor misses a row", async () => {
  const db = library();
  const seen = await traverse(db, 2, (number) => {
    // A new row lands ahead of the reader, and a row not reached yet is edited.
    db.tables.notes.unshift(note(100 + number, at(900 + number)));
    db.tables.notes.find((row) => row.id === id(1))!.updated_at = at(5000 + number);
  });
  assertEquals(seen, EXPECTED);
});

Deno.test("the same insertion repeats a row under offset paging, which stays as it was", async () => {
  const db = library();
  const first = await page(db, "limit=2&offset=0");
  assertEquals(first.body, { data: first.body.data });
  assertEquals(first.body.data.map((row: { id: string }) => row.id), [id(9), id(8)]);
  db.tables.notes.push(note(10, at(900)));
  const second = await page(db, "limit=2&offset=2");
  assertEquals(second.body.data[0].id, id(8));
  assertEquals(Object.keys((await page(db, "")).body), ["data"]);
});

Deno.test("a deleted cursor row does not break the traversal", async () => {
  const db = library();
  const first = await page(db, "limit=2&cursor=start");
  db.tables.notes = db.tables.notes.filter((row) => row.id !== id(3));
  const rest = await page(db, `limit=200&cursor=${first.body.next_cursor}`);
  assertEquals(rest.body.data.map((row: { id: string }) => row.id), [4, 5, 2, 1, 8, 9].map(id));
  assertEquals(rest.body.next_cursor, null);
});

Deno.test("invalid cursors are rejected before the database is queried", async () => {
  const forNotes = encodeCursor("notes", { created_at: at(1), id: id(1) });
  const db = library();
  for (
    const query of [
      "cursor=",
      "cursor=not-a-cursor",
      `cursor=${encodeCursor("papers", { created_at: at(1), id: id(1) })}`,
      `cursor=${forNotes}&offset=10`,
      "cursor=start&offset=0",
    ]
  ) {
    const { status, body } = await page(db, query);
    assertEquals([query, status, body.error.code], [query, 400, "VALIDATION_ERROR"]);
  }
  // Values that would change the filter's meaning never leave the decoder.
  for (
    const position of [
      { created_at: '2026"),user_id.not.is.null', id: id(1) },
      { created_at: null, id: 'x"),id.gt.("' },
    ]
  ) {
    assertEquals(decodeCursor("notes", encodeCursor("notes", position)), null);
  }
});

Deno.test("cursors keep microsecond precision", () => {
  const position = { created_at: "2026-01-01T00:00:00.123456+00:00", id: id(1) };
  assertEquals(decodeCursor("notes", encodeCursor("notes", position)), position);
  assertEquals(
    afterCursorFilter(position).includes("00:00:00.123456+00:00"),
    true,
  );
});
