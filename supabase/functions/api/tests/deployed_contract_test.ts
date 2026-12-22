import {
  deepStrictEqual as assertEquals,
  throws as assertThrows,
} from "node:assert/strict";
import { getOpenApiDocument } from "../_shared/openapi.ts";
import { diffContracts } from "../contract_diff.ts";

// deno-lint-ignore no-explicit-any
type Document = any;

const release = () => getOpenApiDocument("https://release.invalid") as Document;

/** A document as an older deployment would serve it, changed by `edit`. */
function deployed(edit: (document: Document) => void = () => {}): Document {
  const document = structuredClone(
    getOpenApiDocument("https://staging.example/functions/v1/api/v1"),
  );
  edit(document);
  return document;
}

/** Same document with every object's keys in the opposite order. */
function reversed(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reversed);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).reverse().map(([key, entry]) => [key, reversed(entry)]),
  );
}

Deno.test("server URLs, key order, prose and version are ignored", () => {
  const other = deployed((document) => {
    document.info.version = "0.9.0";
    document.paths["/notes"].get.summary = "Reworded";
    document.components.schemas.Error.required.reverse();
    document.components.schemas.Paper.properties.status.enum.reverse();
    document.paths["/notes"].get.parameters.reverse();
  });
  assertEquals(diffContracts(release(), reversed(other)), []);
});

Deno.test("an older deployment is reported by method and path", () => {
  const older = deployed((document) => {
    delete document.paths["/topics/{id}/detach"];
    delete document.paths["/notes/{id}"].patch.responses["412"];
    document.paths["/keys"].get.operationId = "getKeys";
    document.paths["/legacy"] = { post: { operationId: "legacy", responses: {} } };
  });
  assertEquals(diffContracts(release(), older), [
    "changed: GET /keys at operationId",
    "changed: PATCH /notes/{id} at responses > 412",
    "not in release: POST /legacy",
    "missing from deployment: POST /topics/{id}/detach",
  ]);
});

Deno.test("a schema change is reported on the operations that use it", () => {
  const older = deployed((document) => {
    // A field whose name matches a prose keyword must still count.
    delete document.components.schemas.TopicInput.properties.description;
  });
  const at = "requestBody > content > application/json > schema";
  assertEquals(diffContracts(release(), older), [
    `changed: PATCH /topics/{id} at ${at} > properties > description`,
    `changed: POST /topics at ${at} > properties > description`,
    `changed: POST /topics:batchCreate at ${at} > oneOf[0] > items > properties > description; ` +
    `${at} > oneOf[1] > properties > data > items > properties > description; ` +
    `${at} > oneOf[1] > properties > items > items > properties > description`,
  ]);
});

Deno.test("a response that is not an OpenAPI document is an error, not a match", () => {
  assertThrows(() => diffContracts(release(), { error: { code: "NOT_FOUND" } }), /no paths/);
  assertThrows(() => diffContracts(release(), null), /no paths/);
});
