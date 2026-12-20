import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "../../components/ui/tooltip";
import { NotesSidebar } from "../../components/notes/NotesSidebar";
import type { Note } from "../../types/database";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 100,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({ index, key: index, start: index * 100, size: 100 })),
    measureElement: () => undefined,
  }),
}));

function note(id: string, title: string, body = ""): Note {
  return {
    id,
    user_id: "u",
    title,
    markdown_body: body,
    tags: [],
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
  } as Note;
}

const notes = [
  note("n1", "Quantum"),
  note("n2", "untitled-ish", "Alpha body"),
  note("n3", "", "Zulu first line"),
  note("n4", "_punctuation"),
  note("n5", "bravo"),
  note("n6", "Untitled Note"),
  note("n7", "Untitled Note"),
  note("n8", "Uranium"),
];

function renderSidebar() {
  return render(
    <TooltipProvider delayDuration={0}>
      <NotesSidebar
        notes={notes}
        selectedNote={null}
        notesLoading={false}
        notesSyncError={null}
        isCreating={false}
        isMobileEditorOpen={false}
        listRef={{ current: null }}
        onCreateNote={vi.fn()}
        onSelectNote={vi.fn()}
        onDeleteNote={vi.fn()}
      />
    </TooltipProvider>,
  );
}

function visibleTitles() {
  return screen
    .getAllByRole("button", { name: /^Open note: / })
    .map((el) => el.getAttribute("aria-label")!.replace("Open note: ", ""));
}

describe("Notes title sorting", () => {
  it("orders by the displayed title in both directions with stable ties", async () => {
    const user = userEvent.setup();
    renderSidebar();
    const select = screen.getByLabelText("Sort notes");

    await user.selectOptions(select, "title_asc");
    const asc = visibleTitles();
    expect(asc).toEqual([
      "_punctuation",
      "bravo",
      "Quantum",
      "Untitled Note",
      "Untitled Note",
      "untitled-ish",
      "Uranium",
      "Zulu first line",
    ]);
    const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
    for (let i = 1; i < asc.length; i += 1) {
      expect(collator.compare(asc[i - 1]!, asc[i]!)).toBeLessThanOrEqual(0);
    }

    await user.selectOptions(select, "title_desc");
    const desc = visibleTitles();
    for (let i = 1; i < desc.length; i += 1) {
      expect(collator.compare(desc[i - 1]!, desc[i]!)).toBeGreaterThanOrEqual(0);
    }
    expect(desc[0]).toBe("Zulu first line");
  });

  it("exposes a single level-one heading", () => {
    renderSidebar();
    expect(screen.queryAllByRole("heading", { level: 1 })).toHaveLength(0);
    expect(screen.getByRole("heading", { level: 2, name: "Notes list" })).toBeInTheDocument();
  });
});
