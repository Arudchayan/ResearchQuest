import { describe, expect, it } from "vitest";
import { handleDeepResearch } from "../../../../supabase/functions/deep-research/handler";
import {
  RELEVANCE_CASES,
  RELEVANCE_CORPUS,
  rankCorpus,
  type RelevanceCase,
} from "../fixtures/retrievalCorpus";

type ProviderRewrite = (query: string, testCase: RelevanceCase) => string;

/**
 * Runs the deep-research handler against the fixed corpus (served by an
 * offline stand-in for the search provider) and returns one message per
 * expected record that landed outside its allowed rank.
 */
async function evaluateRelevance(
  rewrite: ProviderRewrite = (q) => q,
): Promise<string[]> {
  const failures: string[] = [];
  for (const testCase of RELEVANCE_CASES) {
    const response = await handleDeepResearch(
      new Request("https://edge.example/x", {
        method: "POST",
        headers: {
          Authorization: "Bearer ok",
          "Content-Type": "application/json",
          Origin: "http://localhost:5173",
        },
        body: JSON.stringify({ query: `  ${testCase.query}  ` }),
      }),
      {
        authenticate: async () => `relevance-${testCase.query}`,
        sharedLimits: async () => null,
        readEnv: (name: string) =>
          name === "ALLOWED_ORIGINS" ? "http://localhost:5173" : undefined,
        fetch: (async (input: RequestInfo | URL) => {
          const url = new URL(String(input));
          const sent = rewrite(url.searchParams.get("query") ?? "", testCase);
          return Response.json({
            data: rankCorpus(sent).map((d) => ({
              paperId: d.id,
              title: d.title,
              abstract: d.abstract,
              year: d.year,
              citationCount: d.citationCount,
              authors: [{ name: "Fixture Author" }],
              fieldsOfStudy: d.fieldsOfStudy,
              externalIds: null,
            })),
          });
        }) as typeof fetch,
      },
    );
    const { data } = await response.json();
    const returned: string[] = data.papers.map((p: { url: string }) =>
      decodeURIComponent(p.url.split("/paper/")[1]),
    );
    const expectedIds = testCase.expected.map((e) => e.id).join(", ");
    for (const { id, maxRank } of testCase.expected) {
      const rank = returned.indexOf(id) + 1;
      if (rank === 0 || rank > maxRank) {
        failures.push(
          `Query "${testCase.query}": expected source ${id} within rank ${maxRank} ` +
            `(expected sources: ${expectedIds}) but ${rank === 0 ? "it was not returned" : `found at rank ${rank}`}`,
        );
      }
    }
  }
  return failures;
}

const dropTerm: ProviderRewrite = (query, testCase) =>
  query
    .split(/\s+/)
    .filter((w) => w.toLowerCase() !== testCase.distinctiveTerm)
    .join(" ");

describe("deep-research retrieval relevance corpus", () => {
  it("defines five documented queries over a small offline corpus", () => {
    expect(RELEVANCE_CASES).toHaveLength(5);
    expect(RELEVANCE_CORPUS.length).toBeLessThanOrEqual(30);
    const ids = new Set(RELEVANCE_CORPUS.map((d) => d.id));
    expect(ids.size).toBe(RELEVANCE_CORPUS.length);
    for (const c of RELEVANCE_CASES) {
      expect(c.rationale.length).toBeGreaterThan(20);
      expect(c.query.toLowerCase()).toContain(c.distinctiveTerm);
      for (const e of c.expected) expect(ids.has(e.id)).toBe(true);
    }
  });

  it("keeps every expected record inside its allowed rank", async () => {
    expect(await evaluateRelevance()).toEqual([]);
  });

  it.each(RELEVANCE_CASES.map((c) => [c.query, c] as const))(
    "fails with the query and expected source ids when normalisation drops its distinctive term: %s",
    async (_query, testCase) => {
      const failures = await evaluateRelevance((q, c) =>
        c === testCase ? dropTerm(q, c) : q,
      );
      expect(failures.length).toBeGreaterThan(0);
      for (const message of failures) {
        expect(message).toContain(`Query "${testCase.query}"`);
        expect(message).toContain(
          `expected sources: ${testCase.expected.map((e) => e.id).join(", ")}`,
        );
      }
    },
  );
});
