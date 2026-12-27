import { describe, it, expect, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BibTeXImportTab } from "../../components/entities/AddPaperTabs/BibTeXImportTab";
import type { BibTeXEntry } from "../../utils/bibtexParser";
import { useAppStore } from "../../store/appStore";
import { classifyImportRows } from "../../utils/importPreflight";

const entries: BibTeXEntry[] = [
  { id: "t1", type: "article", title: "Titled Paper", authors: ["Smith, J."] },
  { id: "u1", type: "article", authors: ["Doe, J."] },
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

  it("renders a role=status parse-warnings note for renamed duplicate keys", () => {
    renderTab({ parseWarnings: { duplicateKeys: ["dup"], stringYears: [] } });
    const note = screen.getByRole("status");
    expect(note.textContent).toMatch(/duplicate entry key\(s\) renamed/);
    expect(note.textContent).toMatch(/dup/);
  });

  it("blocks replacement file, DOI lookup and row selection during an import", async () => {
    const upload = vi.fn(), lookup = vi.fn(), toggle = vi.fn();
    renderTab({ loading: true, onFileSelect: upload, onLookupDois: lookup, toggleEntrySelection: toggle });
    expect(screen.getByLabelText(/Upload BibTeX/)).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Or paste DOIs/), "10.1234/a");
    expect(screen.getByRole("button", { name: "Look up DOIs" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Titled Paper/ })).toBeDisabled();
    expect(upload).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
    expect(toggle).not.toHaveBeenCalled();
  });

  it("clears the pasted DOI text on even a batched account ABA", async () => {
    useAppStore.setState({ user: { id: "a" } as never });
    renderTab({ onLookupDois: vi.fn() });
    const input = screen.getByLabelText(/Or paste DOIs/);
    await userEvent.type(input, "10.1234/a");
    act(() => {
      useAppStore.setState({ user: { id: "b" } as never });
      useAppStore.setState({ user: { id: "a" } as never });
    });
    expect(input).toHaveValue("");
  });

  it("renders no warnings note when warning lists are empty", () => {
    renderTab({ parseWarnings: { duplicateKeys: [], stringYears: [] } });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
