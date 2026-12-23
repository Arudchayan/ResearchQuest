import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useIdeaEditGuard } from "../../components/ideas/useIdeaEditGuard";
import {
  dropIdeaEdit,
  holdIdeaEdit,
  ideaEditKey,
  mergeIdeaEdit,
  openIdeaEditor,
  type IdeaEdit,
} from "../../components/ideas/ideaEditGuard";
import { useIdeaBoardRoute } from "../../components/ideas/useIdeaBoardRoute";
import { useAppStore } from "../../store/appStore";
import type { Idea } from "../../types/database";

const idea = (id: string) => ({ id, user_id: "user", title: id, stage: "Seed" }) as Idea;
const base: IdeaEdit = {
  title: "a", description: "", stage: "Seed", success: "", falsification: "", reviewDate: "",
};
const edit = { base, edit: { ...base, title: "typed" } };
const key = ideaEditKey("user", "a");

afterEach(() => dropIdeaEdit(key));

describe("unsaved idea edits", () => {
  const select = vi.fn();
  const guardFor = () => renderHook(() => useIdeaEditGuard("user", idea("a"), select));
  beforeEach(() => select.mockClear());

  it("closes an unchanged idea at once", () => {
    const { result } = guardFor();
    act(() => result.current.select(null));
    expect(select).toHaveBeenCalledWith(null);
    expect(result.current.pending).toBeNull();
  });

  it("asks before closing edits, then stays or discards", () => {
    holdIdeaEdit(key, edit);
    const { result } = guardFor();
    act(() => result.current.select(null));
    expect(select).not.toHaveBeenCalled();
    act(() => result.current.stay());
    expect(result.current.pending).toBeNull();
    act(() => result.current.select(idea("b")));
    act(() => result.current.discard());
    expect(select).toHaveBeenCalledWith(idea("b"));
  });

  it("moves on after a save only when the save succeeds", async () => {
    holdIdeaEdit(key, edit);
    openIdeaEditor.save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const { result } = guardFor();
    act(() => result.current.select(null));
    await act(() => result.current.save());
    expect(select).not.toHaveBeenCalled();
    act(() => result.current.select(null));
    await act(() => result.current.save());
    expect(select).toHaveBeenCalledWith(null);
  });

  it("keeps what was typed and follows newer values elsewhere", () => {
    const merged = mergeIdeaEdit(edit, { ...base, title: "renamed", stage: "Developing" });
    expect(merged).toEqual({ ...base, title: "typed", stage: "Developing" });
  });

  it("warns before the tab closes only while edits are held", () => {
    const leave = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    holdIdeaEdit(key, edit);
    expect(leave()).toBe(true);
    dropIdeaEdit(key);
    expect(leave()).toBe(false);
  });
});

describe("idea address", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/ideas");
    useAppStore.setState({ selectedIdea: null });
  });

  it("follows the open idea and closes it on the board address", () => {
    renderHook(() => useIdeaBoardRoute());
    act(() => useAppStore.getState().setSelectedIdea(idea("a")));
    expect(window.location.pathname).toBe("/ideas/a");
    act(() => useAppStore.getState().setSelectedIdea(null));
    expect(window.location.pathname).toBe("/ideas");
    act(() => useAppStore.getState().setSelectedIdea(idea("a")));
    act(() => {
      window.history.replaceState(null, "", "/ideas");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(useAppStore.getState().selectedIdea).toBeNull();
  });

  it("leaves another view's address alone", () => {
    renderHook(() => useIdeaBoardRoute());
    act(() => useAppStore.getState().setSelectedIdea(idea("a")));
    act(() => {
      window.history.pushState(null, "", "/tasks/1");
      useAppStore.getState().setSelectedIdea(null);
    });
    expect(window.location.pathname).toBe("/tasks/1");
  });
});
