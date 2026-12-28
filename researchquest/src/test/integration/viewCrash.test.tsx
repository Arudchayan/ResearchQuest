import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Session } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../../App";
import { installSoftLinkInterception } from "../../lib/softNavigation";
import { createDatabase, installDatabase } from "../mocks/database";
import { mockSupabaseClient } from "../mocks/supabase";

const broken = vi.hoisted(() => ({ tasks: true, notes: false }));
vi.mock("../../components/tasks/TaskManager", () => ({
  TaskManager: () => {
    if (broken.tasks) throw new Error("bad row");
    return <p>Task list</p>;
  },
}));
vi.mock("../../components/notes/NotesView", () => ({
  NotesView: () => {
    if (broken.notes) throw new Error("bad note");
    return <p>Note list</p>;
  },
}));
vi.mock("../../components/papers/PapersView", () => ({ PapersView: () => <p>Paper list</p> }));

let uninstall = () => {};
beforeEach(async () => {
  // No loading ahead: two first imports of a mocked module at once give the real one.
  Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });
  // As main.tsx does: the navigation is plain links.
  uninstall = installSoftLinkInterception();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  Object.assign(broken, { tasks: true, notes: false });
  localStorage.clear();
  window.history.replaceState({}, "", "/tasks");
  installDatabase(createDatabase({ user_profiles: [{ id: "user-1", display_name: "A", total_xp: 0, current_level: 1 }] }));
  let announce!: (event: string, session: Session | null) => void;
  mockSupabaseClient.auth.onAuthStateChange.mockImplementation((callback) => {
    announce = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  render(<App />);
  await act(async () => announce("SIGNED_IN", { user: { id: "user-1" } } as Session));
});
afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
});

const open = async (name: string) => userEvent.click((await screen.findAllByRole("link", { name }, { timeout: 10_000 }))[0]!);

it("keeps navigation and the other views when one crashes, and can try it again", async () => {
  expect(await screen.findByText("This view stopped working", undefined, { timeout: 10_000 })).toBeInTheDocument();
  await open("Papers");
  expect(await screen.findByText("Paper list")).toBeInTheDocument();
  expect(screen.queryByText("This view stopped working")).toBeNull();

  await open("Tasks");
  await screen.findByText("This view stopped working");
  broken.tasks = false;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Task list")).toBeInTheDocument();
}, 30_000);

it("holds a crash of a view that stays mounted", async () => {
  broken.notes = true;
  // Away from the view that crashed first, so that the next message is about Notes.
  await open("Papers");
  await screen.findByText("Paper list");
  await open("Notes");
  expect(await screen.findByText("This view stopped working", undefined, { timeout: 10_000 })).toBeVisible();
  await open("Papers");
  expect(await screen.findByText("Paper list")).toBeVisible();
}, 30_000);
