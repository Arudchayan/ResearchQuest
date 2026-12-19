import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PaperDetailView } from "../../components/entities/PaperDetailView";
import { TooltipProvider } from "../../components/ui/tooltip";
import { useAppStore } from "../../store/appStore";
import type { Paper } from "../../types/database";

vi.mock("../../components/topics/TopicSelector", () => ({
  TopicSelector: () => <div>Topics</div>,
}));
vi.mock("../../components/ui/ConfirmDialog", () => ({ ConfirmDialog: () => null }));
vi.mock("../../components/papers/CitationDialog", () => ({ CitationDialog: () => null }));
vi.mock("../../hooks/usePaperLinkedNote", () => ({
  usePaperLinkedNote: () => ({
    createPaperLinkedNote: vi.fn(),
    isCreatingLinkedNote: false,
  }),
}));

const base = {
  user_id: "user1",
  authors: ["Author A"],
  status: "To Read" as const,
  created_at: "2023-01-01T00:00:00Z",
  updated_at: "2023-01-01T00:00:00Z",
};
const paper: Paper = { ...base, id: "p1", title: "No DOI yet", source_url: "https://old.example.com/p" };
const other: Paper = { ...base, id: "p2", title: "Has DOI", doi: "10.5555/taken" };

describe("PaperDetailView DOI and source URL editing", () => {
  const onUpdate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    onUpdate.mockResolvedValue(true);
    useAppStore.setState({ papers: [paper, other] });
  });

  const openEditor = () => {
    render(
      <TooltipProvider>
        <PaperDetailView paper={paper} onUpdate={onUpdate} />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
  };

  it("sends a new DOI and corrected source URL together", async () => {
    openEditor();
    fireEvent.change(screen.getByLabelText("DOI"), { target: { value: " 10.1234/New.One " } });
    fireEvent.change(screen.getByLabelText("Source URL"), {
      target: { value: "https://new.example.com/p" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate.mock.calls[0]![1]).toMatchObject({
      doi: "10.1234/New.One",
      source_url: "https://new.example.com/p",
    });
  });

  it("only sends identifiers that changed", async () => {
    openEditor();
    fireEvent.change(screen.getByRole("textbox", { name: "Paper title" }), {
      target: { value: "Retitled" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    const patch = onUpdate.mock.calls[0]![1];
    expect(Object.hasOwn(patch, "doi")).toBe(false);
    expect(Object.hasOwn(patch, "source_url")).toBe(false);
  });

  it("rejects a DOI another paper already uses and saves nothing", async () => {
    openEditor();
    fireEvent.change(screen.getByLabelText("DOI"), {
      target: { value: "https://doi.org/10.5555/TAKEN" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This paper (DOI) is already in your library",
    );
    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.getByLabelText("DOI")).toBeInvalid();
  });

  it("rejects a malformed DOI and an unsafe URL", async () => {
    openEditor();
    fireEvent.change(screen.getByLabelText("DOI"), { target: { value: "not-a-doi" } });
    fireEvent.change(screen.getByLabelText("Source URL"), {
      target: { value: "javascript:alert(1)" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText(/Invalid DOI format/)).toBeInTheDocument();
    expect(screen.getByText(/Invalid URL protocol/)).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("clears the source URL with null", async () => {
    openEditor();
    fireEvent.change(screen.getByLabelText("Source URL"), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate.mock.calls[0]![1].source_url).toBeNull();
  });
});
