import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import {
  assertError,
  fixture,
  testRequestBoundary,
} from "../_shared/edge-paper-test-fixtures.ts";
import authorNames from "./fixtures/author-names.json" with { type: "json" };
import fullRecord from "./fixtures/crossref-full.json" with { type: "json" };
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

Deno.test("fetch-paper: only a provider 404 means the DOI matched nothing", async () => {
  const missing = fixture(handleFetchPaper, () => new Response(null, { status: 404 }));
  await assertError(await missing.send({ doi: "10.1234/missing" }), 404, "NOT_FOUND");

  for (const status of [429, 500, 503]) {
    const down = fixture(handleFetchPaper, () => new Response(null, { status }));
    await assertError(await down.send({ doi: "10.1234/x" }), 503, "PROVIDER_UNAVAILABLE");
    await assertError(await down.send({ query: "fixture" }), 503, "PROVIDER_UNAVAILABLE");
  }
});

Deno.test("fetch-paper: an unreadable 200 is neither a paper nor an empty result", async () => {
  for (const body of ["not JSON", "{}", '{"message":"ok"}', "null"]) {
    const f = fixture(handleFetchPaper, () => new Response(body));
    await assertError(await f.send({ doi: "10.1234/x" }), 502, "PROVIDER_INVALID_RESPONSE");
    await assertError(await f.send({ query: "fixture" }), 502, "PROVIDER_INVALID_RESPONSE");
  }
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

Deno.test("fetch-paper: a transport failure or deadline is reported as unavailable", async () => {
  const aborted = fixture(handleFetchPaper, () => {
    throw new DOMException("Fixture transport aborted", "TimeoutError");
  });
  await assertError(await aborted.send({ query: "fixture" }), 503, "PROVIDER_UNAVAILABLE");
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
  await assertError(await f.send({ query: "fixture" }), 502, "PROVIDER_INVALID_RESPONSE");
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
    await assertError(await f.send(body), 503, "PROVIDER_UNAVAILABLE");
    deepStrictEqual(redirectModes, ["error"]);
    strictEqual(f.calls.length, 1);
  }
});

Deno.test("fetch-paper: offset continues a search and nextOffset marks where it ends", async () => {
  const page = (total: number) =>
    fixture(handleFetchPaper, () =>
      Response.json({ message: { items: [paper, paper], "total-results": total } }));

  const first = page(5);
  strictEqual((await (await first.send({ query: "fixture", rows: 2 })).json()).nextOffset, 2);
  strictEqual(first.calls[0].searchParams.has("offset"), false);
  const second = page(5);
  strictEqual((await (await second.send({ query: "fixture", rows: 2, offset: 2 })).json()).nextOffset, 4);
  strictEqual(second.calls[0].searchParams.get("offset"), "2");

  // The provider total, or a short page, ends the search.
  strictEqual((await (await page(4).send({ query: "fixture", rows: 2, offset: 2 })).json()).nextOffset, null);
  strictEqual((await (await page(50).send({ query: "fixture", rows: 3 })).json()).nextOffset, null);

  for (const offset of [-1, 1.5, "2", 10_001]) {
    const f = fixture(handleFetchPaper);
    await assertError(await f.send({ query: "fixture", offset }), 400, "INVALID_REQUEST");
    strictEqual(f.calls.length, 0);
  }
});

Deno.test("fetch-paper: publication years become inclusive provider filters", async () => {
  // Honors the filter the way Crossref does, so only eligible works come back.
  const works = [2017, 2018, 2020, 2021].map((year) => ({
    ...paper,
    published: { "date-parts": [[year]] },
  }));
  const provider = () =>
    fixture(handleFetchPaper, (url) => {
      const filter = url.searchParams.get("filter") ?? "";
      const from = Number(/from-pub-date:(\d+)/.exec(filter)?.[1] ?? 0);
      const until = Number(/until-pub-date:(\d+)/.exec(filter)?.[1] ?? 9999);
      const items = works.filter((work) => {
        const year = work.published["date-parts"][0][0];
        return year >= from && year <= until;
      });
      return Response.json({ message: { items } });
    });
  const years = async (body: Record<string, unknown>) => {
    const response = await provider().send({ query: "fixture", ...body });
    return (await response.json()).data.map((work: { publicationDate: number }) => work.publicationDate);
  };

  deepStrictEqual(await years({ fromYear: 2018, toYear: 2020 }), [2018, 2020]);
  deepStrictEqual(await years({ fromYear: 2020 }), [2020, 2021]);
  deepStrictEqual(await years({ toYear: 2017 }), [2017]);
  deepStrictEqual(await years({}), [2017, 2018, 2020, 2021]);

  for (const bounds of [{ fromYear: 2021, toYear: 2018 }, { fromYear: "2018" }, { toYear: 18 }]) {
    const f = fixture(handleFetchPaper);
    await assertError(await f.send({ query: "fixture", ...bounds }), 400, "INVALID_REQUEST");
    strictEqual(f.calls.length, 0);
  }
});

Deno.test("fetch-paper: keeps multiword surnames and organizations recognisable", async () => {
  const author = [
    { given: "Gabriel", family: "García Márquez" },
    { given: "Vincent", family: "van Gogh" },
    { name: "ATLAS Collaboration" },
    { family: "Sukarno" },
  ];
  const f = fixture(handleFetchPaper, () => Response.json({ message: { ...paper, author } }));
  const data = (await (await f.send({ doi: paper.DOI })).json()).data;
  deepStrictEqual(data.authors, [
    "García Márquez, Gabriel",
    "Vincent van Gogh",
    "{ATLAS Collaboration}",
    "Sukarno",
  ]);
});

Deno.test("fetch-paper: stores author names as the app does", async () => {
  const work = { ...paper, author: authorNames.map(({ author }) => author) };
  const f = fixture(handleFetchPaper, () => Response.json({ message: work }));
  const data = (await (await f.send({ doi: paper.DOI })).json()).data;
  deepStrictEqual(data.authors, authorNames.map(({ stored }) => stored));
});

const arxiv = {
  doi: "10.48550/arxiv.2005.11401",
  titles: [{ title: "A synthetic preprint" }],
  creators: [
    { name: "Fixture, Ada", givenName: "Ada", familyName: "Fixture", nameType: "Personal" },
    { name: "Synthetic Collaboration", nameType: "Organizational" },
    { name: "Only, Name" },
  ],
  descriptions: [{ description: "An <b>abstract</b>.", descriptionType: "Abstract" }],
  publicationYear: 2020,
};

Deno.test("fetch-paper: an arXiv DOI is read from DataCite in the Crossref shape", async () => {
  const f = fixture(handleFetchPaper, () => Response.json({ data: { attributes: arxiv } }));
  const result = await f.send({ doi: "10.48550/arXiv.2005.11401" });
  strictEqual(result.status, 200);
  strictEqual(f.calls.length, 1);
  strictEqual(f.calls[0].origin, "https://api.datacite.org");
  strictEqual(decodeURIComponent(f.calls[0].pathname), "/dois/10.48550/arxiv.2005.11401");
  deepStrictEqual((await result.json()).data, {
    doi: arxiv.doi,
    title: "A synthetic preprint",
    authors: ["Ada Fixture", "{Synthetic Collaboration}", "Only, Name"],
    abstract: "An abstract.",
    publicationDate: 2020,
    publicationDateText: "2020",
    sourceUrl: `https://doi.org/${arxiv.doi}`,
    containerTitle: "arXiv",
    publisher: "arXiv",
    type: "preprint",
    registry: "datacite",
  });
});

Deno.test("fetch-paper: a DataCite miss, mismatch and outage stay distinct", async () => {
  const request = { doi: "10.48550/arXiv.2005.11401" };
  const missing = fixture(handleFetchPaper, () => new Response("{}", { status: 404 }));
  await assertError(await missing.send(request), 404, "NOT_FOUND");
  const other = fixture(handleFetchPaper, () =>
    Response.json({ data: { attributes: { ...arxiv, doi: "10.48550/arxiv.1.2" } } }));
  await assertError(await other.send(request), 404, "NOT_FOUND");
  const down = fixture(handleFetchPaper, () => new Response("", { status: 500 }));
  await assertError(await down.send(request), 503, "PROVIDER_UNAVAILABLE");
  const unreadable = fixture(handleFetchPaper, () => Response.json({ data: {} }));
  await assertError(await unreadable.send(request), 502, "PROVIDER_INVALID_RESPONSE");
});

async function lookup(work: Record<string, unknown>) {
  const f = fixture(handleFetchPaper, () => Response.json({ message: work }));
  return (await (await f.send({ doi: work.DOI })).json()).data;
}

Deno.test("fetch-paper: maps every bibliographic detail as plain text", async () => {
  // The same record checks the app's demo-mode mapping, which has to agree.
  const data = await lookup(fullRecord.work);
  for (const [field, value] of Object.entries(fullRecord.expected)) {
    deepStrictEqual(data[field], value, field);
  }
});

Deno.test("fetch-paper: retraction notices are told apart from the notice record", async () => {
  const base = { DOI: "10.1234/a", title: ["T"] };
  const own = await lookup({ ...base, "update-to": [{ DOI: "10.1234/A", type: "retraction" }] });
  deepStrictEqual(own.notices, [{ type: "retraction", about: "this-work", doi: "10.1234/A" }]);
  const notice = await lookup({ ...base, "update-to": [{ DOI: "10.1234/b", type: "retraction" }] });
  deepStrictEqual(notice.notices, [{ type: "retraction", about: "other-work", doi: "10.1234/b" }]);
  const titled = await lookup({ ...base, title: ["RETRACTED: T"] });
  deepStrictEqual(titled.notices, [{ type: "retraction", about: "this-work", doi: "" }]);
  const withdrawn = await lookup({ ...base, "updated-by": [{ DOI: "10.1234/w", type: "withdrawal" }] });
  strictEqual(withdrawn.notices[0].type, "retraction");
  const concern = await lookup({ ...base, "updated-by": [{ DOI: "10.1234/c", type: "expression_of_concern" }] });
  strictEqual(concern.notices[0].type, "expression-of-concern");
  strictEqual((await lookup(base)).notices, undefined);
});

Deno.test("fetch-paper: a DOI unknown to Crossref is read from DataCite", async () => {
  const doi = "10.5281/zenodo.123";
  const attributes = {
    doi,
    titles: [{ title: "A synthetic dataset" }, { title: "Version two", titleType: "Subtitle" }],
    creators: [{ givenName: "Ada", familyName: "Fixture" }],
    publicationYear: 2023,
    publisher: "Zenodo",
    types: { resourceTypeGeneral: "Dataset" },
  };
  const f = fixture(handleFetchPaper, (url) =>
    new URL(url).hostname === "api.crossref.org"
      ? new Response("", { status: 404 })
      : Response.json({ data: { attributes } }));
  const data = (await (await f.send({ doi })).json()).data;
  deepStrictEqual(f.calls.map((call) => call.origin), ["https://api.crossref.org", "https://api.datacite.org"]);
  strictEqual(data.title, "A synthetic dataset: Version two");
  strictEqual(data.publisher, "Zenodo");
  strictEqual(data.type, "dataset");
  strictEqual(data.registry, "datacite");

  const down = fixture(handleFetchPaper, (url) =>
    new Response("", { status: new URL(url).hostname === "api.crossref.org" ? 404 : 500 }));
  await assertError(await down.send({ doi }), 503, "PROVIDER_UNAVAILABLE");
});

Deno.test("fetch-paper: titles keep a less-than sign, reinstatement lifts a retraction", async () => {
  const base = { DOI: "10.1234/a", title: ["<i>Testing</i> whether x<y holds"] };
  const update = (type: string, year: number) =>
    ({ DOI: `10.1234/${type}`, type, updated: { "date-parts": [[year]] } });
  const restored = await lookup({
    ...base,
    "updated-by": [update("retraction", 2020), update("reinstatement", 2021)],
    issued: { "date-parts": [[2019, 4]] },
  });
  strictEqual(restored.title, "Testing whether x<y holds");
  strictEqual(restored.notices, undefined);
  strictEqual(restored.publicationDate, 2019);
  strictEqual(restored.publicationDateText, "2019-04");
  const partial = await lookup({ ...base, "updated-by": [update("partial_retraction", 2020)] });
  strictEqual(partial.notices[0].type, "partial-retraction");
});
