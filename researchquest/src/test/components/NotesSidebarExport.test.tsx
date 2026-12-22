import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NotesSidebar } from "../../components/notes/NotesSidebar";
import { TooltipProvider } from "../../components/ui/tooltip";
import { downloadFile } from "../../utils/export";
import type { Note } from "../../types/database";

vi.mock("../../components/ui/LibraryLoadOlder", () => ({ LibraryLoadOlder: () => null }));
vi.mock("../../utils/export", async (original) => ({ ...(await original<object>()), downloadFile: vi.fn() }));
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 100,
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, key: index, start: index * 100, size: 100 })),
    measureElement: () => undefined,
  }),
}));

const notes = [1, 2, 3, 4, 5].map((n) => ({
  id: `export-${n}`,
  user_id: "u",
  title: `Matching ${n}`,
  markdown_body: "body",
  tags: [],
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
})) as Note[];

async function exportJson(user: ReturnType<typeof userEvent.setup>, scope?: RegExp) {
  await user.click(screen.getByRole("button", { name: "Export notes" }));
  if (scope) await user.click(screen.getByRole("menuitemradio", { name: scope }));
  await user.click(screen.getByRole("menuitem", { name: "JSON (.json)" }));
  const content = vi.mocked(downloadFile).mock.lastCall![0] as string;
  return (JSON.parse(content) as Note[]).map((note) => note.id).sort();
}

describe("Notes selected export", () => {
  it("exports the two chosen notes, keeps them when filtered out, and leaves the default export whole", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <NotesSidebar notes={notes} selectedNote={null} notesLoading={false} notesSyncError={null} isCreating={false}
          isMobileEditorOpen={false} listRef={null} onCreateNote={vi.fn()} onSelectNote={vi.fn()} onDeleteNote={vi.fn()}
          onArchiveNote={vi.fn()} onUnarchiveNote={vi.fn()} onDuplicateNote={vi.fn()} onStartTemplate={vi.fn()} onImportMarkdown={vi.fn()} />
      </TooltipProvider>,
    );
    await user.click(screen.getByRole("checkbox", { name: "Select Matching 2 for export" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Matching 4 for export" }));

    expect(await exportJson(user)).toHaveLength(5);
    expect(await exportJson(user, /^Selected: 2 notes/)).toEqual(["export-2", "export-4"]);

    // A selected note outside the current search stays named and exported.
    await user.type(screen.getByLabelText("Search notes"), "Matching 2");
    const listed = within(screen.getByRole("list", { name: "Selected notes", hidden: true }));
    expect(listed.getAllByRole("listitem", { hidden: true })).toHaveLength(2);
    expect(await exportJson(user, /^Selected: 2 notes/)).toEqual(["export-2", "export-4"]);

    await user.click(listed.getByRole("checkbox", { name: "Matching 4", hidden: true }));
    expect(await exportJson(user, /^Selected: 1 note$/)).toEqual(["export-2"]);

    await user.click(screen.getByRole("button", { name: "Clear selection" }));
    await user.click(screen.getByRole("button", { name: "Export notes" }));
    expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "JSON (.json)" })).toBeInTheDocument();
  });
});
