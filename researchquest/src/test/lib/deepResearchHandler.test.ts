import { describe, expect, it } from "vitest";
import { handleDeepResearch } from "../../../../supabase/functions/deep-research/handler";

const basePaper = {
  abstract: "Abstract text",
  year: 2024,
  citationCount: 3,
  authors: [{ name: "A" }],
  fieldsOfStudy: ["Computer Science"],
  externalIds: null,
};
const papers = Array.from({ length: 7 }, (_, i) => ({
  ...basePaper,
  paperId: `p${i + 1}`,
  title: `Distinct method ${i + 1}`,
}));

function run(
  respond: (url: URL, init?: RequestInit) => Response,
  env: Record<string, string> = {},
) {
  const calls: URL[] = [];
  const bodies: string[] = [];
  const send = () =>
    handleDeepResearch(
      new Request("https://edge.example/x", {
        method: "POST",
        headers: {
          Authorization: "Bearer ok",
          "Content-Type": "application/json",
          Origin: "http://localhost:5173",
        },
        body: JSON.stringify({ query: "q" }),
      }),
      {
        authenticate: async () => `user-${Math.random()}`,
        fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(String(input));
          calls.push(url);
          bodies.push(String(init?.body ?? ""));
          return respond(url, init);
        }) as typeof fetch,
        readEnv: (name: string) => env[name],
      },
    );
  return { send, calls, bodies };
}

describe("deep-research handler", () => {
  it("reports provider 503 as unavailable instead of zero results", async () => {
    const res = await run(() => new Response(null, { status: 503 })).send();
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("PROVIDER_UNAVAILABLE");
  });

  it.each([{}, { data: null }, { data: {} }])(
    "treats a malformed successful search response as unavailable (%j)",
    async (payload) => {
      const fixture = run(() => Response.json(payload));
      const res = await fixture.send();
      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("PROVIDER_UNAVAILABLE");
      expect(fixture.calls).toHaveLength(1);
    },
  );

  it("reports a successful empty search as no_results with query guidance", async () => {
    const res = await run(() => Response.json({ data: [] })).send();
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.outcome).toBe("no_results");
    expect(data.summary).toMatch(/Try rephrasing/);
    expect(data.claims).toEqual([]);
  });

  it("limits the synthesis source set, labels results, and verifies claim sources", async () => {
    const run1 = run(
      (url) =>
        url.hostname === "api.semanticscholar.org"
          ? Response.json({ data: papers })
          : Response.json({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      claims: [
                        { text: "Known", sources: ["S6", "S9"] },
                        { text: "Unknown", sources: ["S9"] },
                      ],
                      keywords: ["k"],
                    }),
                  },
                },
              ],
            }),
      { OPENAI_API_KEY: "x" },
    );
    const { data } = await (await run1.send()).json();
    const prompt = run1.bodies[1];
    expect(prompt).toContain("Distinct method 6");
    expect(prompt).not.toContain("Distinct method 7");
    expect(
      data.papers.map((p: { usedForSynthesis: boolean }) => p.usedForSynthesis),
    ).toEqual([true, true, true, true, true, true, false]);
    expect(data.claims).toEqual([
      { text: "Known", sourceIds: ["S6"], supported: true },
      { text: "Unknown", sourceIds: [], supported: false },
    ]);
    expect(data.provenance).toMatchObject({
      mode: "ai",
      synthesisProvider: "openai",
    });
  });

  it("labels the metadata fallback and cites its source set", async () => {
    const { data } = await (
      await run(() => Response.json({ data: papers })).send()
    ).json();
    expect(data.provenance).toMatchObject({
      mode: "metadata",
      synthesisProvider: null,
    });
    expect(data.claims[0].sourceIds).toEqual([
      "S1",
      "S2",
      "S3",
      "S4",
      "S5",
      "S6",
    ]);
  });
});
