import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, expect, it, vi } from "vitest";
import { PaperInspector } from "../../components/papers/PaperInspector";
import { createLibraryList } from "../../lib/libraryList";
import { answerLeaving } from "../../lib/unsavedText";
import { useAppStore } from "../../store/appStore";
import type { Paper } from "../../types/database";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));

const PAPER = {
  id: "p", user_id: "user-1", title: "Paper", authors: ["Ada Lovelace"], abstract: "Old", status: "To Read", topic_ids: [],
  doi: null, source_url: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
} as unknown as Paper;
const papers = useAppStore.getState;
const list = () => createLibraryList<Paper>({
  table: "papers", ownerId: "user-1", isActive: () => true,
  getItems: () => papers().papers, setItems: papers().setPapers, setLoading: () => undefined,
  getSelected: () => papers().selectedPaper, setSelected: papers().setSelectedPaper,
});
const update = vi.fn().mockResolvedValue(false);
function Open() {
  const paper = useAppStore((state) => state.selectedPaper);
  return paper && <PaperInspector paper={paper} onClose={vi.fn()} onUpdate={update} onDelete={vi.fn()} onLookupDoi={vi.fn()} />;
}

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ papers: [PAPER], selectedPaper: PAPER });
});

it("closes a record that another device deleted", async () => {
  render(<Open />);
  await act(async () => { list().remove("p"); });
  expect(papers().selectedPaper).toBeNull();
  expect(toast.warning).not.toHaveBeenCalled();
});

it("keeps the form and its text when the record is deleted under it, until the form is closed", async () => {
  render(<Open />);
  await userEvent.click(screen.getByRole("button", { name: "Edit paper" }));
  await userEvent.type(screen.getByLabelText("Abstract"), " and new");
  await act(async () => { list().remove("p"); });

  expect(papers().papers).toEqual([]);
  expect(screen.getByLabelText("Abstract")).toHaveValue("Old and new");
  expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("This paper was deleted"), expect.anything());

  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(screen.getByLabelText("Abstract")).toHaveValue("Old and new");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  act(() => answerLeaving(true));
  await waitFor(() => expect(papers().selectedPaper).toBeNull());
  expect(toast.dismiss).toHaveBeenCalled();
});

it("leaves the record open when it was brought back before the form closed", async () => {
  render(<Open />);
  await userEvent.click(screen.getByRole("button", { name: "Edit paper" }));
  await userEvent.type(screen.getByLabelText("Abstract"), " and new");
  const papersList = list();
  await act(async () => { papersList.remove("p"); });
  await act(async () => { papersList.receive({ ...PAPER, updated_at: "2026-12-02T00:00:00Z" }, true); });
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  act(() => answerLeaving(true));
  expect(screen.queryByRole("textbox", { name: "Abstract" })).toBeNull();
  expect(papers().selectedPaper).toMatchObject({ id: "p" });
});
