import { render, screen, fireEvent, within } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { CitationPicker } from "../../components/editor/CitationPicker";

// Mock dependencies
vi.mock("../../store/appStore", () => {
  return {
    useAppStore: vi.fn((selector) => {
      if (typeof selector === "function") {
        return selector({ user: { id: "test-user" } });
      }
      return { user: { id: "test-user" } };
    }),
  };
});

vi.mock("zustand/react/shallow", () => ({
  useShallow: (fn: any) => fn,
}));

const mockPapers = [
  {
    id: "paper-1",
    title: "Quantum Computing",
    authors: ["Smith, John", "Doe, Jane"],
    publication_date: "2023-01-01",
    doi: "10.1000/1",
    source_url: "https://example.com/1",
  },
  {
    id: "paper-2",
    title: "Machine Learning",
    authors: ["Turing, Alan"],
    publication_date: "1950-01-01",
    // No DOI
    source_url: "https://example.com/2",
  },
  { id: "paper-3", title: "Research Methods", authors: ["Miller, Jane"], publication_date: "2024" },
];

vi.mock("../../hooks/usePapers", () => ({
  usePapers: vi.fn(() => ({
    papers: mockPapers,
    loading: false,
  })),
}));

// Mock cmdk components if needed, but usually they render fine in JSDOM if resize observer is mocked
// Mock ResizeObserver
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any;

// Mock scrollIntoView
window.HTMLElement.prototype.scrollIntoView = vi.fn();

// Mock pointer capture methods
window.HTMLElement.prototype.setPointerCapture = vi.fn();
window.HTMLElement.prototype.releasePointerCapture = vi.fn();
window.HTMLElement.prototype.hasPointerCapture = vi.fn();

describe("CitationPicker", () => {
  it("renders papers correctly", () => {
    render(
      <CitationPicker open={true} onOpenChange={vi.fn()} onSelect={vi.fn()} />,
    );

    expect(screen.getByText("Quantum Computing")).toBeInTheDocument();
    expect(screen.getByText("Machine Learning")).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Search papers/i)).toBeInTheDocument();
  });

  it("calls onSelect with formatted citation when paper is clicked", () => {
    const handleSelect = vi.fn();
    render(
      <CitationPicker
        open={true}
        onOpenChange={vi.fn()}
        onSelect={handleSelect}
      />,
    );

    // Click the first paper
    fireEvent.click(screen.getByText("Quantum Computing"));

    // Expected format: [(Smith et al., 2023)](https://doi.org/10.1000/1)
    // Second argument is the library paper so the note can write linked_entity_ids.
    expect(handleSelect).toHaveBeenCalledWith(
      "[(Smith et al., 2023)](https://doi.org/10.1000/1)",
      expect.objectContaining({ id: "paper-1" }),
      false,
      false,
    );
  });

  it("calls onSelect with formatted citation for single author and no DOI", () => {
    const handleSelect = vi.fn();
    render(
      <CitationPicker
        open={true}
        onOpenChange={vi.fn()}
        onSelect={handleSelect}
      />,
    );

    // Click the second paper
    fireEvent.click(screen.getByText("Machine Learning"));

    // Expected format: [(Turing, 1950)](https://example.com/2)
    expect(handleSelect).toHaveBeenCalledWith(
      "[(Turing, 1950)](https://example.com/2)",
      expect.objectContaining({ id: "paper-2" }),
      false,
      false,
    );
  });
  it("selects multiple papers, removes one, adds another, then confirms once in order", () => {
    const onSelect = vi.fn();
    const onSelectCluster = vi.fn().mockReturnValue(true);
    const close = vi.fn();
    render(<CitationPicker open onOpenChange={close} onSelect={onSelect} onSelectCluster={onSelectCluster} hasSelection />);
    fireEvent.click(screen.getByRole("button", { name: "Select multiple papers" }));
    const confirm = screen.getByRole("button", { name: "Insert citation cluster" });
    expect(confirm).toBeDisabled();
    const choose = (title: string) => fireEvent.click(within(screen.getByRole("listbox")).getByText(title));
    choose("Quantum Computing");
    choose("Machine Learning");
    fireEvent.click(screen.getByRole("button", { name: "Remove Machine Learning" }));
    choose("Research Methods");
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
    expect(onSelectCluster).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    expect(onSelectCluster).toHaveBeenCalledTimes(1);
    expect(onSelectCluster).toHaveBeenCalledWith([mockPapers[0], mockPapers[2]], false);
    expect(close).toHaveBeenCalledWith(false);
  });

  it("does not confirm merely by toggling or abandoning cluster mode", () => {
    const onSelect = vi.fn();
    const onSelectCluster = vi.fn();
    render(<CitationPicker open onOpenChange={vi.fn()} onSelect={onSelect} onSelectCluster={onSelectCluster} />);
    fireEvent.click(screen.getByRole("button", { name: "Select multiple papers" }));
    fireEvent.click(within(screen.getByRole("listbox")).getByText("Quantum Computing"));
    fireEvent.click(screen.getByRole("button", { name: "Select multiple papers" }));
    expect(onSelectCluster).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Select multiple papers" }));
    expect(screen.getByRole("button", { name: "Insert citation cluster" })).toBeDisabled();
  });

  it("keeps a rejected cluster selection available without closing or calling the single path", () => {
    const onSelect = vi.fn();
    const onSelectCluster = vi.fn().mockReturnValue(false);
    const close = vi.fn();
    render(<CitationPicker open onOpenChange={close} onSelect={onSelect} onSelectCluster={onSelectCluster} />);
    fireEvent.click(screen.getByRole("button", { name: "Select multiple papers" }));
    fireEvent.click(within(screen.getByRole("listbox")).getByText("Quantum Computing"));
    fireEvent.click(screen.getByRole("button", { name: "Insert citation cluster" }));
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

});
