import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ReadingQueue } from "../../components/papers/ReadingQueue";
import { readingQueueKey, changeReadingQueue } from "../../lib/readingQueue";
import type { Paper } from "../../types/database";

const paper = (id: string, title: string, owner: string) => ({
  id, title, user_id: owner, authors: [], publication_date: null,
}) as Paper;
const papers = [paper("a", "Alpha", "alice"), paper("b","Beta","alice"), paper("c","Gamma","bob")];

beforeEach(() => localStorage.clear());
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe("ReadingQueue", () => {
  it("shows only the active owner's loaded papers and keeps unavailable IDs without leaking titles", () => {
    changeReadingQueue("alice", { type: "add", id: "a" });
    changeReadingQueue("alice", { type: "add", id: "missing" });
    changeReadingQueue("bob", { type: "add", id: "c" });
    const page = render(<ReadingQueue key="alice" ownerId="alice" papers={papers} />);
    fireEvent.click(screen.getByRole("button", { name: "Reading queue (2)" }));
    expect(screen.getByText("Paper not loaded or unavailable")).toBeInTheDocument();
    expect(screen.queryByText("Gamma")).not.toBeInTheDocument();
    expect(within(screen.getByRole("combobox")).getByRole("option", { name: "Beta" })).toBeInTheDocument();
    page.rerender(<ReadingQueue key="bob" ownerId="bob" papers={papers} />);
    fireEvent.click(screen.getByRole("button", { name: "Reading queue (1)" }));
    expect(screen.getByText("Gamma")).toBeInTheDocument();
    expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
  });

  it("adds and moves three papers with retained focus, keeps order across library prop sorting and reload", () => {
    const library = [paper("a", "Alpha", "alice"), paper("b", "Beta", "alice"), paper("d", "Delta", "alice")];
    const openPaper = vi.fn();
    const view = render(<ReadingQueue ownerId="alice" papers={library} onOpenPaper={openPaper} />);
    fireEvent.click(screen.getByRole("button", { name: "Reading queue (0)" }));
    for (const id of ["a", "b", "d"]) {
      fireEvent.change(screen.getByLabelText("Add a loaded paper"), { target: { value: id } });
      fireEvent.click(screen.getByRole("button", { name: "Add to queue" }));
    }
    const order = () => within(screen.getByRole("list", { name: "Reading queue order" }))
      .getAllByRole("listitem").map(row => row.querySelector("span")?.textContent);
    expect(order()).toEqual(["Alpha", "Beta", "Delta"]);
    const open = screen.getByRole("button", { name: "Open queued paper: Alpha" });
    fireEvent.click(open);
    expect(openPaper).toHaveBeenCalledExactlyOnceWith(library[0], open);
    const move = screen.getByRole("button", { name: "Move Delta, position 3, up" });
    move.focus();
    fireEvent.click(move);
    expect(screen.getByRole("button", { name: "Move Delta, position 2, up" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Move Delta, position 2, up" }));
    expect(screen.getByRole("button", { name: "Move Delta, position 1, up" })).toHaveAttribute("aria-disabled", "true");
    expect(order()).toEqual(["Delta", "Alpha", "Beta"]);
    view.rerender(<ReadingQueue ownerId="alice" papers={[...library].reverse()} onOpenPaper={openPaper} />);
    expect(order()).toEqual(["Delta", "Alpha", "Beta"]);
    expect(JSON.parse(localStorage.getItem(readingQueueKey("alice"))!)).toEqual(["d", "a", "b"]);
    view.unmount();
    render(<ReadingQueue ownerId="alice" papers={library} />);
    fireEvent.click(screen.getByRole("button", { name: "Reading queue (3)" }));
    expect(order()).toEqual(["Delta", "Alpha", "Beta"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Delta, position 1, from queue" }));
    expect(order()).toEqual(["Alpha", "Beta"]);
  });

  it("reports storage failures rather than claiming an unsaved change", () => {
    render(<ReadingQueue ownerId="alice" papers={papers} />);
    fireEvent.click(screen.getByRole("button", { name: "Reading queue (0)" }));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    fireEvent.change(screen.getByLabelText("Add a loaded paper"), { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to queue" }));
    expect(screen.getByRole("status")).toHaveTextContent("could not be saved");
    expect(screen.getByText("No papers queued yet.")).toBeInTheDocument();
    expect(localStorage.getItem(readingQueueKey("alice"))).toBeNull();
  });
});
