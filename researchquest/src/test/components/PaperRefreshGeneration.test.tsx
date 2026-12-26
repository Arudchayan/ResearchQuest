import { describe, it, expect, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { usePaperRefresh } from "../../components/papers/usePaperRefresh";
import type { CrossrefPaper, Paper } from "../../types/database";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const paper: Paper = {
  id: "p1", user_id: "synthetic", title: "Curated title", authors: ["Ada Lovelace"],
  status: "Reading", doi: "10.1000/x", created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};
const provider: CrossrefPaper = {
  doi: "10.1000/x", title: "Provider title", authors: ["Ada Lovelace"],
  abstract: "", publicationDate: null, sourceUrl: "", containerTitle: "New venue",
  publisher: "", type: "",
};

function fixture() {
  const user = userEvent.setup();
  const lookup = vi.fn().mockResolvedValue(provider);
  const pending: Array<{ resolve: (ok: boolean) => void; reject: (error: Error) => void }> = [];
  const update = vi.fn(() => new Promise<boolean>((resolve, reject) => pending.push({ resolve, reject })));
  const view = (value: Paper) => <><button type="button">Outside</button><RefreshButton paper={value} lookupDoi={lookup} onUpdate={update} /></>;
  const rendered = render(view(paper));
  const open = async () => {
    await user.click(screen.getByRole("button", { name: "Refresh from DOI" }));
    return screen.findByRole("dialog", { name: "Refresh from DOI" });
  };
  return { user, lookup, update, pending, open, rerender: (value: Paper) => rendered.rerender(view(value)) };
}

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

describe("DOI review generation", () => {
  it.each([true, false])("keeps review B and its focused checked title when retired Apply resolves %s", async ok => {
    const f = fixture();
    const a = await f.open();
    expect(within(a).getByRole("checkbox", { name: /Venue/ })).toBeChecked();
    await f.user.click(within(a).getByRole("button", { name: "Apply selected" }));
    expect(f.update).toHaveBeenCalledExactlyOnceWith("p1", { venue: "New venue" });
    await f.user.click(within(a).getByRole("button", { name: "Cancel" }));
    const b = await f.open();
    const title = within(b).getByRole("checkbox", { name: /Title/ });
    await f.user.click(title);
    expect(title).toHaveFocus();
    await act(async () => f.pending[0]!.resolve(ok));
    expect(screen.getByRole("dialog")).toBe(b);
    expect(title).toBeChecked();
    expect(title).toHaveFocus();
    expect(f.update).toHaveBeenCalledTimes(1);
  });

  it("normal success closes active review and restores opener focus", async () => {
    const f = fixture();
    const a = await f.open();
    await f.user.click(within(a).getByRole("button", { name: "Apply selected" }));
    await act(async () => f.pending[0]!.resolve(true));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh from DOI" })).toHaveFocus());
  });

  it("keeps the active review retryable after false and rejected updates", async () => {
    const f = fixture();
    const a = await f.open();
    const apply = within(a).getByRole("button", { name: "Apply selected" });
    await f.user.click(apply);
    await act(async () => f.pending[0]!.resolve(false));
    expect(apply).toBeEnabled();
    await f.user.click(apply);
    await act(async () => f.pending[1]!.reject(new Error("Synthetic update failure")));
    expect(screen.getByRole("dialog")).toBe(a);
    expect(apply).toBeEnabled();
    await f.user.click(apply);
    await act(async () => f.pending[2]!.resolve(true));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("retains the selected-field re-review guard in the fresh preview", async () => {
    const f = fixture();
    const a = await f.open();
    await f.user.click(within(a).getByRole("button", { name: "Apply selected" }));
    await f.user.click(within(a).getByRole("button", { name: "Cancel" }));
    const b = await f.open();
    await f.user.click(within(b).getByRole("checkbox", { name: /Title/ }));
    await act(async () => f.pending[0]!.resolve(true));
    expect(screen.getByRole("dialog")).toBe(b);
    f.rerender({ ...paper, title: "Changed since review" });
    await f.user.click(within(b).getByRole("button", { name: "Apply selected" }));
    expect(f.update).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not steal focus after Cancel when no new review is open", async () => {
    const f = fixture();
    const a = await f.open();
    await f.user.click(within(a).getByRole("button", { name: "Apply selected" }));
    await f.user.click(within(a).getByRole("button", { name: "Cancel" }));
    const outside = screen.getByRole("button", { name: "Outside" });
    await f.user.click(outside);
    await act(async () => f.pending[0]!.resolve(true));
    expect(outside).toHaveFocus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
