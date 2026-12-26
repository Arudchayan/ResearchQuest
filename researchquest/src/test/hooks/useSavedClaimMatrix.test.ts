import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useSavedClaimMatrix } from "../../hooks/useSavedClaimMatrix";

const mocks = vi.hoisted(() => ({
  createNote: vi.fn(),
  getState: vi.fn(),
  subscribe: vi.fn(),
}));

vi.mock("../../hooks/useNotes", () => ({
  NOTE_BODY_MAX_LENGTH: 100000,
  useNotes: () => ({ createNote: mocks.createNote, notes: [], loading: false }),
}));
vi.mock("../../store/appStore", () => ({ useAppStore: { getState: mocks.getState, subscribe: mocks.subscribe } }));

const onSaved = vi.fn();
const onError = vi.fn();
const options = {
  ownerId: "owner",
  topic: { id: "topic", name: "Topic" },
  claims: [{ text: "A research claim", edges: [] }],
  linkedPaperIds: new Set<string>(),
  blocked: false,
  onError,
  onSaved,
};

const listeners = new Set<(state: unknown) => void>();
function setScope(owner = "owner", topic = "topic", topicOwner = owner) {
  const state = { user: { id: owner }, selectedTopic: { id: topic, user_id: topicOwner } };
  mocks.getState.mockReturnValue(state);
  for (const listener of listeners) listener(state);
}

beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  setScope();
  mocks.subscribe.mockImplementation(listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  });
});

it("does not claim a failed save and lets the retained draft retry once", async () => {
  mocks.createNote.mockRejectedValueOnce(new Error("unavailable"))
    .mockResolvedValueOnce({ id: "saved-id", user_id: "owner" });
  const { result } = renderHook(() => useSavedClaimMatrix(options));
  await act(() => result.current.saveNote());
  expect(result.current.savedNoteId).toBeNull();
  expect(onSaved).not.toHaveBeenCalled();
  expect(onError).toHaveBeenLastCalledWith("The note could not be saved. Your draft is still here.");
  await act(() => Promise.all([result.current.saveNote(), result.current.saveNote()]));
  expect(mocks.createNote).toHaveBeenCalledTimes(2);
  expect(result.current.savedNoteId).toBe("saved-id");
  expect(result.current.disabled).toBe(true);
  expect(onSaved).toHaveBeenCalledOnce();
});

it("an editor left open under the previous account cannot save", async () => {
  setScope("next-owner");
  const { result } = renderHook(() => useSavedClaimMatrix(options));
  await act(() => result.current.saveNote());
  expect(mocks.createNote).not.toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
});

it("checks the full Note body size before any write", async () => {
  const claims = Array.from({ length: 180 }, () => ({ text: "x".repeat(300), edges: [] }));
  const { result } = renderHook(() => useSavedClaimMatrix({ ...options, claims }));
  await act(() => result.current.saveNote());
  expect(mocks.createNote).not.toHaveBeenCalled();
  expect(onError).toHaveBeenLastCalledWith(expect.stringContaining("too long for a note"));
});

it("keeps the save unlinked and retries only the same junction after failure", async () => {
  const onLink = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  mocks.createNote.mockResolvedValueOnce({ id: "saved-id", user_id: "owner" });
  const { result } = renderHook(() => useSavedClaimMatrix({ ...options, onLink }));
  await act(() => result.current.linkSavedNote());
  expect(onLink).not.toHaveBeenCalled();
  await act(() => result.current.saveNote());
  expect(onLink).not.toHaveBeenCalled();
  expect(result.current.linkState).toBe("unlinked");
  const createdInput = mocks.createNote.mock.calls[0]?.[0];
  const original = JSON.stringify(createdInput);
  await act(() => result.current.linkSavedNote());
  expect(result.current.savedNoteId).toBe("saved-id");
  expect(result.current.linkState).toBe("error");
  await act(() => Promise.all([result.current.linkSavedNote(), result.current.linkSavedNote()]));
  expect(result.current.linkState).toBe("linked");
  await act(() => result.current.linkSavedNote());
  expect(onLink).toHaveBeenCalledTimes(2);
  expect(onLink.mock.calls.map(call => call[0])).toEqual(["saved-id", "saved-id"]);
  expect(mocks.createNote).toHaveBeenCalledOnce();
  expect(JSON.stringify(createdInput)).toBe(original);
});

it("blocks linking a result whose owner does not match and never auto-links", async () => {
  const onLink = vi.fn();
  mocks.createNote.mockResolvedValueOnce({ id: "foreign-note", user_id: "other" });
  const { result } = renderHook(() => useSavedClaimMatrix({ ...options, onLink }));
  await act(() => result.current.saveNote());
  await act(() => result.current.linkSavedNote());
  expect(result.current.savedNoteId).toBeNull();
  expect(onLink).not.toHaveBeenCalled();
});

it("invalidates a held link if selection changes away and back", async () => {
  let finish: (value: boolean) => void = () => {};
  let isCurrent: () => boolean = () => false;
  const onLink = vi.fn((_id: string, stillCurrent: () => boolean) => {
    isCurrent = stillCurrent;
    return new Promise<boolean>(resolve => { finish = resolve; });
  });
  mocks.createNote.mockResolvedValueOnce({ id: "saved-id", user_id: "owner" });
  const { result } = renderHook(() => useSavedClaimMatrix({ ...options, onLink }));
  await act(() => result.current.saveNote());
  let pending: Promise<void>;
  act(() => { pending = result.current.linkSavedNote(); });
  expect(isCurrent()).toBe(true);
  act(() => { setScope("owner", "other-topic"); setScope(); });
  expect(isCurrent()).toBe(false);
  await act(async () => { finish(true); await pending!; });
  expect(result.current.savedNoteId).toBeNull();
  expect(result.current.linkState).not.toBe("linked");
  await act(() => result.current.linkSavedNote());
  expect(onLink).toHaveBeenCalledOnce();
});

it("does not expose a saved-note receipt after the account switches during creation", async () => {
  let finish: (value: { id: string; user_id: string }) => void = () => {};
  mocks.createNote.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const onLink = vi.fn();
  const { result } = renderHook(() => useSavedClaimMatrix({ ...options, onLink }));
  let pending: Promise<void>;
  act(() => { pending = result.current.saveNote(); });
  act(() => { setScope("other-owner"); setScope(); });
  await act(async () => { finish({ id: "saved-id", user_id: "owner" }); await pending!; });
  expect(result.current.savedNoteId).toBeNull();
  expect(onSaved).not.toHaveBeenCalled();
  await act(() => result.current.linkSavedNote());
  expect(onLink).not.toHaveBeenCalled();
});

it("rejects an action in a selected topic owned by another account", async () => {
  setScope("owner", "topic", "other-owner");
  const { result } = renderHook(() => useSavedClaimMatrix(options));
  await act(() => result.current.saveNote());
  expect(mocks.createNote).not.toHaveBeenCalled();
});
