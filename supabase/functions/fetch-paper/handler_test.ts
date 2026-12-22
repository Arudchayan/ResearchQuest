import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import {
  assertError,
  fixture,
  testRequestBoundary,
} from "../_shared/edge-paper-test-fixtures.ts";
import { handleFetchPaper } from "./handler.ts";

const paper = {
  DOI: "10.1234/FIXTURE",
  title: ["A synthetic paper"],
  author: [{ given: "Ada", family: "Fixture" }],
  published: { "date-parts": [[2024]] },
  "container-title": ["Fixture journal"],
};

testRequestBoundary(
  "fetch-paper",
  handleFetchPaper,
  30,
  { query: "fixture" },
  () => Response.json({ message: { items: [] } }),
);

Deno.test("fetch-paper: normalizes DOI and maps Crossref metadata", async () => {
  let sawSignal = false;
  const f = fixture(handleFetchPaper, (_url, init) => {
    sawSignal = init?.signal instanceof AbortSignal;
    return Response.json({ message: paper });
  });
  const result = await f.send({ doi: " HTTPS://doi.org/10.1234/FIXTURE " });
  strictEqual(result.status, 200);
  strictEqual(f.calls.length, 1);
  strictEqual(f.calls[0].origin, "https://api.crossref.org");
  strictEqual(
    decodeURIComponent(f.calls[0].pathname),
    "/works/10.1234/fixture",
  );
  ok(sawSignal);
  const data = (await result.json()).data;
  deepStrictEqual(data, {
    doi: paper.DOI,
    title: paper.title[0],
    authors: ["Ada Fixture"],
    abstract: "",
    publicationDate: 2024,
    publicationDateText: "2024",
    sourceUrl: `https://doi.org/${paper.DOI}`,
    containerTitle: "Fixture journal",
    publisher: "",
    type: "article",
  });
});

Deno.test("fetch-paper: an empty normalized DOI and oversized query stop before transport", async () => {
  const f = fixture(handleFetchPaper);
  await assertError(await f.send({ doi: "doi: " }), 400, "INVALID_REQUEST");
  await assertError(
    await f.send({ query: "x".repeat(2001) }),
    400,
    "INVALID_REQUEST",
  );
  strictEqual(f.calls.length, 0);
});

Deno.test("fetch-paper: mismatched DOI is not returned as the requested paper", async () => {
  const f = fixture(handleFetchPaper, () => Response.json({ message: paper }));
  await assertError(await f.send({ doi: "10.1234/other" }), 404, "NOT_FOUND");
});

Deno.test("fetch-paper: a provider work without a DOI is unverified, an equivalent DOI form is accepted", async () => {
  const { DOI: _omitted, ...withoutDoi } = paper;
  const missing = fixture(handleFetchPaper, () => Response.json({ message: withoutDoi }));
  await assertError(await missing.send({ doi: "10.1234/fixture" }), 404, "NOT_FOUND");
  const blank = fixture(handleFetchPaper, () => Response.json({ message: { ...paper, DOI: "  " } }));
  await assertError(await blank.send({ doi: "10.1234/fixture" }), 404, "NOT_FOUND");

  const equivalent = fixture(handleFetchPaper, () =>
    Response.json({ message: { ...paper, DOI: "https://doi.org/10.1234/FIXTURE" } }));
  const result = await equivalent.send({ doi: "doi:10.1234/fixture" });
  strictEqual(result.status, 200);
});

Deno.test("fetch-paper: abstracts are normalized to plain text with paragraph breaks", async () => {
  const abstract =
    "<jats:title>Abstract</jats:title><jats:p>Cats &amp; dogs &amp;amp; <jats:italic>mice</jats:italic>.</jats:p>" +
    "<jats:p>Second<br/>line, p &lt; 0.05.</jats:p>";
  const f = fixture(handleFetchPaper, () => Response.json({ message: { ...paper, abstract } }));
  const data = (await (await f.send({ doi: paper.DOI })).json()).data;
  strictEqual(
    data.abstract,
    "Abstract\n\nCats & dogs &amp; mice.\n\nSecond\nline, p < 0.05.",
  );
});

Deno.test("fetch-paper: abstract normalization never leaves tag-like or script content", async () => {
  const cases: Array<[string, string]> = [
    ["<jats:p></jats:p>", ""],
    ["<script>alert(1)</script>Kept", "Kept"],
    ["Text &lt;script&gt;alert(1)&lt;/script&gt; more", "Text < script>alert(1)< /script> more"],
    ["a <img src=x onerror=alert(1) b", "a"],
    ["&amp;lt;b&amp;gt;", "&lt;b&gt;"],
    ["<<b>script>x", "x"],
    ["<<<b>b>script>x", "x"],
    ["for i&lt;j the bound holds. More text.", "for i< j the bound holds. More text."],
    ["a&lt;b and c&gt;d", "a< b and c>d"],
    ["p&lt;0.05", "p<0.05"],
    ["x &#60;y and &#x3c;z", "x < y and < z"],
    ["p < 0.05 and q > 1", "p < 0.05 and q > 1"],
  ];
  for (const [input, expected] of cases) {
    const f = fixture(handleFetchPaper, () => Response.json({ message: { ...paper, abstract: input } }));
    const data = (await (await f.send({ doi: paper.DOI })).json()).data;
    strictEqual(data.abstract, expected, input);
    ok(!/<[a-zA-Z/!?]/.test(data.abstract), input);
  }
});

Deno.test("fetch-paper: lookup 404 and search 503 retain their documented error shapes", async () => {
  const lookup = fixture(
    handleFetchPaper,
    () => new Response(null, { status: 404 }),
  );
  const search = fixture(
    handleFetchPaper,
    () => new Response(null, { status: 503 }),
  );
  await assertError(
    await lookup.send({ doi: "10.1234/missing" }),
    404,
    "NOT_FOUND",
  );
  await assertError(
    await search.send({ query: "fixture" }),
    502,
    "SEARCH_FAILED",
  );
});

Deno.test("fetch-paper: clamps rows and retains supported sort and order", async () => {
  const f = fixture(
    handleFetchPaper,
    () => Response.json({ message: { items: [paper] } }),
  );
  const result = await f.send({
    query: "research & data",
    rows: 500,
    sort: "published",
    order: "DESC",
  });
  strictEqual(result.status, 200);
  deepStrictEqual(Object.fromEntries(f.calls[0].searchParams), {
    query: "research & data",
    rows: "100",
    sort: "published",
    order: "desc",
  });
  strictEqual((await result.json()).data[0].title, paper.title[0]);
});

Deno.test("fetch-paper: malformed provider JSON and simulated abort use the error envelope", async () => {
  const invalid = fixture(handleFetchPaper, () => new Response("not JSON"));
  const aborted = fixture(handleFetchPaper, () => {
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

Deno.test("fetch-paper: provider output above the byte budget returns the error envelope", async () => {
  const f = fixture(
    handleFetchPaper,
    () =>
      Response.json({
        message: {
          items: [{ ...paper, abstract: "x".repeat(4 * 1024 * 1024) }],
        },
      }),
  );
  await assertError(await f.send({ query: "fixture" }), 500, "FUNCTION_ERROR");
  strictEqual(f.calls.length, 1);
});

Deno.test("fetch-paper: DOI and keyword provider requests disable redirects", async () => {
  for (const body of [{ doi: paper.DOI }, { query: "fixture" }]) {
    const redirectModes: (RequestRedirect | undefined)[] = [];
    const f = fixture(handleFetchPaper, (_url, options) => {
      redirectModes.push(options?.redirect);
      // Model the Fetch transport's redirect rejection, without any network.
      throw new TypeError("Fixture provider redirect rejected");
    });
    await assertError(await f.send(body), 500, "FUNCTION_ERROR");
    deepStrictEqual(redirectModes, ["error"]);
    strictEqual(f.calls.length, 1);
  }
});
