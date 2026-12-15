import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useSavedClaimMatrix } from "../../hooks/useSavedClaimMatrix";

const mocks = vi.hoisted(() => ({
  createNote: vi.fn(),
  getState: vi.fn(),
}));

vi.mock("../../hooks/useNotes", () => ({
  NOTE_BODY_MAX_LENGTH: 100000,
  useNotes: () => ({ createNote: mocks.createNote, notes: [], loading: false }),
}));
vi.mock("../../store/appStore", () => ({ useAppStore: { getState: mocks.getState } }));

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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getState.mockReturnValue({ user: { id: "owner" } });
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
  mocks.getState.mockReturnValue({ user: { id: "next-owner" } });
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
