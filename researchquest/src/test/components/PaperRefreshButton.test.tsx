import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PaperRefreshButton } from "../../components/papers/PaperRefreshButton";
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

describe("PaperRefreshButton", () => {
  const lookup = vi.fn();
  const onUpdate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    lookup.mockResolvedValue(provider);
    onUpdate.mockResolvedValue(true);
  });

  it("applies the accepted venue and leaves the declined title alone", async () => {
    render(<PaperRefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />);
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

  it("replaces an existing value only when its box is ticked", async () => {
    render(<PaperRefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />);
    await userEvent.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("checkbox", { name: /Title/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Apply selected" }));
    await waitFor(() =>
      expect(onUpdate).toHaveBeenCalledWith("p1", { title: "Provider title", venue: "Newer Venue" }),
    );
  });

  it("changes nothing on cancel", async () => {
    render(<PaperRefreshButton paper={paper} lookupDoi={lookup} onUpdate={onUpdate} />);
    await userEvent.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("renders nothing without a DOI or a lookup", () => {
    const { rerender } = render(
      <PaperRefreshButton paper={{ ...paper, doi: undefined }} lookupDoi={lookup} onUpdate={onUpdate} />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    rerender(<PaperRefreshButton paper={paper} onUpdate={onUpdate} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
