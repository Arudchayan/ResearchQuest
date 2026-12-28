import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BibTeXImportTab } from "../../components/entities/AddPaperTabs/BibTeXImportTab";
import type { ImportEntry } from "../../utils/referenceImport";
import { classifyImportRows } from "../../utils/importPreflight";

const entries: ImportEntry[] = [
  { id: "t1", draft: { title: "Titled Paper", authors: ["Smith, J."] } },
  { id: "u1", draft: { title: "", authors: ["Doe, J."] } },
];

function renderTab(overrides: Partial<Parameters<typeof BibTeXImportTab>[0]> = {}) {
  return render(
    <BibTeXImportTab
      onFileSelect={vi.fn()}
      onImport={vi.fn().mockResolvedValue(undefined)}
      loading={false}
      error=""
      rows={classifyImportRows(entries, [])}
      selectedEntryIds={new Set(["t1"])}
      toggleEntrySelection={vi.fn()}
      importProgress={null}
      {...overrides}
    />
  );
}

describe("BibTeXImportTab", () => {
  it("renders a Missing title badge for untitled entries", () => {
    renderTab();
    expect(screen.getByText("Missing title")).toBeInTheDocument();
    expect(screen.getByText("Untitled")).toBeInTheDocument();
  });

  it("disables selection for untitled entries (id-based, no opt-in to junk)", async () => {
    const toggle = vi.fn();
    const { container } = renderTab({ toggleEntrySelection: toggle });
    const untitledBox = container.querySelector("#bibtex-entry-u1") as HTMLInputElement;
    expect(untitledBox).not.toBeNull();
    expect(untitledBox.disabled).toBe(true);
    await userEvent.click(untitledBox);
    expect(toggle).not.toHaveBeenCalled();
  });

  it("renders a role=status stats banner when importStats is present", () => {
    renderTab({ importStats: { success: 1, failed: 1 } });
    const banner = screen.getByRole("status");
    expect(banner).toBeInTheDocument();
    expect(banner.textContent).toMatch(/1 of 2/);
  });

  it("renders no stats banner when importStats is absent", () => {
    renderTab({ importStats: null });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows what concerns the whole file, and nothing when there is nothing", () => {
    const { unmount } = renderTab({ parseWarnings: ["Keys used more than once: “dup”."] });
    expect(screen.getByRole("status")).toHaveTextContent("Keys used more than once: “dup”.");
    unmount();
    renderTab({ parseWarnings: [] });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("lists what an entry loses beside it, and describes its checkbox with it", () => {
    const noted: ImportEntry[] = [
      { ...entries[0]!, notes: ["Not imported: keywords, access date."] },
      { id: "t2", draft: { title: "Whole Paper", authors: [] } },
    ];
    renderTab({ rows: classifyImportRows(noted, []) });
    expect(screen.getByRole("checkbox", { name: /Titled Paper/ })).toHaveAccessibleDescription(
      "Not imported: keywords, access date.",
    );
    expect(screen.getByRole("checkbox", { name: /Whole Paper/ })).not.toHaveAccessibleDescription();
    expect(screen.getByText(/^1 entry has details to check/)).toBeInTheDocument();
  });
});
