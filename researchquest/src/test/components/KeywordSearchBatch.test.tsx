import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddPaperView } from "../../components/entities/AddPaperView";
import { TooltipProvider } from "../../components/ui/tooltip";
import { useAppStore } from "../../store/appStore";
import type { CreatePapersOptions } from "../../hooks/usePapers";
import type { CrossrefPaper, Paper, PaperDraft, UserProfile } from "../../types/database";

const work = (title: string, doi = `10.5555/${title.toLowerCase()}`): CrossrefPaper => ({
  title, doi, authors: ["Author Example"], abstract: "", publicationDate: 2025,
  sourceUrl: `https://doi.org/${doi}`, containerTitle: "Fixture journal", publisher: "Fixture", type: "journal-article",
});
const A = work("Alpha"), B = work("Beta"), C = work("Gamma"), D = work("Existing");
const owner = (id: string) => ({ id } as UserProfile);
const existing = { id: "existing", user_id: "A", doi: D.doi, title: D.title, authors: D.authors } as Paper;

beforeEach(() => useAppStore.setState({ user: owner("A"), currentView: "papers", papers: [existing] }));

async function setup(add: (drafts: PaperDraft[], options?: CreatePapersOptions) => Promise<Paper[]>) {
  const user = userEvent.setup();
  const single = vi.fn().mockResolvedValue(null);
  const search = vi.fn().mockImplementation((_query, options) =>
    Promise.resolve(options.offset ? { papers: [B, C, D], nextOffset: null } : { papers: [A, B], nextOffset: 2 }));
  render(<TooltipProvider><AddPaperView onAdd={single} onAddBatch={add}
    searchByDOI={vi.fn()} searchByQuery={search} /></TooltipProvider>);
  await user.click(screen.getByRole("tab", { name: "Keyword Search" }));
  const query = screen.getByLabelText("Search by Keywords or Title");
  await user.type(query, "literature{Enter}");
  await user.click(await screen.findByRole("button", { name: "Select multiple papers" }));
  return { user, single, search, query };
}

describe("keyword search selection and batch save", () => {
  it("reviews only selected works across pages, with duplicate/existing rows and failed-only retry", async () => {
    const calls: Array<{ drafts: PaperDraft[]; ids: string[] }> = [];
    const add = vi.fn(async (drafts: PaperDraft[], options?: CreatePapersOptions) => {
      calls.push({ drafts, ids: options?.ids ?? [] });
      drafts.forEach((draft, i) => options?.onRow?.(i, { outcome: draft.title === C.title && calls.length === 1 ? "failed" : "imported", paperId: options?.ids?.[i] }));
      return [];
    });
    const { user, single, search } = await setup(add);
    expect(screen.getByRole("button", { name: "Save selected papers (0)" })).toBeDisabled();
    const checkbox = (paper: CrossrefPaper) => screen.getByRole("checkbox", { name: `Select ${paper.title}` });
    await user.click(checkbox(A));
    await user.click(checkbox(B));
    await user.click(screen.getByRole("button", { name: "Load more results" }));
    await screen.findByRole("checkbox", { name: "Select Gamma" });
    expect(screen.getAllByRole("checkbox", { name: "Select Beta" })).toHaveLength(1);
    expect(checkbox(D)).toBeDisabled();
    await user.click(checkbox(C));
    await user.click(screen.getByRole("button", { name: "Remove Beta from selection" }));
    expect(checkbox(A)).toBeChecked();
    expect(checkbox(B)).not.toBeChecked();
    expect(checkbox(C)).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Save selected papers (2)" }));
    await screen.findByRole("button", { name: "Retry failed papers (1)" });
    expect(calls[0].drafts.map(row => row.title)).toEqual([A.title, C.title]);
    expect(checkbox(A)).toBeDisabled();
    expect(checkbox(C)).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Retry failed papers (1)" }));
    await screen.findByText("2 saved, 0 already in library, 0 invalid, 0 failed.");
    expect(calls[1].drafts.map(row => row.title)).toEqual([C.title]);
    expect(calls[1].ids).toEqual([calls[0].ids[1]]);
    expect(single).not.toHaveBeenCalled();
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("rechecks a DOI added elsewhere and never submits the duplicate", async () => {
    const add = vi.fn(async () => []);
    const { user } = await setup(add);
    await user.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    act(() => useAppStore.setState({ papers: [...useAppStore.getState().papers, { ...existing, id: "new-a", doi: A.doi }] }));
    await user.click(screen.getByRole("button", { name: "Save selected papers (1)" }));
    await screen.findByText("0 saved, 1 already in library, 0 invalid, 0 failed.");
    expect(add).not.toHaveBeenCalled();
  });

  it("retires selection when cancelling or editing the query and returns to single mode", async () => {
    const add = vi.fn(async () => []);
    const { user, query } = await setup(add);
    await user.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    await user.click(screen.getByRole("button", { name: "Cancel selection" }));
    expect(screen.queryByRole("checkbox", { name: "Select Alpha" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select multiple papers" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Beta" }));
    await user.type(query, " new");
    expect(screen.queryByRole("button", { name: /Save selected papers/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Select multiple papers" })).not.toBeInTheDocument();
    expect(add).not.toHaveBeenCalled();
  });

  it("retires an A→B→A owner lifetime before confirm, even without a committed render", async () => {
    const add = vi.fn(async () => []);
    const { user } = await setup(add);
    await user.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    const confirm = screen.getByRole("button", { name: "Save selected papers (1)" });
    act(() => {
      useAppStore.setState({ user: owner("B") });
      useAppStore.setState({ user: owner("A") });
      confirm.click();
    });
    expect(add).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Save selected papers/ })).not.toBeInTheDocument();
  });

  it("suppresses stale batch receipts after account switch and never retries for the new owner", async () => {
    let finish!: () => void;
    const add = vi.fn((_drafts: PaperDraft[], options?: CreatePapersOptions) => new Promise<Paper[]>(resolve => {
      finish = () => { options?.onRow?.(0, { outcome: "imported", paperId: "old-owner" }); resolve([]); };
    }));
    const { user } = await setup(add);
    await user.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    await user.click(screen.getByRole("button", { name: "Save selected papers (1)" }));
    expect(add).toHaveBeenCalledTimes(1);
    act(() => useAppStore.setState({ user: owner("B"), papers: [] }));
    await act(async () => finish());
    await waitFor(() => expect(screen.queryByText(/1 saved, 0 already/)).not.toBeInTheDocument());
    expect(add).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /Retry failed papers/ })).not.toBeInTheDocument();
  });
});
