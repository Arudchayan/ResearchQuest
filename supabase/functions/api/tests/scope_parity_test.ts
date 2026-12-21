/**
 * Checks the scopes published by GET /explore against what the dispatcher
 * enforces, using synthetic API keys and an in-memory database.
 *
 * Curated operations: the list of every searchable resource, and one write
 * (createNotes) whose row exists only in that database.
 */
import { deepStrictEqual as assertEquals } from "node:assert/strict";
import {
  type ExploreEndpointDoc,
  getAgentExploreDocument,
} from "../_shared/agentExplore.ts";
import { ALL_SCOPES } from "../_shared/http.ts";
import { callGateway, MemoryDatabase } from "./gateway_harness.ts";

const CURATED = [
  "listNotes",
  "listPapers",
  "listIdeas",
  "listTasks",
  "listTopics",
  "createNotes",
];

type Operation = Pick<
  ExploreEndpointDoc,
  "operation_id" | "method" | "path" | "required_scope" | "request"
>;

function published(): Operation[] {
  const { endpoints } = getAgentExploreDocument("https://gateway.example").data;
  return CURATED.map((id) => {
    const operation = endpoints.find((endpoint) => endpoint.operation_id === id);
    if (!operation) throw new Error(`${id} is not published by /explore`);
    return operation;
  });
}

async function attempt(operation: Operation, scopes: string[]) {
  const db = new MemoryDatabase(scopes);
  const response = await callGateway(operation.path, {
    method: operation.method,
    ...(operation.method === "GET"
      ? {}
      : { body: JSON.stringify(operation.request?.example) }),
  }, db.answer);
  const body = await response.json();
  const written = Object.values(db.tables).flat().length;
  return { status: response.status, message: body.error?.message, written };
}

/** One line per operation whose published scope is not the enforced one. */
async function scopeMismatches(operations: Operation[]): Promise<string[]> {
  const problems: string[] = [];
  for (const operation of operations) {
    const { operation_id, required_scope: scope } = operation;
    if (!scope) {
      problems.push(`${operation_id}: no published scope`);
      continue;
    }
    const allowed = await attempt(operation, [scope]);
    if (allowed.status >= 300) {
      problems.push(
        `${operation_id}: a key with only ${scope} got ${allowed.status} (${allowed.message})`,
      );
    }
    const denied = await attempt(
      operation,
      ALL_SCOPES.filter((candidate) => candidate !== scope),
    );
    if (denied.status !== 403 || denied.written > 0) {
      problems.push(
        `${operation_id}: a key with every scope except ${scope} got ${denied.status}`,
      );
    }
  }
  return problems;
}

Deno.test("published scopes match enforcement for permitted and insufficient keys", async () => {
  assertEquals(await scopeMismatches(published()), []);
});

Deno.test("a read-only key cannot run the write, and a write-only key cannot run the list", async () => {
  const operations = new Map(published().map((entry) => [entry.operation_id, entry]));
  const readOnly = await attempt(operations.get("createNotes")!, ["notes:read"]);
  assertEquals(readOnly, {
    status: 403,
    message: "Missing required scope: notes:write",
    written: 0,
  });
  const writeOnly = await attempt(operations.get("listNotes")!, ["notes:write"]);
  assertEquals(writeOnly.status, 403);
});

Deno.test("a published scope that differs from the dispatcher fails with its operation ID", async () => {
  const drifted = published().map((operation) => {
    if (operation.operation_id === "listPapers") {
      return { ...operation, required_scope: "notes:read" };
    }
    if (operation.operation_id === "createNotes") {
      return { ...operation, required_scope: "notes:read" };
    }
    return operation;
  });
  assertEquals(await scopeMismatches(drifted), [
    "listPapers: a key with only notes:read got 403 (Missing required scope: papers:read)",
    "listPapers: a key with every scope except notes:read got 200",
    "createNotes: a key with only notes:read got 403 (Missing required scope: notes:write)",
    "createNotes: a key with every scope except notes:read got 201",
  ]);
});
