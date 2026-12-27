// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { capturePaperShare, parsePaperShare, takePaperShare } from "../../lib/paperShareTarget";

const parse = (fields: Record<string, string>) => parsePaperShare(new URLSearchParams(fields).toString());

afterEach(() => {
  takePaperShare();
  window.history.replaceState(null, "", "/");
});

it("extracts DOI from explicit, Android text and title-only resolver URLs", () => {
  expect(parse({ url: "https://doi.org/10.1000/XYZ?track=1", title: "T" })).toEqual({ doi: "10.1000/xyz" });
  expect(parse({ text: "Shared paper\nhttps://doi.org/10.48550/arXiv.1706.03762" })).toEqual({ doi: "10.48550/arxiv.1706.03762" });
  expect(parse({ title: "https://dx.doi.org/10.1000%2Fxyz" })).toEqual({ doi: "10.1000/xyz" });
  expect(parse({ text: "doi:10.1000/xyz" })).toEqual({ doi: "10.1000/xyz" });
});

it("looks up a shared arXiv page, keeping its address for the lookup", () => {
  expect(parse({ title: "T", url: "https://arxiv.org/html/1706.03762v2" })).toEqual({
    doi: "https://arxiv.org/abs/1706.03762v2",
  });
  expect(parse({ text: "arXiv:1706.03762" })).toEqual({ doi: "https://arxiv.org/abs/1706.03762" });
});

it("prefills safe links and retains the title as plain input", () => {
  expect(parse({ title: "<sample>", url: "https://example.org/paper/1" })).toEqual({
    title: "<sample>", url: "https://example.org/paper/1",
  });
});

it.each(["javascript:alert(1)", "data:text/plain,no", "file:///tmp/test", "//site.example/paper", "https://user:pass@site.example/paper", "https://site.example/" + "a".repeat(2048)])(
  "rejects unsupported or overlong URLs",
  (url) => expect(parse({ title: "T", url })).toEqual({ error: expect.any(String) }),
);

it("consumes only the share route, clears the URL and never restores a prior draft", () => {
  window.history.replaceState(null, "", "/papers?title=ordinary");
  capturePaperShare();
  expect(takePaperShare()).toBeUndefined();
  window.history.replaceState(null, "", "/add-paper?title=T&url=https%3A%2F%2Fdoi.org%2F10.1000%2Fxyz");
  capturePaperShare();
  expect(window.location.pathname + window.location.search).toBe("/papers");
  expect(takePaperShare()).toEqual({ doi: "10.1000/xyz" });
  expect(takePaperShare()).toBeUndefined();
});
