import { act, render, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { usePaperLinkedNote } from "../../hooks/usePaperLinkedNote";
import { answerLeaving, leaveQuestion, UnsavedForm } from "../../lib/unsavedText";
import { useAppStore } from "../../store/appStore";
import type { Paper } from "../../types/database";

const createNote = vi.hoisted(() => vi.fn());
vi.mock("../../hooks/useNotes", () => ({ useNotes: () => ({ createNote }) }));
vi.mock("../../hooks/useTopics", () => ({ useTopics: () => ({}) }));

it("asks about an edit begun while the note was being made, before the paper closes", async () => {
  const paper = { id: "p1", user_id: "u1", title: "Paper", authors: [] } as unknown as Paper;
  createNote.mockResolvedValue({ id: "n1", title: "Notes on: Paper" });
  useAppStore.setState({ user: { id: "u1" } as never, papers: [paper], selectedPaper: paper });
  render(<UnsavedForm form={{ label: "paper “Paper”", save: () => Promise.resolve() }} />);
  const { result } = renderHook(() => usePaperLinkedNote(paper));

  await act(() => result.current.createPaperLinkedNote());
  expect(leaveQuestion()?.forms.map(({ label }) => label)).toEqual(["paper “Paper”"]);
  expect(useAppStore.getState().selectedPaper).toBe(paper);

  act(() => answerLeaving(true));
  expect(useAppStore.getState().selectedPaper).toBeNull();
  expect(window.location.pathname).toBe("/notes/n1");
});
