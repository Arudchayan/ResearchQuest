import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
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

const paper: Paper = {
  id: "p1",
  user_id: "user1",
  title: "Original",
  authors: ["Doe, John", "García, Ana"],
  abstract: "Old abstract",
  status: "To Read",
  created_at: "2023-01-01T00:00:00Z",
  updated_at: "2023-01-01T00:00:00Z",
};

describe("PaperDetailView edit drafts and authors", () => {
  const onUpdate = vi.fn();
  const ui = (p: Paper) => (
    <TooltipProvider>
      <PaperDetailView paper={p} onUpdate={onUpdate} />
    </TooltipProvider>
  );

  beforeEach(() => {
    vi.clearAllMocks();
    onUpdate.mockResolvedValue(true);
    useAppStore.setState({ papers: [paper] });
  });

  it("keeps comma-form authors unchanged when only the title is edited", async () => {
    render(ui(paper));
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    expect((screen.getByLabelText("Authors") as HTMLInputElement).value).toBe(
      "Doe, John; García, Ana",
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Paper title" }), {
      target: { value: "Retitled" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate.mock.calls[0]![1]).toEqual({ title: "Retitled" });
  });

  it("splits edited authors on semicolons only", async () => {
    render(ui(paper));
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    fireEvent.change(screen.getByLabelText("Authors"), {
      target: { value: "Roe, Jane; Poe, Ed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate.mock.calls[0]![1]).toEqual({
      authors: ["Roe, Jane", "Poe, Ed"],
    });
  });

  it("keeps the draft and does not revert a concurrent status change", async () => {
    const { rerender } = render(ui(paper));
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    fireEvent.change(screen.getByPlaceholderText("Enter or paste the paper's abstract..."), { target: { value: "Draft abstract" } });

    rerender(ui({ ...paper, status: "Read", authors: [...paper.authors] }));
    expect((screen.getByPlaceholderText("Enter or paste the paper's abstract...") as HTMLTextAreaElement).value).toBe(
      "Draft abstract",
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate.mock.calls[0]![1]).toEqual({ abstract: "Draft abstract" });
  });

  it("sends only the edited abstract even when a newer title, DOI and URL arrive", async () => {
    const saved = { ...paper, doi: "10.1234/old", source_url: "https://example.com/old" };
    const { rerender } = render(ui(saved));
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    fireEvent.change(screen.getByPlaceholderText("Enter or paste the paper's abstract..."), { target: { value: "Edited abstract" } });
    rerender(ui({ ...saved, title: "New title", doi: "10.1234/new", source_url: "https://example.com/new" }));

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledExactlyOnceWith("p1", { abstract: "Edited abstract" }, {}, saved));
  });

  it("sends DOI and URL clears with the values they were cleared from, not newer saved ones", async () => {
    const saved = { ...paper, doi: "10.1234/old", source_url: "https://example.com/old" };
    const { rerender } = render(ui(saved));
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    fireEvent.change(screen.getByLabelText("DOI"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Source URL"), { target: { value: "" } });
    rerender(ui({ ...saved, title: "New title", doi: "10.1234/new", source_url: "https://example.com/new" }));

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledExactlyOnceWith("p1", { doi: null, source_url: null }, {}, saved));
  });

  it("closes an unchanged edit without a write after realtime changes", () => {
    const { rerender } = render(ui(paper));
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    rerender(ui({ ...paper, title: "New title", doi: "10.1234/new", source_url: "https://example.com/new" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByRole("button", { name: "Edit paper" })).toBeVisible();
    expect(onUpdate).not.toHaveBeenCalled();
  });


  it("keeps a reopened same-paper edit open when the earlier save finishes", async () => {
    let finish!: (ok: boolean) => void;
    onUpdate.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const { rerender } = render(ui(paper));
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Paper title" }), { target: { value: "First saved title" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith("p1", { title: "First saved title" }, {}, paper);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    fireEvent.change(screen.getByPlaceholderText("Enter or paste the paper's abstract..."), { target: { value: "New unsaved abstract" } });

    rerender(ui({ ...paper, title: "First saved title" }));
    await act(async () => { finish(true); });
    expect(screen.getByRole("button", { name: "Save changes" })).toBeVisible();
    expect(screen.getByPlaceholderText("Enter or paste the paper's abstract...")).toHaveValue("New unsaved abstract");
  });

});
