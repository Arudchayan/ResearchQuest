import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignOut } from "../../components/auth/SignOut";
import { FeedLeadForm } from "../../components/feeds/FeedLeadForm";
import { FeedSourcesPanel } from "../../components/feeds/FeedSourcesPanel";
import { keepIdeaEdit } from "../../components/ideas/ideaEdit";
import { ReadingPosition } from "../../components/papers/ReadingPosition";
import RenameProject from "../../components/projects/RenameProject";
import { ClaimEvidenceMatrix } from "../../components/topics/ClaimEvidenceMatrix";
import { NewTopicForm } from "../../components/topics/NewTopicForm";
import { draftOf, keepPaperEdit } from "../../components/papers/paperEdit";
import { EMPTY_PAPER } from "../../components/entities/AddPaperTabs/manualPaper";
import { forgetAccount } from "../../lib/accountState";
import { keepEntry } from "../../lib/keptEntry";
import { useUnsavedForm } from "../../lib/unsavedText";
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
    keepIdeaEdit("user-1", "i", { edit, base: { ...edit, description: "Old" } });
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

  it("stores what was typed for something new when the last session ended by itself", async () => {
    keepEntry("user-1", "idea", { title: "New idea", description: "Half", stage: "Seed" });
    keepEntry("user-1", "paper", { ...EMPTY_PAPER, title: "New paper", authors: "Doe, Jane" });
    keepEntry("user-1", "evidence", { typed: { rationale: "Why" }, change: { kind: "paper", use: "p", annotation: { rationale: "Why" } }, ideaId: "i", newTitle: null });
    useAppStore.setState({ ideas: database.tables.ideas as never });
    mockSupabaseClient.rpc.mockImplementation((async (_name: string, args: Record<string, unknown>) => {
      const data = row("new", { title: args["p_title"], description: args["p_description"], stage: args["p_stage"] });
      database.tables.ideas!.push(data);
      return { data, error: null };
    }) as never);
    leave();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("new idea “New idea”, new paper “New paper”, evidence for “Idea”");
    await press("Save and sign out");
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(database.tables.ideas!.map(({ title }) => title)).toEqual(["Idea", "New idea"]);
    expect(database.tables.papers).toEqual([expect.objectContaining({ title: "New paper", authors: ["Doe, Jane"] })]);
    expect(database.row("ideas", "i")!.evidence_annotations).toEqual({ p: { rationale: "Why" } });
    expect(storedKeys("rq:new-entry")).toEqual([]);
  });

  describe("with evidence the last session ended on", () => {
    const evidence = (rationale: string, more: object = {}) =>
      ({ typed: { rationale }, change: { kind: "paper", use: "p", annotation: { rationale } }, ideaId: "i", newTitle: null, ...more });
    /** The next new idea is stored with these links and annotations, whatever was sent. */
    const createsWith = (values: object) => mockSupabaseClient.rpc.mockImplementation((async (_name: string, args: Record<string, unknown>) => {
      const data = row("new", { title: args["p_title"], stage: args["p_stage"], ...values });
      database.tables.ideas!.push(data);
      return { data, error: null };
    }) as never);

    it("stores every entry, not only the last", async () => {
      keepEntry("user-1", "evidence", evidence("One"));
      keepEntry("user-1", "evidence", { ...evidence("Two"), change: { kind: "paper", use: "q", annotation: { rationale: "Two" } } });
      useAppStore.setState({ ideas: database.tables.ideas as never });
      leave();
      await screen.findByRole("alertdialog");
      await press("Save and sign out");
      await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
      expect(database.row("ideas", "i")!.evidence_annotations).toEqual({ p: { rationale: "One" }, q: { rationale: "Two" } });
    });

    it("adds to an idea that the list lacks, and keeps what it has", async () => {
      const annotations = { a: { rationale: "First" }, b: { rationale: "Second" } };
      Object.assign(database.tables.ideas![0]!, { linked_paper_ids: ["a", "b"], linked_note_ids: [], evidence_annotations: annotations });
      keepEntry("user-1", "evidence", evidence("Third", { typedOver: { id: "i", annotations } }));
      leave();
      expect(await screen.findByRole("alertdialog")).toHaveTextContent("evidence for an older idea");
      await press("Save and sign out");
      await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
      expect(database.row("ideas", "i")).toMatchObject({ linked_paper_ids: ["a", "b", "p"], evidence_annotations: { ...annotations, p: { rationale: "Third" } } });
    });

    it("does not put evidence for an idea without a name into the idea chosen before it", async () => {
      keepEntry("user-1", "evidence", evidence("For another idea", { newTitle: "" }));
      useAppStore.setState({ ideas: database.tables.ideas as never });
      leave();
      await screen.findByRole("alertdialog");
      await press("Save and sign out");
      await screen.findByText(/Still not saved: evidence for “Untitled”/);
      expect(database.row("ideas", "i")!.evidence_annotations).toBeUndefined();
      expect(signOut).not.toHaveBeenCalled();
    });

    it("stays signed in when a new idea was stored without all of it, and adds the rest to that idea", async () => {
      keepEntry("user-1", "evidence", evidence("Why", { newTitle: "Bare" }));
      createsWith({ linked_paper_ids: [], evidence_annotations: {} });
      leave();
      await screen.findByRole("alertdialog");
      await press("Save and sign out");
      await screen.findByText(/Still not saved: evidence for “Bare”/);
      expect(signOut).not.toHaveBeenCalled();
      await press("Try again");
      await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
      expect(database.tables.ideas!.map(({ title }) => title)).toEqual(["Idea", "Bare"]);
      expect(database.row("ideas", "new")!.evidence_annotations).toEqual({ p: { rationale: "Why" } });
    });

    it("does not replace a reason that was changed elsewhere since", async () => {
      Object.assign(database.tables.ideas![0]!, { linked_paper_ids: ["p"], evidence_annotations: { p: { rationale: "Theirs" } } });
      keepEntry("user-1", "evidence", evidence("Old, and mine", { typedOver: { id: "i", annotations: { p: { rationale: "Old" } } } }));
      useAppStore.setState({ ideas: database.tables.ideas as never });
      leave();
      await screen.findByRole("alertdialog");
      await press("Save and sign out");
      await screen.findByText(/Still not saved/);
      expect(database.row("ideas", "i")!.evidence_annotations).toEqual({ p: { rationale: "Theirs" } });
      expect(signOut).not.toHaveBeenCalled();
    });
  });

  it("does not take a form for unsaved that stored its text but has yet to close", async () => {
    function Open() {
      const [open, setOpen] = useState(true);
      useUnsavedForm(open ? { label: "paper “X”", save: async () => { setTimeout(() => setOpen(false), 120); } } : null);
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

describe("signing out with a half-typed form open", () => {
  const saved = vi.fn<(...args: unknown[]) => Promise<boolean>>();
  const matrix = <ClaimEvidenceMatrix ownerId="user-1" topic={{ id: "t", name: "Mice" }} papers={[]} loading={false} failed={false} />;
  beforeEach(() => { saved.mockReset().mockResolvedValue(true); });

  it.each<[string, ReactElement, () => Promise<HTMLElement>, string]>([
    ["new topic", <NewTopicForm open topics={[]} onOpenExisting={vi.fn()} onCreate={saved} />,
      () => screen.findByLabelText("Topic name"), "new topic “Typed”"],
    ["feed lead", <FeedLeadForm sources={[]} saving={false} onSave={saved} onCancel={vi.fn()} />,
      () => screen.findByLabelText("Lead title"), "lead “Typed”"],
    ["feed source", <FeedSourcesPanel feedSources={{ sources: [], addSource: saved } as never} />,
      () => screen.findByLabelText("Source name"), "feed source “Typed”"],
    ["project name", <RenameProject name="Old" label="Name" kind="project" maxLength={80} onSave={async (draft) => { await saved(draft); }} />, async () => {
      await press("Rename project");
      return screen.findByLabelText("Name");
    }, "project name “OldTyped”"],
  ])("asks about a %s and can save it", async (_name, form, find, label) => {
    render(form);
    await userEvent.type(await find(), "Typed");
    leave();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(label);
    expect(signOut).not.toHaveBeenCalled();
    await press("Save and sign out");
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(saved).toHaveBeenCalledOnce();
  });

  it("does not claim to have saved a position it cannot read", async () => {
    render(<ReadingPosition paper={row("p", { title: "Paper" }) as never} onUpdate={saved} />);
    await userEvent.type(screen.getByLabelText("Reading position"), "somewhere");
    leave();
    await screen.findByRole("alertdialog");
    await press("Save and sign out");
    expect(await screen.findByText(/Still not saved: reading position “somewhere”/)).toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("asks about a claim matrix from its first typed claim until it is a note", async () => {
    render(matrix);
    const { unmount } = leave();
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    unmount();
    signOut.mockClear();

    await userEvent.type(screen.getByLabelText("Claim"), "Mice sleep");
    const second = leave();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("claim matrix of “Mice”");
    second.unmount();
    await press("Add claim");
    leave();
    await screen.findByRole("alertdialog");
    await press("Save and sign out");
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(database.sent("insert", "notes")).toHaveLength(1);
  });
});
