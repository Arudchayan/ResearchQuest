import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignOut } from "../../components/auth/SignOut";
import { holdIdeaEdit, ideaEditKey } from "../../components/ideas/ideaEditGuard";
import { draftOf, keepPaperEdit } from "../../components/papers/paperEdit";
import { forgetAccount } from "../../lib/accountState";
import { useUnsavedForm } from "../../lib/openForms";
import { useAppStore } from "../../store/appStore";
import type { Paper } from "../../types/database";
import { writeComposeDraft, writeNoteDraft } from "../../utils/noteDraft";
import { storedKeys } from "../../utils/storageKeys";
import { createDatabase, installDatabase, OFFLINE, type Database } from "../mocks/database";
import { mockSupabaseClient } from "../mocks/supabase";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("../../utils/gamification", async (original) => ({
  ...(await original<object>()), awardXP: vi.fn().mockResolvedValue(null), notifyGamificationResult: vi.fn(),
}));

const at = "2026-12-01T00:00:00+00:00";
const row = (id: string, values: object) => ({ id, user_id: "user-1", created_at: at, updated_at: at, ...values });
let database: Database;
const onStay = vi.fn();
const { signOut } = mockSupabaseClient.auth;

function draftNote(content = "Typed", base = "Old") {
  writeNoteDraft("user-1", "n", { title: "Protocol", content, base: { title: "Protocol", content: base } });
}
const leave = () => render(<SignOut userId="user-1" onStay={onStay} />);
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  forgetAccount();
  localStorage.clear();
  vi.clearAllMocks();
  signOut.mockResolvedValue({ error: null });
  database = createDatabase({
    notes: [row("n", { title: "Protocol", markdown_body: "Old", tags: [] })],
    ideas: [row("i", { title: "Idea", description: "Old", stage: "Seed" })],
  });
  installDatabase(database);
  useAppStore.setState({ user: { id: "user-1" } as never, notes: [], ideas: [], tasks: [], selectedNote: null, selectedIdea: null });
});

describe("signing out", () => {
  it("does not ask when everything is stored", async () => {
    leave();
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("stores the text it finds before it leaves", async () => {
    draftNote();
    writeComposeDraft("user-1", { origin: "Blank", title: "New", body: "Half a thought", baseTitle: "", baseBody: "" });
    localStorage.setItem("researchquest-today-draft:user-1", "Order primers");
    const edit = { title: "Idea", description: "Typed", stage: "Seed" as const, success: "", falsification: "", reviewDate: "" };
    act(() => holdIdeaEdit(ideaEditKey("user-1", "i"), { edit, base: { ...edit, description: "Old" } }));
    leave();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("note “Protocol”, new note “New”, idea “Idea” and 1 more");
    expect(signOut).not.toHaveBeenCalled();

    await press("Save and sign out");
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(database.row("notes", "n")!.markdown_body).toBe("Typed");
    expect(database.tables.notes!.map(({ markdown_body }) => markdown_body)).toContain("Half a thought");
    expect(database.row("ideas", "i")!.description).toBe("Typed");
    expect(database.tables.tasks).toEqual([expect.objectContaining({ title: "Order primers" })]);
    expect(storedKeys("").filter((key) => /draft|unsaved|idea-edit/.test(key))).toEqual([]);
  });

  it("keeps the session and the text when the user stays", async () => {
    draftNote();
    leave();
    await screen.findByRole("alertdialog");
    await press("Stay signed in");
    expect(onStay).toHaveBeenCalledOnce();
    expect(signOut).not.toHaveBeenCalled();
    expect(storedKeys("rq:note-draft:user-1:")).toHaveLength(1);
  });

  it("removes the text only when told to leave without it", async () => {
    draftNote();
    leave();
    await screen.findByRole("alertdialog");
    await press("Sign out without saving");
    await waitFor(() => expect(storedKeys("rq:note-draft:")).toEqual([]));
    expect(signOut).toHaveBeenCalledOnce();
    expect(database.row("notes", "n")!.markdown_body).toBe("Old");
  });

  it("stays and says what is left when the text cannot be stored", async () => {
    draftNote();
    leave();
    await screen.findByRole("alertdialog");
    database.intercept = () => OFFLINE;
    await press("Save and sign out");
    expect(await screen.findByText(/Still not saved: 1 change waiting to be saved/)).toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();
    database.intercept = undefined;
    await press("Try again");
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(database.row("notes", "n")!.markdown_body).toBe("Typed");
  });

  it("does not overwrite a note that was changed elsewhere since the draft", async () => {
    draftNote("Typed", "Old");
    database.edit("notes", "n", { markdown_body: "Theirs" });
    leave();
    await screen.findByRole("alertdialog");
    await press("Save and sign out");
    await screen.findByText(/Still not saved/);
    expect(database.row("notes", "n")!.markdown_body).toBe("Theirs");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("stores a paper edit the last session ended on", async () => {
    const paper = row("p", { title: "Old title", authors: [], status: "To Read" }) as unknown as Paper;
    database.tables.papers = [{ ...paper }];
    keepPaperEdit({ opened: paper, draft: { ...draftOf(paper), title: "New title" } });
    leave();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("paper “Old title”");
    await press("Save and sign out");
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(database.row("papers", "p")!.title).toBe("New title");
    expect(storedKeys("rq:paper-edit:")).toEqual([]);
  });

  it("does not take a form for unsaved that stored its text but has yet to close", async () => {
    function Open() {
      useUnsavedForm({ label: "paper “X”", save: async () => true });
      return null;
    }
    render(<Open />);
    leave();
    await screen.findByRole("alertdialog");
    await press("Save and sign out");
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
  });

  it("saves an autosaving editor without asking, and asks about an open form", async () => {
    const autosave = vi.fn();
    const saveForm = vi.fn();
    function Open() {
      useUnsavedForm(autosave.mock.calls.length ? null : { label: "note", save: async () => { autosave(); return true; }, autosaves: true });
      useUnsavedForm({ label: "paper “X”", save: saveForm });
      return null;
    }
    render(<Open />);
    leave();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("paper “X”");
    expect(autosave).toHaveBeenCalledOnce();
    expect(saveForm).not.toHaveBeenCalled();
  });
});
