import { describe, expect, it } from "vitest";
import { parseRoute } from "../../lib/router";

describe("workspace route shapes", () => {
  it.each([
    "/papers/paper-0001/extra",
    "/papers/paper-0001/extra/",
    "/papers//paper-0001",
    "/papers//",
    "/focus/fixture-id",
    "/dashboard/fixture-id",
    "/add-paper/fixture-id",
    "//",
  ])("rejects %s through the invalid-route result", (path) => {
    expect(parseRoute(path)).toEqual({ view: null, itemId: null, isValid: false });
  });

  it.each(["/papers/paper-0001", "/papers/paper-0001/"])(
    "preserves the valid entity route %s and its query/fragment",
    (path) => {
      const url = new URL(path + "?fromTopic=topic-ai-agents#citation", "https://example.test");
      expect(parseRoute(url.pathname)).toEqual({ view: "papers", itemId: "paper-0001", isValid: true });
    },
  );

  it.each([
    ["/focus", "focus"],
    ["/focus/", "focus"],
    ["/", "dashboard"],
    ["/add-paper", "papers"],
  ])("preserves the valid view %s", (path, view) => {
    expect(parseRoute(path)).toEqual({ view, itemId: null, isValid: true });
  });
});
