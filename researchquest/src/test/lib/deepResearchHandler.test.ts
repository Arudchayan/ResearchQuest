import { describe, expect, it, vi } from "vitest";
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
  extra: { now?: () => number } = {},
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
        sharedLimits: async () => null,
        fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(String(input));
          calls.push(url);
          bodies.push(String(init?.body ?? ""));
          return respond(url, init);
        }) as typeof fetch,
        readEnv: (name: string) => env[name],
        ...extra,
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
      { text: "Known", sourceIds: ["S6"], citesListedSource: true, supported: true },
      { text: "Unknown", sourceIds: [], citesListedSource: false, supported: false },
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

describe("deep-research request latency budget", () => {
  const withKey = { OPENAI_API_KEY: "fixture-only" };
  const synthesis = () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              claims: [{ text: "Known", sources: ["S1"] }],
              keywords: ["k"],
            }),
          },
        },
      ],
    });

  it("keeps late-retrieved papers and starts no synthesis call that cannot finish", async () => {
    let clock = 1_000_000;
    const fixture = run(
      (url) => {
        if (url.hostname !== "api.semanticscholar.org") return synthesis();
        clock += 21_000; // retrieval answers late, leaving about 3s of the 24s budget
        return Response.json({ data: papers });
      },
      withKey,
      { now: () => clock },
    );
    const res = await fixture.send();
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(fixture.calls.map((u) => u.hostname)).toEqual([
      "api.semanticscholar.org",
    ]);
    expect(data.papers).toHaveLength(7);
    expect(data.outcome).toBe("results");
    expect(data.provenance).toMatchObject({
      mode: "metadata",
      synthesisProvider: null,
    });
    expect(data.claims[0]).toMatchObject({ citesListedSource: true });
    expect(data.reasoningSteps.join("\n")).toMatch(
      /synthesis skipped.*request budget/i,
    );
    expect(data.reasoningSteps.join("\n")).not.toMatch(
      /synthesis unavailable/i,
    );
  });

  it("still synthesises when enough of the budget remains and caps the call by it", async () => {
    let clock = 0;
    const delays: number[] = [];
    const realSetTimeout = globalThis.setTimeout;
    const spy = vi
      .spyOn(globalThis, "setTimeout")
      .mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
        if (typeof ms === "number" && ms >= 1_000) delays.push(ms);
        return realSetTimeout(fn, ms, ...rest);
      }) as typeof setTimeout);
    try {
      const fixture = run(
        (url) => {
          if (url.hostname !== "api.semanticscholar.org") return synthesis();
          clock += 11_000; // 13s left: synthesis timeout is trimmed below its 15s default
          return Response.json({ data: papers });
        },
        withKey,
        { now: () => clock },
      );
      const { data } = await (await fixture.send()).json();
      expect(fixture.calls).toHaveLength(2);
      expect(data.provenance.mode).toBe("ai");
      expect(delays).toEqual([12_000, 12_500]);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("deep-research unknown citation counts", () => {
  const counted = (title: string, citationCount: number | null) => ({
    ...basePaper,
    paperId: title,
    title,
    citationCount,
    abstract: null,
  });

  it("calls only the known maximum most cited, without inventing zeros", async () => {
    const { data } = await (
      await run(() =>
        Response.json({
          data: [
            counted("Unknown count", null),
            counted("Zero count", 0),
            counted("Seven count", 7),
          ],
        }),
      ).send()
    ).json();
    expect(data.summary).toContain('most-cited work is "Seven count"');
    expect(data.summary).toContain("(7 citations)");
    expect(data.reasoningSteps.join("\n")).toContain(
      'Most cited: "Seven count" (2024) — 7 citations',
    );
    expect(data.papers.map((p: { citationCount: number | null }) => p.citationCount)).toEqual([
      null,
      0,
      7,
    ]);
  });

  it("omits ranking language when no count is known", async () => {
    const { data } = await (
      await run(() =>
        Response.json({
          data: [counted("First", null), counted("Second", null)],
        }),
      ).send()
    ).json();
    expect(data.summary).not.toMatch(/most-cited|\b0 citations|\(0 /i);
    expect(data.summary).toContain("Citation counts were not reported");
    expect(data.reasoningSteps.join("\n")).not.toMatch(/most cited|citations/i);
    for (const p of data.papers) expect(p.citationCount).toBeNull();
  });

  const post = (body: unknown, env: Record<string, string> = { OPENAI_API_KEY: "k" }) => {
    const calls: string[] = [];
    const bodies: string[] = [];
    const response = handleDeepResearch(
      new Request("https://edge.example/x", {
        method: "POST",
        headers: { Authorization: "Bearer ok", "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      {
        authenticate: async () => `user-${Math.random()}`,
        sharedLimits: async () => null,
        fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(String(input));
          calls.push(url.hostname);
          bodies.push(String(init?.body ?? ""));
          return url.hostname === "api.openai.com"
            ? Response.json({ choices: [{ message: { content: JSON.stringify({ claims: [{ text: "c", sources: ["S3", "S9"] }], keywords: ["k"] }) } }] })
            : Response.json({ data: papers });
        }) as typeof fetch,
        readEnv: (name: string) => env[name],
      },
    );
    return { response, calls, bodies };
  };
  const source = (id: string, title: string) => ({ id, title, abstract: "Planet", year: 2020, authors: ["A"] });

  it("makes no AI call for a search-only request", async () => {
    const { response, calls } = post({ query: "Mercury", synthesize: false });
    const { data } = await (await response).json();
    expect(calls).toEqual(["api.semanticscholar.org"]);
    expect(data.provenance.mode).toBe("metadata");
    expect(data.synthesisAvailable).toBe(true);
    expect(data.papers.every((p: { usedForSynthesis: boolean }) => !p.usedForSynthesis)).toBe(true);
  });

  it("synthesises exactly the selected sources without searching again", async () => {
    const { response, calls, bodies } = post({
      query: "Mercury",
      sources: [source("S1", "Orbit"), source("S3", "Exosphere")],
    });
    const { data } = await (await response).json();
    expect(calls).toEqual(["api.openai.com"]);
    const prompt = JSON.parse(bodies[0]!).messages[0].content as string;
    expect(prompt).toContain('[S1] "Orbit"');
    expect(prompt).toContain('[S3] "Exosphere"');
    expect(prompt.match(/\[S\d\] "/g)).toHaveLength(2);
    expect(data.sourceIds).toEqual(["S1", "S3"]);
    expect(data.claims).toEqual([{ text: "c", sourceIds: ["S3"], citesListedSource: true, supported: true }]);
  });

  it.each([
    ["no sources", []],
    ["too many", Array.from({ length: 9 }, (_, i) => source(`S${i + 1}`, "t"))],
    ["a repeated id", [source("S1", "a"), source("S1", "b")]],
    ["an oversized abstract", [{ ...source("S1", "a"), abstract: "a".repeat(1001) }]],
  ])("rejects %s before any provider call", async (_label, sources) => {
    const { response, calls } = post({ query: "q", sources });
    expect((await response).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("reports synthesis as unavailable when AI is not configured", async () => {
    const { response, calls } = post({ query: "q", sources: [source("S1", "a")] }, {});
    const res = await response;
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("SYNTHESIS_UNAVAILABLE");
    expect(calls).toEqual([]);
  });

  it("reports abstract coverage and the newest year without calling the field active", async () => {
    const mixed = [
      { ...basePaper, paperId: "a", title: "Full", year: 2021, abstract: "a".repeat(300) },
      { ...basePaper, paperId: "b", title: "Partial", year: 2019, abstract: "a".repeat(301) },
      { ...basePaper, paperId: "c", title: "Missing", year: null, abstract: null },
    ];
    const res = await run(() => Response.json({ data: mixed })).send();
    const { data } = await res.json();
    expect(data.papers.map((p: { abstractStatus: string }) => p.abstractStatus)).toEqual(["full", "partial", "missing"]);
    expect(data.reasoningSteps).toContain("Newest publication year among these results: 2021");
    expect(data.reasoningSteps.join(" ")).not.toMatch(/actively researched/);
  });
});

