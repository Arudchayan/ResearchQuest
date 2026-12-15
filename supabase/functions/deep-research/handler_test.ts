import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import {
  assertError,
  fixture,
  testRequestBoundary,
} from "../_shared/edge-paper-test-fixtures.ts";
import { handleDeepResearch } from "./handler.ts";

const paper = {
  paperId: "fixture-paper-id",
  title: "Retrieval methods",
  abstract: "a".repeat(450),
  year: 2024,
  citationCount: 17,
  authors: ["One", "Two", "Three", "Four"].map((name) => ({ name })),
  fieldsOfStudy: ["Computer Science"],
  externalIds: null,
};
const papersResponse = () => Response.json({ data: [paper] });

testRequestBoundary("deep-research", handleDeepResearch, 10, {
  query: "fixture",
}, () => Response.json({ data: [] }));

Deno.test("deep-research: blank, non-string, and oversized queries stop before transport", async () => {
  const f = fixture(handleDeepResearch);
  for (const query of ["  ", 42, "q".repeat(2001)]) {
    await assertError(await f.send({ query }), 400, "INVALID_REQUEST");
  }
  strictEqual(f.calls.length, 0);
});

Deno.test("deep-research: trims search input and bounds the returned metadata", async () => {
  const f = fixture(handleDeepResearch, papersResponse);
  const result = await f.send({ query: "  retrieval & synthesis " });
  strictEqual(result.status, 200);
  strictEqual(f.calls.length, 1);
  strictEqual(f.calls[0].origin, "https://api.semanticscholar.org");
  strictEqual(f.calls[0].searchParams.get("query"), "retrieval & synthesis");
  const { data } = await result.json();
  strictEqual(data.query, "retrieval & synthesis");
  match(data.summary, /Retrieval methods/);
  deepStrictEqual(data.papers, [{
    title: paper.title,
    year: paper.year,
    citationCount: paper.citationCount,
    authors: ["One", "Two", "Three"],
    abstract: "a".repeat(400),
  }]);
  ok(data.suggestedKeywords.length > 0);
});

Deno.test("deep-research: provider 503 currently returns the empty metadata fallback", async () => {
  const f = fixture(
    handleDeepResearch,
    () => new Response(null, { status: 503 }),
  );
  const result = await f.send({ query: "fixture" });
  strictEqual(result.status, 200);
  deepStrictEqual((await result.json()).data.papers, []);
  strictEqual(f.calls.length, 1);
});

Deno.test("deep-research: malformed provider JSON and simulated abort use the error envelope", async () => {
  const invalid = fixture(handleDeepResearch, () => new Response("not JSON"));
  const aborted = fixture(handleDeepResearch, () => {
    throw new DOMException("Fixture transport aborted", "AbortError");
  });
  await assertError(
    await invalid.send({ query: "fixture" }),
    500,
    "FUNCTION_ERROR",
  );
  await assertError(
    await aborted.send({ query: "fixture" }),
    500,
    "FUNCTION_ERROR",
  );
  strictEqual(invalid.calls.length, 1);
  strictEqual(aborted.calls.length, 1);
});

Deno.test("deep-research: usable synthesis response supplies summary and keywords", async () => {
  const f = fixture(
    handleDeepResearch,
    (url) =>
      url.hostname === "api.semanticscholar.org"
        ? papersResponse()
        : Response.json({
          choices: [{
            message: {
              content: JSON.stringify({
                summary: "A synthetic synthesis",
                keywords: ["fixture-keyword"],
              }),
            },
          }],
        }),
    { OPENAI_API_KEY: "fixture-only" },
  );
  const result = await f.send({ query: "fixture" });
  strictEqual(result.status, 200);
  const { data } = await result.json();
  strictEqual(data.summary, "A synthetic synthesis");
  deepStrictEqual(data.suggestedKeywords, ["fixture-keyword"]);
  deepStrictEqual(f.calls.map((url) => url.hostname), [
    "api.semanticscholar.org",
    "api.openai.com",
  ]);
});

Deno.test("deep-research: unusable synthesis JSON falls back to returned papers", async () => {
  const f = fixture(
    handleDeepResearch,
    (url) =>
      url.hostname === "api.semanticscholar.org"
        ? papersResponse()
        : Response.json({ choices: [{ message: { content: "not JSON" } }] }),
    { OPENAI_API_KEY: "fixture-only" },
  );
  const result = await f.send({ query: "fixture" });
  strictEqual(result.status, 200);
  const { data } = await result.json();
  match(data.summary, /Retrieval methods/);
  strictEqual(data.papers[0].title, paper.title);
  strictEqual(f.calls.length, 2);
});

Deno.test("deep-research: over-budget synthesis keeps the paper metadata fallback", async () => {
  const f = fixture(
    handleDeepResearch,
    (url) =>
      url.hostname === "api.semanticscholar.org"
        ? papersResponse()
        : Response.json({
          choices: [{ message: { content: "x".repeat(4 * 1024 * 1024) } }],
        }),
    { OPENAI_API_KEY: "fixture-only" },
  );
  const response = await f.send({ query: "fixture" });
  strictEqual(response.status, 200);
  const { data } = await response.json();
  match(data.summary, /Retrieval methods/);
  strictEqual(data.papers[0].title, paper.title);
  strictEqual(f.calls.length, 2);
});

Deno.test("deep-research: retrieval and synthesis disable provider redirects", async () => {
  const retrievalModes: (RequestRedirect | undefined)[] = [];
  const retrieval = fixture(handleDeepResearch, (_url, options) => {
    retrievalModes.push(options?.redirect);
    throw new TypeError("Fixture provider redirect rejected");
  });
  await assertError(
    await retrieval.send({ query: "fixture" }),
    500,
    "FUNCTION_ERROR",
  );
  deepStrictEqual(retrievalModes, ["error"]);
  strictEqual(retrieval.calls.length, 1);

  const modes: (RequestRedirect | undefined)[] = [];
  const synthesis = fixture(handleDeepResearch, (url, options) => {
    modes.push(options?.redirect);
    if (url.hostname === "api.semanticscholar.org") return papersResponse();
    throw new TypeError("Fixture provider redirect rejected");
  }, { OPENAI_API_KEY: "fixture-only" });
  const response = await synthesis.send({ query: "fixture" });
  strictEqual(response.status, 200);
  strictEqual((await response.json()).data.papers[0].title, paper.title);
  deepStrictEqual(modes, ["error", "error"]);
  strictEqual(synthesis.calls.length, 2);
});
