import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AddPaperView } from "../../components/entities/AddPaperView";
import { useAppStore } from "../../store/appStore";
import { TooltipProvider } from "../../components/ui/tooltip";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
    warning: vi.fn(),
  },
}));

const mockCrossrefPaper = {
  title: "Wrapper Paper",
  authors: ["Author One", "Author Two"],
  doi: "10.1234/wrapper",
};

function renderView(overrides: {
  onAdd?: any;
  searchByDOI?: any;
  searchByQuery?: any;
} = {}) {
  const onAdd = overrides.onAdd ?? vi.fn().mockResolvedValue({ id: "p1" });
  const searchByDOI = overrides.searchByDOI ?? vi.fn();
  const searchByQuery = overrides.searchByQuery ?? vi.fn();
  render(
    <TooltipProvider delayDuration={0}>
      <AddPaperView
        onAdd={onAdd}
        searchByDOI={searchByDOI}
        searchByQuery={searchByQuery}
      />
    </TooltipProvider>,
  );
  return { onAdd, searchByDOI, searchByQuery };
}

describe("AddPaperView tab-reset parity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ selectedPaper: null });
  });

  it("clicking a tab clears search errors, results, and keeps text inputs", async () => {
    const { searchByDOI } = renderView({
      searchByDOI: vi.fn().mockResolvedValue(mockCrossrefPaper),
    });

    const doiInput = screen.getByLabelText("DOI or arXiv link");
    await userEvent.type(doiInput, "10.1234/wrapper");
    await userEvent.click(screen.getByRole("button", { name: "Look up" }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Add to library" }),
      ).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("tab", { name: "By hand" }));
    await userEvent.click(screen.getByRole("tab", { name: "DOI or link" }));

    // Result cleared, typed DOI kept.
    expect(
      screen.queryByRole("button", { name: "Add to library" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("DOI or arXiv link")).toHaveValue(
      "10.1234/wrapper",
    );
    expect(searchByDOI).toHaveBeenCalledTimes(1);
  });

  it("keyboard tab switch clears errors exactly like a click", async () => {
    renderView({ searchByDOI: vi.fn().mockResolvedValue(null) });

    await userEvent.type(
      screen.getByLabelText("DOI or arXiv link"),
      "10.1234/missing",
    );
    await userEvent.click(screen.getByRole("button", { name: "Look up" }));
    await waitFor(() => {
      expect(screen.getByText(/paper not found/i)).toBeInTheDocument();
    });

    fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight" });

    await waitFor(() => {
      expect(screen.queryByText(/paper not found/i)).not.toBeInTheDocument();
    });
    expect(screen.getByRole("tab", { name: "Search" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("keyboard tab switch also clears manual field errors", async () => {
    renderView();
    await userEvent.click(screen.getByRole("tab", { name: "By hand" }));
    const form = screen
      .getByRole("button", { name: /^add paper$/i })
      .closest("form")!;
    fireEvent.submit(form);
    await waitFor(() => {
      expect(screen.getByText("Title is required")).toBeInTheDocument();
    });

    fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowLeft" });

    await waitFor(() => {
      expect(screen.queryByText("Title is required")).not.toBeInTheDocument();
    });
  });
});
