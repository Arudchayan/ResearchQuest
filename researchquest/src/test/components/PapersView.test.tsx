import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { PapersView } from "../../components/papers/PapersView";
import type { PaperTopicLinks } from "../../hooks/usePaperTopicLinks";
import { LeaveDialog } from "../../components/layout/LeaveDialog";
import { forgetAccount, leaveAccount } from "../../lib/accountState";
import { useAppStore } from "../../store/appStore";
import { useShellStore } from "../../store/shellStore";
import { useTopicsStore } from "../../store/topicsStore";
import type { Paper, TopicWithCounts } from "../../types/database";
import { storedKeys } from "../../utils/storageKeys";

const { crud, links, download, message } = vi.hoisted(() => ({
  crud: {
    createPaper: vi.fn(),
    createPapers: vi.fn(),
    updatePaper: vi.fn(),
    deletePaper: vi.fn(),
    restorePaper: vi.fn(),
    searchPaperByDOI: vi.fn(),
    searchPapersByQuery: vi.fn(),
  },
  links: { current: null as PaperTopicLinks | null },
  download: vi.fn(),
  message: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), dismiss: vi.fn() }),
}));

vi.mock("sonner", () => ({ toast: message }));
vi.mock("../../hooks/usePapers", async (original) => ({
  ...(await original<typeof import("../../hooks/usePapers")>()),
  usePapers: () => crud,
}));
vi.mock("../../hooks/usePaperTopicLinks", () => ({ usePaperTopicLinks: () => links.current }));
vi.mock("../../components/topics/TopicSelector", () => ({ TopicSelector: () => null }));
vi.mock("../../utils/export", async (original) => ({
  ...(await original<typeof import("../../utils/export")>()),
  downloadFile: download,
}));

const paper = (id: string, title: string, more: Partial<Paper> = {}): Paper => ({
  id,
  user_id: "user-1",
  title,
  authors: [],
  status: "To Read",
  created_at: "2023-01-01T00:00:00Z",
  updated_at: "2023-01-01T00:00:00Z",
  ...more,
});
const topic = (id: string, name: string) => ({ id, name, paper_count: 0 }) as TopicWithCounts;

const library = [
  paper("1", "Graph alpha", { authors: ["Yao, Shunyu"], publication_date: "2022-10-06" }),
  paper("2", "Graph beta", { status: "Reading", reading_position: "14 of 32" }),
  paper("3", "Graph gamma", { status: "Read" }),
  paper("4", "Other delta", { status: "Reading" }),
];

const titles = () => screen.queryAllByRole("button", { name: /^Open paper: / }).map((row) => row.getAttribute("aria-label")!.replace("Open paper: ", ""));
const more = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: "More" }));

beforeEach(() => {
  vi.clearAllMocks();
  links.current = new Map([
    ["1", new Set(["t1"])],
    ["2", new Set(["t1", "t2"])],
    ["3", new Set(["t2"])],
  ]);
  useTopicsStore.setState({ topics: [topic("t1", "Topic One"), topic("t2", "Topic Two")] });
  useAppStore.setState({ papers: library, papersLoading: false, selectedPaper: null, user: { id: "user-1" } as never });
  useShellStore.getState().clearDataSyncErrors();
});

describe("the paper list", () => {
  it("shows each paper by its citation, authors and progress", () => {
    render(<PapersView />);
    const rows = within(screen.getByRole("list", { name: "Papers" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Yao 2022Graph alphaShunyu YaoTo read");
    expect(rows[1]).toHaveTextContent("Reading p. 14");
    expect(screen.getByRole("button", { name: "Open paper: Graph alpha" })).toHaveAccessibleDescription("Yao 2022 Shunyu Yao To read");
  });

  it.each([
    ["{Anthropic Research}", "Anthropic Research 2023"],
    ["World Health Organization", "World Health Organization 2023"],
    ["Ludwig van der Berg", "van der Berg 2023"],
    ["García Márquez, Gabriel", "García Márquez 2023"],
  ])("cites %s as %s", (author, citation) => {
    useAppStore.setState({ papers: [paper("1", "Graph alpha", { authors: [author], publication_date: "2023" })] });
    render(<PapersView />);
    expect(screen.getByRole("button", { name: "Open paper: Graph alpha" })).toHaveAccessibleDescription(expect.stringMatching(new RegExp(`^${citation} `)));
  });

  it("says once that a paper has no author, and keeps its title in line with the others", () => {
    useAppStore.setState({ papers: [paper("5", "Anonymous"), paper("6", "Dated", { publication_date: "1999" })] });
    render(<PapersView />);
    expect(screen.getByRole("button", { name: "Open paper: Anonymous" })).toHaveAccessibleDescription("No author To read");
    expect(screen.getByRole("button", { name: "Open paper: Dated" })).toHaveAccessibleDescription("1999 No author To read");
  });

  it("says the library is loading, and what to do when it is empty", async () => {
    useAppStore.setState({ papers: [], papersLoading: true });
    render(<PapersView />);
    expect(screen.getByRole("status", { name: "Loading papers" })).toBeInTheDocument();
    act(() => useAppStore.setState({ papersLoading: false }));
    expect(screen.getByRole("heading", { name: "No papers yet" })).toBeInTheDocument();
  });

  it("keeps cached papers on screen when a read fails, and offers another try", async () => {
    useShellStore.getState().setDataSyncError("papers", "Papers unavailable");
    render(<PapersView />);
    expect(screen.getByRole("alert")).toHaveTextContent("Papers unavailable");
    expect(titles()).toHaveLength(4);
    const before = useShellStore.getState().dataSyncRetryCounters.papers;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(useShellStore.getState().dataSyncRetryCounters.papers).toBe(before + 1);
  });

  it("refreshes on request and says once that it did", async () => {
    const user = userEvent.setup();
    render(<PapersView />);
    await more(user);
    await user.click(screen.getByRole("menuitem", { name: "Refresh papers" }));
    act(() => useShellStore.getState().beginDataSync("papers"));
    expect(message.success).not.toHaveBeenCalled();
    act(() => useShellStore.getState().markDataSynced("papers"));
    act(() => useShellStore.getState().markDataSynced("papers"));
    expect(message.success).toHaveBeenCalledExactlyOnceWith("Papers are up to date");
  });
});

describe("finding papers", () => {
  it("combines search with filters, and each comes off on its own", async () => {
    const user = userEvent.setup();
    useShellStore.getState().markDataSynced("papers");
    render(<PapersView />);
    await user.type(screen.getByRole("searchbox", { name: "Search papers" }), "graph");
    await waitFor(() => expect(titles()).toEqual(["Graph alpha", "Graph beta", "Graph gamma"]));
    await waitFor(() => expect(screen.getByText("3 of 4 papers match")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Filter" }));
    await user.click(screen.getByRole("radio", { name: "Reading" }));
    expect(titles()).toEqual(["Graph beta"]);
    await user.selectOptions(screen.getByRole("combobox", { name: "Topic" }), "Topic Two");
    expect(titles()).toEqual(["Graph beta"]);

    await user.click(screen.getByRole("button", { name: "Remove filter: Reading" }));
    expect(titles()).toEqual(["Graph beta", "Graph gamma"]);
    expect(screen.getByRole("searchbox")).toHaveValue("graph");

    expect(screen.getByRole("button", { name: "Filter 1 active" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Filter 1 active" }));
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(titles()).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByRole("searchbox")).toHaveFocus();
    await waitFor(() => expect(titles()).toHaveLength(4));
  });

  it("finds papers without a topic, and follows links made elsewhere", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<PapersView />);
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Topic" }), "No topic");
    expect(titles()).toEqual(["Other delta"]);
    await user.selectOptions(screen.getByRole("combobox", { name: "Topic" }), "Topic One");
    expect(titles()).toEqual(["Graph alpha", "Graph beta"]);
    links.current = new Map([["3", new Set(["t1"])]]);
    rerender(<PapersView key="again" />);
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Topic" }), "Topic One");
    expect(titles()).toEqual(["Graph gamma"]);
  });

  it("clears everything from an empty result", async () => {
    const user = userEvent.setup();
    render(<PapersView />);
    await user.type(screen.getByRole("searchbox"), "nothing like this");
    await user.click(await screen.findByRole("button", { name: "Clear search and filters" }));
    expect(screen.getByRole("searchbox")).toHaveFocus();
    await waitFor(() => expect(titles()).toHaveLength(4));
  });

  it("keeps undated papers last under their own heading, in a steady order", async () => {
    const dated = [
      paper("1", "Undated b"),
      paper("2", "Dated 2019", { publication_date: "2019-04-01" }),
      paper("3", "Undated a"),
      paper("4", "Dated 2023", { publication_date: "2023" }),
    ];
    useAppStore.setState({ papers: dated });
    const user = userEvent.setup();
    render(<PapersView />);
    const sort = screen.getByRole("combobox", { name: "Sort papers" });

    await user.selectOptions(sort, "Newest published");
    expect(titles()).toEqual(["Dated 2023", "Dated 2019", "Undated a", "Undated b"]);
    expect(screen.getByRole("heading", { name: "No publication year (2)" })).toBeInTheDocument();
    await user.selectOptions(sort, "Oldest published");
    expect(titles()).toEqual(["Dated 2019", "Dated 2023", "Undated a", "Undated b"]);
    act(() => useAppStore.setState({ papers: [...dated].reverse() }));
    expect(titles()).toEqual(["Dated 2019", "Dated 2023", "Undated a", "Undated b"]);
    await user.selectOptions(sort, "Title, A to Z");
    expect(screen.queryByRole("heading", { name: /No publication year/ })).not.toBeInTheDocument();
  });
});

it("exports exactly the papers the menu says it will", async () => {
  useAppStore.setState({ papers: Array.from({ length: 30 }, (_, i) => paper(`p${i}`, `Paper ${i}`, { status: i < 7 ? "Read" : "To Read" })) });
  const user = userEvent.setup();
  render(<PapersView />);
  await user.click(screen.getByRole("button", { name: "Filter" }));
  await user.click(screen.getByRole("radio", { name: "Read" }));
  await user.click(screen.getByRole("button", { name: "Done" }));

  const openExport = async () => {
    await more(user);
    screen.getByRole("menuitem", { name: "Export" }).focus();
    await user.keyboard("{ArrowRight}");
  };
  const exported = () => JSON.parse(download.mock.calls.at(-1)![0] as string) as unknown[];

  await openExport();
  expect(await screen.findByText("Filtered by Read")).toBeInTheDocument();
  await user.click(screen.getByRole("menuitem", { name: "JSON (.json)" }));
  expect(exported()).toHaveLength(7);

  await openExport();
  await user.click(await screen.findByRole("menuitemradio", { name: "Full library: 30 papers" }));
  await user.click(screen.getByRole("menuitem", { name: "JSON (.json)" }));
  expect(exported()).toHaveLength(30);

  // Reopening starts from the current results again.
  await openExport();
  expect(await screen.findByRole("menuitemradio", { name: "Current results: 7 papers" })).toBeChecked();
});

describe("an open paper", () => {
  const openFirst = (paper = library[0]!) => {
    window.history.replaceState(null, "", `/papers/${paper.id}`);
    useAppStore.setState({ selectedPaper: paper });
    return render(<PapersView />);
  };

  it("is marked in the list and gives focus back to its row on Escape", async () => {
    const user = userEvent.setup();
    render(<PapersView />);
    screen.getByRole("button", { name: "Open paper: Graph alpha" }).focus();
    await user.keyboard("j{Enter}");
    expect(useAppStore.getState().selectedPaper?.id).toBe("2");
    expect(screen.getByRole("button", { name: "Open paper: Graph beta" })).toHaveAttribute("aria-current", "true");
    await waitFor(() => expect(screen.getByRole("heading", { name: "Graph beta" })).toHaveFocus());

    await user.keyboard("{Escape}");
    expect(useAppStore.getState().selectedPaper).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Open paper: Graph beta" })).toHaveFocus());
  });

  it("changes status without a message, because the field shows it", async () => {
    crud.updatePaper.mockResolvedValue(true);
    openFirst();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Reading status" }), "Read");
    expect(crud.updatePaper).toHaveBeenCalledExactlyOnceWith("1", { status: "Read" });
    expect(message.success).not.toHaveBeenCalled();
  });

  it("lists every author on request", async () => {
    const user = userEvent.setup();
    openFirst({ ...library[0]!, authors: Array.from({ length: 60 }, (_, i) => `Given Name${i + 1}`) });
    const record = screen.getByRole("region", { name: "Graph alpha" });
    expect(record).toHaveTextContent("Given Name3 and 57 more");
    await user.click(within(record).getByRole("button", { name: "Show all authors" }));
    expect(record).toHaveTextContent("Given Name60");
  });

  it("saves the page once, however the paper is left", async () => {
    const user = userEvent.setup();
    crud.updatePaper.mockResolvedValue(true);
    const { unmount } = openFirst(library[1]!);
    const page = screen.getByRole("textbox", { name: "Reading position" });
    await user.clear(page);
    await user.type(page, "20 of 32");
    unmount();
    expect(crud.updatePaper).toHaveBeenCalledExactlyOnceWith("2", { reading_position: "20 of 32" });

    crud.updatePaper.mockClear();
    openFirst(library[1]!);
    await user.type(screen.getByRole("textbox", { name: "Reading position" }), "1");
    await user.click(screen.getByRole("button", { name: /^(Close|Back)/ }));
    await waitFor(() => expect(crud.updatePaper).toHaveBeenCalledOnce());
  });

  it("asks before an unsaved edit is thrown away", async () => {
    const user = userEvent.setup();
    render(<LeaveDialog />);
    openFirst();
    await user.click(screen.getByRole("button", { name: "Edit paper" }));
    await user.type(screen.getByRole("textbox", { name: "Title" }), " revised");
    // The first Escape leaves the field, the second would leave the paper.
    await user.keyboard("{Escape}{Escape}");
    const question = await screen.findByRole("alertdialog", { name: "Save your changes?" });
    await user.click(within(question).getByRole("button", { name: "Keep editing" }));
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Graph alpha revised");
    expect(useAppStore.getState().selectedPaper).not.toBeNull();
  });

  it("comes back with the edit it was open with when the session ended by itself", async () => {
    const user = userEvent.setup();
    crud.updatePaper.mockResolvedValue(true);
    const { unmount } = openFirst();
    await user.click(screen.getByRole("button", { name: "Edit paper" }));
    await user.type(screen.getByRole("textbox", { name: "Title" }), " revised");
    // As App does when nobody is signed in any more.
    leaveAccount();
    unmount();
    forgetAccount();
    useAppStore.setState({ papers: library });

    openFirst({ ...library[0]!, abstract: "Added elsewhere" });
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Graph alpha revised");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    // Against the row it was typed over, so what changed elsewhere is noticed.
    expect(crud.updatePaper).toHaveBeenCalledExactlyOnceWith("1", { title: "Graph alpha revised" }, {}, library[0]);
    expect(storedKeys("rq:paper-edit:")).toEqual([]);
  });
});

describe("a paper added by hand", () => {
  const added = paper("9", "Added", { updated_at: "2026-01-01T00:00:00Z" });
  /** Opens the form and types a title. */
  const fill = async (user: ReturnType<typeof userEvent.setup>, title: string) => {
    await user.click(screen.getByRole("button", { name: "Add paper" }));
    await user.click(await screen.findByRole("tab", { name: "By hand" }));
    await user.type(screen.getByRole("textbox", { name: /^Title/ }), title);
  };
  const store = () => {
    useAppStore.setState({ papers: [added, ...library] });
    return added;
  };
  const submit = () => within(screen.getByRole("dialog")).getByRole("tabpanel").querySelector("form")!.requestSubmit();

  it("opens once it is stored", async () => {
    crud.createPaper.mockImplementation(() => Promise.resolve(store()));
    const user = userEvent.setup();
    render(<PapersView />);
    await fill(user, "Added");
    act(submit);
    await waitFor(() => expect(useAppStore.getState().selectedPaper?.id).toBe("9"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  /** Types a paper by hand, and then looks up another that is added, or found to be in the library. */
  const leaveTyped = async (user: ReturnType<typeof userEvent.setup>) => {
    crud.searchPaperByDOI.mockResolvedValue({ title: "Added", authors: [], doi: "10.1000/typed" });
    crud.createPaper.mockImplementation(() => Promise.resolve(store()));
    render(<><PapersView /><LeaveDialog /></>);
    await fill(user, "Typed by hand");
    await user.click(screen.getByRole("tab", { name: "DOI or link" }));
    await user.type(screen.getByRole("textbox", { name: "DOI or arXiv link" }), "10.1000/typed{Enter}");
    await user.click(await screen.findByRole("button", { name: "Add to library" }));
  };
  const asked = "Not saved yet: new paper “Typed by hand”.";
  const keepEditing = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    await user.click(await screen.findByRole("tab", { name: "By hand" }));
    return screen.getByRole("textbox", { name: /^Title/ });
  };

  it("stays when another is added in its place and the user keeps editing", async () => {
    const user = userEvent.setup();
    await leaveTyped(user);
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(asked);
    expect(await keepEditing(user)).toHaveValue("Typed by hand");
    expect(useAppStore.getState().selectedPaper).toBeNull();
  });

  it("stays when another is found in the library and the user keeps editing", async () => {
    useAppStore.setState({ papers: [paper("9", "Added", { doi: "10.1000/typed" }), ...library] });
    const user = userEvent.setup();
    await leaveTyped(user);
    await user.click(await screen.findByRole("button", { name: "Open existing paper" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(asked);
    expect(await keepEditing(user)).toHaveValue("Typed by hand");
    expect(useAppStore.getState().selectedPaper).toBeNull();
  });

  it("makes room for the one that was added once the user gives it up", async () => {
    const user = userEvent.setup();
    await leaveTyped(user);
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(asked);
    await user.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(useAppStore.getState().selectedPaper?.id).toBe("9"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves the next form alone when it was given up before it was stored", async () => {
    let answer: (() => void) | undefined;
    crud.createPaper.mockImplementation(() => new Promise((resolve) => { answer = () => resolve(store()); }));
    const user = userEvent.setup();
    render(<><PapersView /><LeaveDialog /></>);
    await fill(user, "Added");
    act(submit);
    await waitFor(() => expect(answer).toBeDefined());
    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "Discard" }));

    await fill(user, "Next");
    await act(async () => answer!());
    expect(screen.getByRole("textbox", { name: /^Title/ })).toHaveValue("Next");
    expect(useAppStore.getState().selectedPaper).toBeNull();
  });
});
