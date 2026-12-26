// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_DOCUMENT_TITLE, documentTitleFor, useDocumentTitle } from "../../lib/documentTitle";
import { parseRoute, VALID_VIEWS, type AppView } from "../../lib/router";

// Regression for #1534: navigating between workspace views left the tab title unchanged.
function titleForPath(pathname: string): string {
  const route = parseRoute(pathname);
  return documentTitleFor(route.view, route.isValid ? null : "not-found");
}

describe("document titles for workspace destinations", () => {
  it("names every top-level view", () => {
    const titles = VALID_VIEWS.map((view) => documentTitleFor(view, null));
    expect(new Set(titles).size).toBe(VALID_VIEWS.length);
    for (const title of titles) expect(title).toMatch(/^[A-Z][A-Za-z ]+ \| ResearchQuest$/);
    expect(documentTitleFor("dashboard", null)).toBe("Today | ResearchQuest");
    expect(documentTitleFor("focus", null)).toBe("Focus Studio | ResearchQuest");
  });

  it("uses the view title for records, without the record's own text", () => {
    expect(titleForPath("/notes/9f1c-missing-or-private")).toBe("Notes | ResearchQuest");
    expect(titleForPath("/papers/abc")).toBe("Papers | ResearchQuest");
  });

  it("uses a neutral title for unknown routes", () => {
    expect(titleForPath("/not-a-view/secret")).toBe("Page not found | ResearchQuest");
  });

  it("updates the title as the view changes back and forward through three views", () => {
    const { rerender, unmount } = renderHook(
      ({ view, error }: { view: AppView; error: string | null }) => useDocumentTitle(view, error),
      { initialProps: { view: "tasks" as AppView, error: null as string | null } },
    );
    const seen = [document.title];
    for (const view of ["notes", "papers", "notes", "tasks"] as AppView[]) {
      rerender({ view, error: null });
      seen.push(document.title);
    }
    expect(seen).toEqual([
      "Tasks | ResearchQuest",
      "Notes | ResearchQuest",
      "Papers | ResearchQuest",
      "Notes | ResearchQuest",
      "Tasks | ResearchQuest",
    ]);
    rerender({ view: "tasks", error: "not-found" });
    expect(document.title).toBe("Page not found | ResearchQuest");
    unmount();
  });

  it("keeps the default title while the workspace is not shown", () => {
    renderHook(() => useDocumentTitle("dashboard", null, false));
    expect(document.title).toBe(DEFAULT_DOCUMENT_TITLE);
  });
});
