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
    id: "S1",
    url: "https://www.semanticscholar.org/paper/fixture-paper-id",
    usedForSynthesis: true,
    title: paper.title,
    year: paper.year,
    citationCount: paper.citationCount,
    authors: ["One", "Two", "Three"],
    abstract: "a".repeat(400),
    abstractStatus: "partial",
    sourceKey: "fixture-paper-id",
    doi: null,
    venue: null,
    allAuthors: ["One", "Two", "Three", "Four"],
  }]);
  ok(data.suggestedKeywords.length > 0);
});

Deno.test("deep-research: provider 503 is reported as unavailable, not as zero results", async () => {
  const f = fixture(
    handleDeepResearch,
    () => new Response(null, { status: 503 }),
  );
  await assertError(
    await f.send({ query: "fixture" }),
    503,
    "PROVIDER_UNAVAILABLE",
  );
  strictEqual(f.calls.length, 1);
});

Deno.test("deep-research: a successful empty search reports no_results with query guidance", async () => {
  const f = fixture(handleDeepResearch, () => Response.json({ data: [] }));
  const result = await f.send({ query: "fixture" });
  strictEqual(result.status, 200);
  const { data } = await result.json();
  strictEqual(data.outcome, "no_results");
  match(data.summary, /Try rephrasing/);
  deepStrictEqual(data.papers, []);
  deepStrictEqual(data.claims, []);
});

const sixPapers = Array.from({ length: 7 }, (_, i) => ({
  ...paper,
  paperId: `paper-${i + 1}`,
  title: `Distinct method ${i + 1}`,
}));

Deno.test("deep-research: synthesis input, verified claim sources, and provenance are returned", async () => {
  let prompt = "";
  const f = fixture(
    handleDeepResearch,
    (url, options) => {
      if (url.hostname === "api.semanticscholar.org") {
        return Response.json({ data: sixPapers });
      }
      prompt = String(options?.body);
      return Response.json({
        choices: [{
          message: {
            content: JSON.stringify({
              claims: [
                { text: "Method six is used.", sources: ["S6", "S9"] },
                { text: "Unsupported statement.", sources: ["S9"] },
              ],
              keywords: ["k"],
            }),
          },
        }],
      });
    },
    { OPENAI_API_KEY: "fixture-only" },
  );
  const { data } = await (await f.send({ query: "fixture" })).json();
  match(prompt, /Distinct method 6/);
  ok(!prompt.includes("Distinct method 7"));
  deepStrictEqual(
    data.papers.map((p: { usedForSynthesis: boolean }) => p.usedForSynthesis),
    [true, true, true, true, true, true, false],
  );
  deepStrictEqual(data.claims, [
    { text: "Method six is used.", sourceIds: ["S6"], citesListedSource: true, supported: true },
    { text: "Unsupported statement.", sourceIds: [], citesListedSource: false, supported: false },
  ]);
  strictEqual(data.provenance.mode, "ai");
  strictEqual(data.provenance.synthesisProvider, "openai");
  strictEqual(data.provenance.retrievalProvider, "semantic_scholar");
  strictEqual(data.provenance.retrievedAt, data.timestamp);
});

Deno.test("deep-research: metadata fallback is labelled and cites its source set", async () => {
  const f = fixture(handleDeepResearch, () => Response.json({ data: sixPapers }));
  const { data } = await (await f.send({ query: "fixture" })).json();
  strictEqual(data.provenance.mode, "metadata");
  strictEqual(data.provenance.synthesisProvider, null);
  deepStrictEqual(data.claims[0].sourceIds, ["S1", "S2", "S3", "S4", "S5", "S6"]);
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

Deno.test("deep-research: late retrieval keeps its papers and starts no synthesis that cannot finish", async () => {
  let clock = 1_000_000;
  const calls: string[] = [];
  const response = await handleDeepResearch(
    new Request("https://edge.example/fixture", {
      method: "POST",
      headers: {
        Origin: "https://research.example",
        Authorization: "Bearer fixture",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: "fixture" }),
    }),
    {
      authenticate: () => Promise.resolve("budget-user"),
      sharedLimits: () => Promise.resolve(null),
      fetch: (input) => {
        const url = new URL(String(input));
        calls.push(url.hostname);
        if (url.hostname !== "api.semanticscholar.org") {
          throw new Error("Synthesis must not start");
        }
        clock += 21_000; // retrieval answers late, ~3s of the budget remain
        return Promise.resolve(papersResponse());
      },
      readEnv: (name) =>
        name === "ALLOWED_ORIGINS"
          ? "https://research.example"
          : name === "OPENAI_API_KEY"
          ? "fixture-only"
          : undefined,
      now: () => clock,
    },
  );
  strictEqual(response.status, 200);
  const { data } = await response.json();
  deepStrictEqual(calls, ["api.semanticscholar.org"]);
  strictEqual(data.papers.length, 1);
  strictEqual(data.provenance.mode, "metadata");
  match(data.reasoningSteps.join("\n"), /synthesis skipped/i);
});

Deno.test("deep-research: unknown citation counts are never ranked or printed as zero", async () => {
  const counted = [null, 0, 7].map((citationCount, i) => ({
    ...paper,
    paperId: `c${i}`,
    title: `Count ${citationCount}`,
    citationCount,
    abstract: null,
  }));
  const f = fixture(handleDeepResearch, () => Response.json({ data: counted }));
  const { data } = await (await f.send({ query: "fixture" })).json();
  match(data.summary, /most-cited work is "Count 7".*\(7 citations\)/);

  const unknown = fixture(
    handleDeepResearch,
    () => Response.json({ data: counted.map((p) => ({ ...p, citationCount: null })) }),
  );
  const none = (await (await unknown.send({ query: "fixture" })).json()).data;
  ok(!/most-cited|\b0 citations/i.test(none.summary));
  ok(!/most cited/i.test(none.reasoningSteps.join("\n")));
});

Deno.test("deep-research: an older caller's request reaches the provider unfiltered from the first result", async () => {
  const f = fixture(handleDeepResearch, papersResponse);
  const { data } = await (await f.send({ query: "fixture" })).json();
  strictEqual(f.calls[0].searchParams.get("year"), null);
  strictEqual(f.calls[0].searchParams.get("offset"), null);
  deepStrictEqual(data.filters, { fromYear: null, toYear: null });
  strictEqual(data.offset, 0);
  strictEqual(data.nextOffset, null);
});

Deno.test("deep-research: year bounds are sent to the provider and enforced inclusively", async () => {
  const f = fixture(handleDeepResearch, () =>
    Response.json({
      data: [2018, 2019, 2023, 2024, null].map((year, i) => ({ ...paper, paperId: `p${i}`, year })),
    }));
  const { data } = await (await f.send({ query: "fixture", fromYear: 2019, toYear: 2023 })).json();
  strictEqual(f.calls[0].searchParams.get("year"), "2019-2023");
  deepStrictEqual(data.papers.map((p: { year: number }) => p.year), [2019, 2023]);
  deepStrictEqual(data.filters, { fromYear: 2019, toYear: 2023 });
  await f.send({ query: "fixture", toYear: 2023 });
  strictEqual(f.calls[1].searchParams.get("year"), "-2023");
});

Deno.test("deep-research: an unusable year range or offset makes no provider request", async () => {
  const f = fixture(handleDeepResearch, papersResponse);
  for (
    const body of [
      { fromYear: 2023, toYear: 2019 },
      { fromYear: "2019" },
      { toYear: 19 },
      { offset: -1 },
      { offset: 993 },
      { offset: 1.5 },
    ]
  ) {
    await assertError(await f.send({ query: "fixture", ...body }), 400, "INVALID_REQUEST");
  }
  strictEqual(f.calls.length, 0);
});

Deno.test("deep-research: pages by the provider's next offset, sending no user identity", async () => {
  let sent: RequestInit | undefined;
  const f = fixture(handleDeepResearch, (_url, options) => {
    sent = options;
    return Response.json({ data: [{ ...paper, externalIds: { DOI: "10.1234/abc" } }], next: 16 });
  });
  const { data } = await (await f.send({ query: "fixture", synthesize: false, offset: 8 })).json();
  strictEqual(f.calls[0].searchParams.get("offset"), "8");
  strictEqual(data.nextOffset, 16);
  strictEqual(data.papers[0].doi, "10.1234/abc");
  deepStrictEqual(
    [...f.calls[0].searchParams.keys()].sort(),
    ["fields", "limit", "offset", "query"],
  );
  deepStrictEqual(Object.keys(sent?.headers ?? {}).sort(), ["Accept", "User-Agent"]);
});

const selected = {
  query: "fixture",
  sources: [{ id: "S1", title: "Retrieval methods", abstract: "Text", year: 2024, authors: ["One"] }],
};

/** Search and AI both answer; `ai` counts what the owner of the OpenAI key pays for. */
function aiFixture(env: Record<string, string> = {}) {
  const ai = { calls: 0 };
  const f = fixture(
    handleDeepResearch,
    (url) => {
      if (url.hostname === "api.semanticscholar.org") return papersResponse();
      ai.calls += 1;
      const content = JSON.stringify({ claims: [{ text: "Claim.", sources: ["S1"] }], keywords: ["k"] });
      return Response.json({ choices: [{ message: { content } }] });
    },
    { OPENAI_API_KEY: "fixture-only", ...env },
  );
  return { ...f, ai };
}

Deno.test("deep-research: past the daily AI limit a summary is refused and a search still works", async () => {
  const f = aiFixture({ DEEP_RESEARCH_DAILY_AI_LIMIT: "2" });
  for (const body of [selected, { query: "fixture" }]) {
    strictEqual((await f.send(body)).status, 200);
  }
  strictEqual(f.ai.calls, 2);

  const refused = await f.send(selected);
  const hours = Number(refused.headers.get("retry-after")) / 3600;
  ok(hours > 23 && hours <= 24);
  await assertError(refused, 429, "DAILY_LIMIT_REACHED");

  const { data } = await (await f.send({ query: "fixture" })).json();
  strictEqual(data.provenance.mode, "metadata");
  strictEqual(data.papers.length, 1);
  ok(data.reasoningSteps.some((step: string) => step.includes("daily limit")));
  strictEqual(f.ai.calls, 2);
});

Deno.test("deep-research: searching without AI does not use up the daily AI limit", async () => {
  const f = aiFixture({ DEEP_RESEARCH_DAILY_AI_LIMIT: "1" });
  for (let search = 0; search < 3; search += 1) {
    await (await f.send({ query: "fixture", synthesize: false })).json();
  }
  strictEqual((await f.send(selected)).status, 200);
});

Deno.test("deep-research: a daily AI limit of 0 turns AI off", async () => {
  const f = aiFixture({ DEEP_RESEARCH_DAILY_AI_LIMIT: "0" });
  await assertError(await f.send(selected), 503, "SYNTHESIS_UNAVAILABLE");
  const { data } = await (await f.send({ query: "fixture" })).json();
  strictEqual(data.synthesisAvailable, false);
  strictEqual(f.ai.calls, 0);
});

Deno.test("deep-research: a daily AI limit that is not a number leaves the default of 50", async () => {
  const limits = new Map<string, number>();
  const f = fixture(
    handleDeepResearch,
    papersResponse,
    { OPENAI_API_KEY: "fixture-only", DEEP_RESEARCH_DAILY_AI_LIMIT: "lots" },
    (key, limit, windowMs) => {
      const [name] = key.split(":");
      limits.set(name, limit);
      return Promise.resolve({ allowed: name !== "ai-summary", remaining: 0, resetAt: Date.now() + windowMs });
    },
  );
  await assertError(await f.send(selected), 429, "DAILY_LIMIT_REACHED");
  deepStrictEqual([...limits], [["deep-research", 10], ["ai-summary", 50]]);
});
