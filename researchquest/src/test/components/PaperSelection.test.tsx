import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { PapersView } from "../../components/papers/PapersView";
import { useAppStore } from "../../store/appStore";
import { supabase } from "../../lib/supabase";
import { awardXP } from "../../utils/gamification";
import type { Paper } from "../../types/database";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ index: i, key: i, size: 240, start: i * 240, lane: 0 })),
    getTotalSize: () => count * 240,
    measure: () => {},
    measureElement: () => {},
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("../../utils/gamification", async (orig) => ({
  ...(await orig<typeof import("../../utils/gamification")>()),
  awardXP: vi.fn().mockResolvedValue(null),
}));
vi.mock("../../hooks/usePaperTopicLinks", () => ({ usePaperTopicLinks: () => null }));
vi.mock("../../utils/export", async (orig) => ({
  ...(await orig<typeof import("../../utils/export")>()),
  downloadFile: vi.fn(),
}));

const titles = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"];
const paper = (title: string, i: number): Paper => ({
  id: `sel-${i}`,
  user_id: "user-1",
  title,
  authors: [],
  status: "To Read",
  created_at: `2024-01-0${i + 1}T00:00:00Z`,
  updated_at: `2024-01-0${i + 1}T00:00:00Z`,
});

/** Writes by paper id; ids in `refuse` come back as a failed save. */
const writes: string[] = [];
const refuse = new Set<string>();
const fakeTable = () => {
  let id = "";
  let patch: Partial<Paper> = {};
  const builder = {
    update: (next: Partial<Paper>) => {
      patch = next;
      return builder;
    },
    eq: (column: string, value: string) => {
      if (column === "id") id = value;
      return builder;
    },
    select: () => builder,
    single: async () => {
      writes.push(id);
      if (refuse.has(id)) return { data: null, error: { message: "offline" } };
      const row = useAppStore.getState().papers.find((p) => p.id === id)!;
      return { data: { ...row, ...patch }, error: null };
    },
  };
  return builder;
};

const statusOf = (title: string) => useAppStore.getState().papers.find((p) => p.title === title)!.status;
const box = (title: string) => screen.getByRole("checkbox", { name: `Select paper: ${title}` });
const bar = () => screen.findByRole("region", { name: "Selected papers" });

const select = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: "More" }));
  await user.click(screen.getByRole("menuitem", { name: "Select papers" }));
};

async function startSelecting() {
  const user = userEvent.setup();
  render(<PapersView />);
  await select(user);
  return user;
}

describe("Paper library selection mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    writes.length = 0;
    refuse.clear();
    vi.spyOn(supabase, "from").mockImplementation(fakeTable as never);
    useAppStore.setState({
      papers: titles.map(paper),
      selectedPaper: null,
      papersLoading: false,
      user: { id: "user-1" } as never,
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps the picked papers through sorting and filtering and clears them on exit", async () => {
    const user = await startSelecting();
    expect(screen.queryByRole("button", { name: /^Open paper:/ })).not.toBeInTheDocument();
    for (const title of ["Alpha", "Charlie", "Echo"]) await user.click(box(title));

    await user.selectOptions(screen.getByLabelText("Sort papers"), "title_desc");
    fireEvent.change(screen.getByLabelText("Search papers"), { target: { value: "Charlie" } });
    const actions = await bar();
    await waitFor(() => expect(actions).toHaveTextContent("3 selected (2 hidden by search or filters)"));
    // The header's whole-library actions give way to the selection's.
    expect(screen.queryByRole("button", { name: "More" })).not.toBeInTheDocument();

    await user.click(within(actions).getByRole("button", { name: "Export selected" }));
    await user.click(screen.getByRole("menuitem", { name: /^JSON/ }));
    const { downloadFile } = await import("../../utils/export");
    const [content, filename] = vi.mocked(downloadFile).mock.calls[0]!;
    expect((JSON.parse(content as string) as Paper[]).map((p) => p.title)).toEqual(["Echo", "Charlie", "Alpha"]);
    expect(filename).toMatch(/^papers-selected-/);

    box("Charlie").focus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Open paper: Charlie" })).toHaveFocus());
    await select(user);
    expect(await bar()).toHaveTextContent("0 selected");
  });

  it("changes five papers, reports each, and retries only the failed one", async () => {
    refuse.add("sel-2");
    const user = await startSelecting();
    for (const title of titles.slice(0, 5)) await user.click(box(title));
    const actions = await bar();
    await user.selectOptions(within(actions).getByLabelText("New reading status"), "Reading");
    await user.click(within(actions).getByRole("button", { name: "Apply" }));

    expect(await within(actions).findByText("Reading: 4 changed, 0 already set, 1 failed")).toBeInTheDocument();
    expect(titles.map(statusOf)).toEqual(["Reading", "Reading", "To Read", "Reading", "Reading", "To Read"]);
    const rows = within(actions).getAllByRole("listitem").map((row) => row.textContent);
    expect(rows[0]).toBe("FailedCharlie");
    expect(rows).toHaveLength(5);
    expect(awardXP).toHaveBeenCalledTimes(4);
    // One summary, not a toast per paper.
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("1 of 5 could not be marked as “Reading”");

    writes.length = 0;
    refuse.clear();
    await user.click(within(actions).getByRole("button", { name: "Retry 1 failed" }));
    expect(await within(actions).findByText("Reading: 5 changed, 0 already set, 0 failed")).toBeInTheDocument();
    expect(writes).toEqual(["sel-2"]);
    expect(awardXP).toHaveBeenCalledTimes(5);
    expect(within(actions).queryByRole("button", { name: /^Retry/ })).not.toBeInTheDocument();
  });

  it("selects every shown paper and writes nothing for one already in that status", async () => {
    useAppStore.setState({ papers: titles.map(paper).map((p, i) => (i ? p : { ...p, status: "Read" })) });
    const user = await startSelecting();
    const actions = await bar();
    await user.click(within(actions).getByRole("button", { name: "Select all 6 shown" }));
    await user.selectOptions(within(actions).getByLabelText("New reading status"), "Read");
    await user.click(within(actions).getByRole("button", { name: "Apply" }));
    expect(await within(actions).findByText("Read: 5 changed, 1 already set, 0 failed")).toBeInTheDocument();
    expect(writes).not.toContain("sel-0");
    await user.click(within(actions).getByRole("button", { name: "Clear selection" }));
    expect(actions).toHaveTextContent("0 selected");
  });
});
