// @vitest-environment jsdom
import { expect, it } from "vitest";
import { getPaperTopicOrigin, paperPathFromTopic } from "../../lib/paperTopicOrigin";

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
