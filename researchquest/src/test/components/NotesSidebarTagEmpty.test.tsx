import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NotesSidebar } from "../../components/notes/NotesSidebar";
import { TooltipProvider } from "../../components/ui/tooltip";
import type { Note } from "../../types/database";

vi.mock("../../components/ui/LibraryLoadOlder", () => ({ LibraryLoadOlder: () => null }));

function note(id: string, tags: string[]): Note {
  return {
    id,
    user_id: "u",
    title: `Note ${id}`,
    markdown_body: "body",
    tags,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function renderSidebar(notes: Note[]) {
  const ui = (list: Note[]) => (
    <TooltipProvider>
      <NotesSidebar
        notes={list}
        selectedNote={null}
        notesLoading={false}
        notesSyncError={null}
        isCreating={false}
        isMobileEditorOpen={false}
        listRef={null}
        onCreateNote={vi.fn()}
        onSelectNote={vi.fn()}
        onDeleteNote={vi.fn()}
      />
    </TooltipProvider>
  );
  const view = render(ui(notes));
  return { rerender: (list: Note[]) => view.rerender(ui(list)) };
}

describe("NotesSidebar tag filter empty state", () => {
  it("explains that no notes match the tag and clearing it returns the remaining notes", () => {
    const { rerender } = renderSidebar([note("a", ["alpha"]), note("b", [])]);
    fireEvent.click(screen.getByRole("button", { name: "Filter notes by tag alpha" }));

    // The last matching note is removed; the tag filter stays active.
    rerender([note("b", [])]);
    expect(screen.getByRole("heading", { name: "No notes match that tag" })).toBeInTheDocument();
    expect(screen.queryByText("No notes yet")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create Note" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear tag filter" }));
    expect(screen.queryByRole("heading", { name: "No notes match that tag" })).not.toBeInTheDocument();
    expect(screen.queryByText("No notes yet")).not.toBeInTheDocument();
  });
});
