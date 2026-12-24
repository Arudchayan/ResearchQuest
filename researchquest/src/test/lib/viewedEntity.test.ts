import { describe, expect, it } from "vitest";
import { resolveViewedEntity, type ViewedEntityRef } from "../../lib/viewedEntity";
import { VALID_VIEWS, type AppView } from "../../lib/router";

describe("resolveViewedEntity", () => {
  const weekly = { id: "note-0006" };
  const weird = { id: "paper-0002" };
  const seed = { id: "idea-0001" };

  it("uses the selected paper on papers view even if a note is still selected", () => {
    expect(
      resolveViewedEntity("papers", {
        note: weekly,
        paper: weird,
        idea: seed,
      }),
    ).toEqual({ id: "paper-0002", type: "paper" });
  });

  it("uses the selected note on notes view even if a paper is still selected", () => {
    expect(
      resolveViewedEntity("notes", {
        note: weekly,
        paper: weird,
        idea: null,
      }),
    ).toEqual({ id: "note-0006", type: "note" });
  });

  it("does not fall back to a leftover note when papers view has no paper selected", () => {
    expect(
      resolveViewedEntity("papers", {
        note: weekly,
        paper: null,
        idea: null,
      }),
    ).toBeNull();
  });
});

describe("current route policy", () => {
  const note = { id: "note-1" };
  const paper = { id: "paper-1" };
  const idea = { id: "idea-1" };
  const selectionCases = Array.from({ length: 8 }, (_, mask) => ({
    note: mask & 1 ? note : null,
    paper: mask & 2 ? paper : null,
    idea: mask & 4 ? idea : null,
  }));
  const expected = (view: AppView, selected: (typeof selectionCases)[number]): ViewedEntityRef | null => {
    const kinds: Partial<Record<AppView, ViewedEntityRef["type"]>> = {
      notes: "note", papers: "paper", ideas: "idea",
    };
    const type = kinds[view];
    if (!type) return null;
    const item = selected[type];
    return item ? { id: item.id, type } : null;
  };

  const cases = VALID_VIEWS.flatMap((view) =>
    selectionCases.map((selected, mask) => ({ view, mask, selected })),
  );
  it.each(cases)("uses only the $view entity with selection mask $mask", ({ view, selected }) => {
    const before = { ...selected };
    expect(resolveViewedEntity(view, selected)).toEqual(expected(view, selected));
    expect(selected).toEqual(before);
  });
});
