import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UnsavedNotice } from "../../components/layout/UnsavedNotice";
import { resetSaves, saveRow } from "../../lib/rowSaves";
import { NOTES, TASKS } from "../../lib/rowTables";
import { useAppStore } from "../../store/appStore";
import { createDatabase, installDatabase, OFFLINE, type Database } from "../mocks/database";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("../../utils/gamification", async (original) => ({
  ...(await original<object>()), awardXP: vi.fn().mockResolvedValue(null), notifyGamificationResult: vi.fn(),
}));

const stamps = { user_id: "user-1", created_at: "2026-12-01T00:00:00+00:00", updated_at: "2026-12-01T00:00:00+00:00" };
const TASK = { id: "t", title: "Buy reagent", description: "Old", completed: false, ...stamps };
const NOTE = { id: "n", title: "Protocol", markdown_body: "Old", tags: [], ...stamps };

let database: Database;
const save = (table: typeof TASKS | typeof NOTES, id: string, changes: object) => act(async () => {
  await saveRow(table as typeof TASKS, { id, userId: "user-1", changes });
});
function setOnline(online: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: online });
  act(() => { window.dispatchEvent(new Event(online ? "online" : "offline")); });
}

beforeEach(() => {
  resetSaves();
  localStorage.clear();
  setOnline(true);
  database = createDatabase({ tasks: [TASK], notes: [NOTE] });
  installDatabase(database);
  useAppStore.setState({
    user: { id: "user-1" } as never, tasks: [structuredClone(TASK) as never], notes: [structuredClone(NOTE) as never],
    selectedNote: null, selectedTask: null,
  });
});

describe("unsaved changes notice", () => {
  it("says a change is waiting until it is stored, offline and online", async () => {
    render(<UnsavedNotice currentView="tasks" />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    setOnline(false);
    await save(TASKS, "t", { title: "Mine" });
    expect(screen.getByText("You're offline. 1 change is kept on this device and will be saved when you reconnect.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try now" })).toBeNull();

    database.intercept = () => OFFLINE;
    setOnline(true);
    await screen.findByText(/The server is not answering/);
    database.intercept = undefined;
    await userEvent.click(screen.getByRole("button", { name: "Try now" }));
    await waitFor(() => expect(screen.getByRole("status")).toBeEmptyDOMElement());
    expect(database.row("tasks", "t")!.title).toBe("Mine");
  });

  it("asks to keep the tab open when the browser could not store a change", async () => {
    const full = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    render(<UnsavedNotice currentView="tasks" />);
    setOnline(false);
    await save(TASKS, "t", { title: "Mine" });
    full.mockRestore();
    expect(screen.getByText("You're offline. 1 change is only in this tab, because browser storage is full or blocked. Keep the tab open until you reconnect.")).toBeInTheDocument();
    setOnline(true);
    await waitFor(() => expect(screen.getByRole("status")).toBeEmptyDOMElement());
  });

  it("shows both versions of a clash and stores the one the user picks", async () => {
    const user = userEvent.setup();
    render(<UnsavedNotice currentView="tasks" />);
    database.edit("tasks", "t", { description: "Theirs" });
    await save(TASKS, "t", { description: "Mine" });
    await user.click(await screen.findByRole("button", { name: "Choose a version" }));
    expect(screen.getByRole("region", { name: "What differs" })).toHaveTextContent("Description, yoursMineDescription, other versionTheirs");

    await user.click(screen.getByRole("button", { name: "Decide later" }));
    await user.click(screen.getByRole("button", { name: "Choose a version" }));
    await user.click(screen.getByRole("button", { name: "Use mine" }));
    await waitFor(() => expect(database.row("tasks", "t")!.description).toBe("Mine"));
    expect(screen.queryByRole("button", { name: "Choose a version" })).toBeNull();
  });

  it("keeps the stored version when the user picks that one", async () => {
    const user = userEvent.setup();
    render(<UnsavedNotice currentView="tasks" />);
    database.edit("tasks", "t", { description: "Theirs" });
    await save(TASKS, "t", { description: "Mine" });
    await user.click(await screen.findByRole("button", { name: "Choose a version" }));
    await user.click(screen.getByRole("button", { name: "Use the other version" }));
    expect(database.row("tasks", "t")!.description).toBe("Theirs");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("offers the text of a note deleted elsewhere while the edit was waiting", async () => {
    const user = userEvent.setup();
    render(<UnsavedNotice currentView="dashboard" />);
    setOnline(false);
    await save(NOTES, "n", { markdown_body: "Written on the train" });
    database.remove("notes", "n");
    setOnline(true);
    await user.click(await screen.findByRole("button", { name: "See your changes" }));
    expect(screen.getByRole("region", { name: "What differs" })).toHaveTextContent("Written on the train");
    await user.click(screen.getByRole("button", { name: "Save as a new note" }));
    await waitFor(() => expect(database.tables.notes).toEqual([expect.objectContaining({ markdown_body: "Written on the train" })]));
    await waitFor(() => expect(screen.getByRole("status")).toBeEmptyDOMElement());
  });

  it("leaves the question to the editor while the note is open there", async () => {
    useAppStore.setState({ selectedNote: structuredClone(NOTE) as never });
    const view = render(<UnsavedNotice currentView="notes" />);
    database.edit("notes", "n", { markdown_body: "Theirs" });
    await save(NOTES, "n", { markdown_body: "Mine" });
    expect(screen.queryByRole("button", { name: "Choose a version" })).toBeNull();
    view.rerender(<UnsavedNotice currentView="papers" />);
    expect(screen.getByRole("button", { name: "Choose a version" })).toBeInTheDocument();
  });
});
