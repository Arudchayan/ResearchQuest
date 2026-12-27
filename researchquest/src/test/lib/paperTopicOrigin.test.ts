// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { clearPaperTopicOrigin, getPaperTopicOrigin, paperPathFromTopic } from "../../lib/paperTopicOrigin";

afterEach(() => {
  vi.restoreAllMocks();
  history.replaceState(null, "", "/");
});

it.each(["Topic A", "A&B", "Étude/研究"])("round-trips topic %s", topic => {
  const url = new URL(paperPathFromTopic("p1", topic), "https://example.test");
  expect(getPaperTopicOrigin("p1", url)).toBe(topic);
});

it.each([
  ["/papers/p2", "?fromTopic=t1", null],
  ["/papers/p1", "?fromTopic=", null],
  ["/papers/p1", "?other=t1", null],
  ["/papers/p1", "?fromTopic=t1&other=value", "t1"],
])("reads the origin on %s with %s", (pathname, search, expected) => {
  expect(getPaperTopicOrigin("p1", { pathname, search })).toBe(expected);
});

it("removes only the topic origin from the actual URL and preserves history state", () => {
  history.replaceState({ fixture: true }, "", "/papers/p1?fromTopic=t1&tab=details#abstract");
  expect(getPaperTopicOrigin("p1")).toBe("t1");
  clearPaperTopicOrigin();
  expect(location.search).toBe("?tab=details");
  expect(location.hash).toBe("#abstract");
  expect(history.state).toEqual({ fixture: true });
  expect(getPaperTopicOrigin("p1")).toBeNull();
});

it("does not rewrite history when there is no origin", () => {
  history.replaceState(null, "", "/papers/p1?tab=details");
  const replace = vi.spyOn(history, "replaceState");
  clearPaperTopicOrigin();
  expect(replace).not.toHaveBeenCalled();
});
