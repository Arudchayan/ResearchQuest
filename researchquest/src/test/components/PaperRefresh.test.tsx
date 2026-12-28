import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { usePaperRefresh } from "../../components/papers/usePaperRefresh";
import type { CrossrefPaper, Paper } from "../../types/database";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const paper: Paper = {
  id: "p1",
  user_id: "u1",
  title: "My corrected title",
  authors: ["Ada Lovelace"],
  status: "Reading",
  doi: "10.1000/x",
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};

const provider: CrossrefPaper = {
  doi: "10.1000/x",
  title: "Provider title",
  authors: ["Ada Lovelace"],
  abstract: "",
  publicationDate: null,
  sourceUrl: "",
  containerTitle: "Newer Venue",
  publisher: "",
  type: "",
};

/** The inspector offers this from its More menu; a button is enough to exercise it. */
function RefreshButton(props: Parameters<typeof usePaperRefresh>[0]) {
  const refresh = usePaperRefresh(props);
  if (!refresh) return null;
  return (
    <>
      <button type="button" onClick={refresh.start}>{refresh.loading ? "Looking up…" : "Refresh from DOI"}</button>
      {refresh.dialog}
    </>
  );
}

describe("refreshing a paper from its DOI", () => {
  const lookup = vi.fn();
  const onUpdate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    lookup.mockResolvedValue(provider);
    onUpdate.mockResolvedValue(true);
  });

  it("applies the accepted venue and leaves the declined title alone", async () => {
    render(<RefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />);
    await userEvent.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    const dialog = await screen.findByRole("dialog", { name: "Refresh from DOI" });
    expect(lookup).toHaveBeenCalledWith("10.1000/x");
    expect(within(dialog).getByRole("checkbox", { name: /Title/ })).not.toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: /Venue/ })).toBeChecked();

    await userEvent.click(within(dialog).getByRole("button", { name: "Apply selected" }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate).toHaveBeenCalledWith("p1", { venue: "Newer Venue" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("says a paper was retracted, even when nothing else changed", async () => {
    lookup.mockResolvedValue({
      ...provider,
      title: paper.title,
      containerTitle: "",
      notices: [{ type: "retraction", about: "this-work", doi: "10.1000/notice" }],
    });
    render(<RefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />);
    await userEvent.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    const dialog = await screen.findByRole("dialog", { name: "Refresh from DOI" });
    expect(within(dialog).getByRole("list", { name: "Publication notices" })).toHaveTextContent("Retracted.");
    expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Read the notice" })).toHaveAttribute("href", "https://doi.org/10.1000/notice");
  });

  it("fills in the volume, issue and pages it was saved without", async () => {
    lookup.mockResolvedValue({ ...provider, volume: "35", issue: "2", pages: "1-14" });
    render(<RefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />);
    await userEvent.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    await userEvent.click(await screen.findByRole("button", { name: "Apply selected" }));
    expect(onUpdate).toHaveBeenCalledWith("p1", expect.objectContaining({ volume: "35", issue: "2", pages: "1-14" }));
  });

  it("replaces an existing value only when its box is ticked", async () => {
    render(<RefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />);
    await userEvent.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("checkbox", { name: /Title/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Apply selected" }));
    await waitFor(() =>
      expect(onUpdate).toHaveBeenCalledWith("p1", { title: "Provider title", venue: "Newer Venue" }),
    );
  });

  it("changes nothing on cancel", async () => {
    render(<RefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />);
    await userEvent.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it.each([
    { id: "p1", doi: "10.1000/new" },
    { id: "p2", doi: "10.1000/x" },
  ])("discards a delayed lookup when the selection changes to $id / $doi", async (identity) => {
    let resolve!: (value: CrossrefPaper) => void;
    lookup.mockReturnValueOnce(new Promise<CrossrefPaper>((done) => { resolve = done; }));
    const { rerender } = render(
      <RefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    rerender(<RefreshButton paper={{ ...paper, ...identity }} lookupDoi={lookup} onUpdate={onUpdate} />);
    await act(async () => { resolve(provider); });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Refresh from DOI" })).toBeEnabled();
  });

  it("uses the latest venue when a same-DOI lookup comes back", async () => {
    let resolve!: (value: CrossrefPaper) => void;
    lookup.mockReturnValueOnce(new Promise<CrossrefPaper>((done) => { resolve = done; }));
    const { rerender } = render(
      <RefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    rerender(<RefreshButton paper={{ ...paper, venue: "Newly curated venue" }} lookupDoi={lookup} onUpdate={onUpdate} />);
    await act(async () => { resolve(provider); });

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Now: Newly curated venue")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: /Venue/ })).not.toBeChecked();
    expect(within(dialog).getByRole("button", { name: "Apply selected" })).toBeDisabled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("rejects a selected field edited while the preview was open", async () => {
    const { rerender } = render(
      <RefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("checkbox", { name: /Venue/ })).toBeChecked();
    rerender(<RefreshButton paper={{ ...paper, venue: "Newly curated venue" }} lookupDoi={lookup} onUpdate={onUpdate} />);
    await userEvent.click(within(dialog).getByRole("button", { name: "Apply selected" }));

    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("preserves intervening edits to unselected fields", async () => {
    const { rerender } = render(
      <RefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    const dialog = await screen.findByRole("dialog");
    rerender(<RefreshButton paper={{ ...paper, title: "New title from another tab" }} lookupDoi={lookup} onUpdate={onUpdate} />);
    await userEvent.click(within(dialog).getByRole("button", { name: "Apply selected" }));

    expect(onUpdate).toHaveBeenCalledExactlyOnceWith("p1", { venue: "Newer Venue" });
  });

  it("renders nothing without a DOI or a lookup", () => {
    const { rerender } = render(
      <RefreshButton paper={{ ...paper, doi: undefined }} lookupDoi={lookup} onUpdate={onUpdate} />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    rerender(<RefreshButton paper={paper} onUpdate={onUpdate} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
