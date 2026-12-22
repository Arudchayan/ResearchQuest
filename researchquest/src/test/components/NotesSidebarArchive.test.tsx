import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../../components/ui/tooltip";
import { NotesSidebar } from "../../components/notes/NotesSidebar";
import type { Note } from "../../types/database";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () => Array.from({ length: count }, (_, i) => ({ index: i, key: i, size: 152, start: i * 152, lane: 0 })),
    getTotalSize: () => count * 152,
    measure: () => {},
    measureElement: () => {},
    scrollToIndex: () => {},
  }),
}));

const base = { user_id: "u1", tags: [] as string[], created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" };
const active: Note = { ...base, id: "a1", title: "Active note", markdown_body: "live" };
const archived: Note = { ...base, id: "z1", title: "Shelved note", markdown_body: "old", tags: ["old"], archived_at: "2026-12-03T00:00:00Z" };

function renderSidebar(overrides: Partial<React.ComponentProps<typeof NotesSidebar>> = {}) {
  const handlers = { onArchiveNote: vi.fn(), onUnarchiveNote: vi.fn(), onDeleteNote: vi.fn(), onSelectNote: vi.fn(), onCreateNote: vi.fn(), onDuplicateNote: vi.fn(), onStartTemplate: vi.fn(), onImportMarkdown: vi.fn() };
  render(
    <TooltipProvider>
      <NotesSidebar
        notes={[active, archived]}
        selectedNote={null}
        notesLoading={false}
        notesSyncError={null}
        isCreating={false}
        isMobileEditorOpen={false}
        listRef={null}
        {...handlers}
        {...overrides}
      />
    </TooltipProvider>,
  );
  return handlers;
}

describe("NotesSidebar archive (#1135)", () => {
  it("lists only active notes by default and counts the archived ones", () => {
    renderSidebar();
    expect(screen.getByRole("button", { name: "Open note: Active note" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open note: Shelved note" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Archived (1)" })).toBeInTheDocument();
    // Tags of archived notes are not offered in the active list.
    expect(screen.queryByRole("button", { name: "Filter notes by tag old" })).not.toBeInTheDocument();
  });

  it("archives from the card and offers an explicit Restore in the archive", () => {
    const handlers = renderSidebar();
    fireEvent.click(screen.getByRole("button", { name: "Archive note" }));
    expect(handlers.onArchiveNote).toHaveBeenCalledWith("a1");

    fireEvent.click(screen.getByRole("button", { name: "Archived (1)" }));
    expect(screen.getByRole("button", { name: "Open note: Shelved note" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open note: Active note" })).not.toBeInTheDocument();
    const row = screen.getByRole("listitem");
    expect(within(row).getByText("Archived")).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Restore note" }));
    expect(handlers.onUnarchiveNote).toHaveBeenCalledWith("z1");
  });

  it("shows an empty archive with a way back", () => {
    renderSidebar({ notes: [active] });
    fireEvent.click(screen.getByRole("button", { name: "Archived (0)" }));
    expect(screen.getByRole("heading", { name: "No archived notes" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show active notes" }));
    expect(screen.getByRole("button", { name: "Open note: Active note" })).toBeInTheDocument();
  });

  it("switches to the archive when an archived note is open", () => {
    renderSidebar({ selectedNote: archived });
    expect(screen.getByRole("button", { name: "Open note: Shelved note" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Archived (1)" })).toHaveAttribute("aria-pressed", "true");
  });
});
