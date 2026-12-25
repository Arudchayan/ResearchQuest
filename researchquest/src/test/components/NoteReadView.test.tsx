import { StrictMode } from "react";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import type { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoteReadView } from "../../components/editor/sub-components/NoteReadView";
import { useNoteReader, type ReadReceipt } from "../../components/editor/hooks/useNoteReader";
import { jumpToLine } from "../../components/editor/sub-components/SectionLinks";
import { useAppStore } from "../../store/appStore";
import type { Note } from "../../types/database";

vi.mock("../../components/editor/sub-components/SectionLinks", () => ({ jumpToLine: vi.fn() }));

const markdown = "# Introduction\n\n## **Methods**\n\n- [ ] Private task\n\n```md\n# Fake heading\n```\n\n## Methods\n\nSecond section. [Bad link](javascript:alert(1))\n\n<script>unsafe()</script>";

const note: Note = {
  id: "reader-fixture", user_id: "reader-owner-a", title: "Reader fixture",
  markdown_body: markdown, tags: [], created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
};

let opener: HTMLButtonElement;
let receipt: ReadReceipt;
beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ selectedNote: note, user: { id: note.user_id } as never });
  opener = document.createElement("button");
  document.body.append(opener);
  receipt = { ownerId: note.user_id, noteId: note.id, title: note.title ?? "", markdown, dirty: true, opener };
});
afterEach(() => {
  opener.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("dedicated note reader", () => {
  it("lists actual rendered headings with distinct source lines and keeps task markers read-only", () => {
    vi.stubGlobal("scrollTo", vi.fn());
    const scroll = vi.fn();
    const originalScroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    const close = vi.fn();
    try {
      render(<NoteReadView receipt={receipt} onClose={close} onCloseAutoFocus={vi.fn()} />);
      const dialog = screen.getByRole("dialog", { name: /Read note: Reader fixture/ });
      expect(dialog).toHaveTextContent("unsaved when opened");
      const outline = within(dialog).getByLabelText("Jump to section");
      expect(within(outline).getAllByRole("option").map(option => option.textContent)).toEqual([
        "Beginning", "Introduction (line 1)", "Methods (line 3)", "Methods (line 11)",
      ]);
      const body = within(dialog).getByRole("region", { name: "Note reading content" });
      expect(within(body).getAllByRole("heading", { name: "Methods" })).toHaveLength(2);
      expect(within(body).getByRole("checkbox", { name: "Private task" })).toBeDisabled();
      expect(within(body).getByText("Bad link").getAttribute("href") ?? "").not.toMatch(/javascript:/i);
      expect(body.querySelector("script")).toBeNull();
      fireEvent.change(outline, { target: { value: "note-reader-user-content-methods-1" } });
      expect(scroll).toHaveBeenCalledWith({ block: "start" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Edit at section" }));
      expect(close).toHaveBeenCalledWith(11);
      expect(receipt.markdown).toBe(markdown);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScroll;
    }
  });

  it("routes reader fragment links to the exact local heading without navigating the underlying preview", () => {
    const scroll = vi.fn();
    const originalScroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    const close = vi.fn();
    try {
      const source = "[Second methods](#user-content-methods-1) [Bare first](#methods) [Bare second](#methods-1) [Encoded second](#methods%2D1) [Missing](#user-content-missing) [Bare missing](#missing) [Sentinel](#) [Malformed](#%ZZ) [Outside](https://example.com)\n\n" + markdown;
      render(<NoteReadView receipt={{ ...receipt, markdown: source }} onClose={close} onCloseAutoFocus={vi.fn()} />);
      const dialog = screen.getByRole("dialog");
      const target = within(dialog).getAllByRole("heading", { name: "Methods" })[1]!;
      const second = within(dialog).getByRole("link", { name: "Second methods" });
      second.focus();
      expect(fireEvent.click(second)).toBe(false);
      expect(target).toHaveFocus();
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "start" });
      expect(within(dialog).getByLabelText("Jump to section")).toHaveValue(target.id);
      const first = within(dialog).getAllByRole("heading", { name: "Methods" })[0]!;
      const bareFirst = within(dialog).getByRole("link", { name: "Bare first" });
      expect(fireEvent.click(bareFirst)).toBe(false);
      expect(first).toHaveFocus();
      expect(within(dialog).getByLabelText("Jump to section")).toHaveValue(first.id);
      for (const name of ["Bare second", "Encoded second"]) {
        const link = within(dialog).getByRole("link", { name });
        expect(fireEvent.click(link)).toBe(false);
        expect(target).toHaveFocus();
        expect(within(dialog).getByLabelText("Jump to section")).toHaveValue(target.id);
      }
      for (const name of ["Missing", "Bare missing", "Sentinel", "Malformed"]) {
        const link = within(dialog).getByRole("link", { name });
        link.focus();
        expect(fireEvent.click(link)).toBe(false);
        expect(link).toHaveFocus();
      }
      expect(scroll).toHaveBeenCalledTimes(4);
      expect(within(dialog).getByLabelText("Jump to section")).toHaveValue(target.id);
      expect(within(dialog).getByRole("link", { name: "Outside" })).toHaveAttribute("href", "https://example.com");
      fireEvent.click(within(dialog).getByRole("button", { name: "Edit at section" }));
      expect(close).toHaveBeenCalledWith(13);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScroll;
    }
  });

  it("discovers headings when the portal mounts again in StrictMode", () => {
    const onClose = vi.fn();
    const onCloseAutoFocus = vi.fn();
    const show = (markdown: string) => (
      <StrictMode>
        <NoteReadView receipt={{ ...receipt, markdown }} onClose={onClose} onCloseAutoFocus={onCloseAutoFocus} />
      </StrictMode>
    );
    const first = render(show("A paragraph.\n\n```md\n# Not a heading\n```"));
    expect(within(screen.getByLabelText("Jump to section")).getAllByRole("option")).toHaveLength(1);
    expect(screen.getByText("No headings in this note.")).toBeVisible();
    first.unmount();

    render(show(markdown));
    const outline = screen.getByLabelText("Jump to section");
    expect(within(outline).getAllByRole("option").map(option => option.textContent)).toEqual([
      "Beginning", "Introduction (line 1)", "Methods (line 3)", "Methods (line 11)",
    ]);
    expect(screen.queryByText("No headings in this note.")).not.toBeInTheDocument();
  });

  it("returns normal dismissal to the opener without switching editor layout", () => {
    const mode = vi.fn();
    const { result } = renderHook(() => useNoteReader({ current: null }, mode));
    act(() => result.current.open(receipt));
    expect(result.current.receipt).toBe(receipt);
    act(() => result.current.close(receipt));
    const event = new Event("close", { cancelable: true });
    act(() => result.current.restore(event, receipt));
    expect(event.defaultPrevented).toBe(true);
    expect(opener).toHaveFocus();
    expect(mode).not.toHaveBeenCalled();
    expect(jumpToLine).not.toHaveBeenCalled();
  });

  function handoff() {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callbacks.push(callback); return callbacks.length; });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const dom = document.createElement("div");
    document.body.append(dom);
    let shown = false;
    vi.spyOn(dom, "getClientRects").mockImplementation(() => (shown ? [{ width: 20 }] : []) as unknown as DOMRectList);
    const view = { dom, state: { doc: { toString: () => markdown, lines: markdown.split("\n").length } } } as unknown as EditorView;
    const mode = vi.fn();
    const hook = renderHook(() => useNoteReader({ current: view }, mode));
    const step = () => act(() => { callbacks.shift()?.(0); });
    act(() => hook.result.current.open(receipt));
    act(() => hook.result.current.close(receipt, 11));
    act(() => hook.result.current.restore(new Event("close", { cancelable: true }), receipt));
    return { ...hook, dom, view, mode, step, reveal: () => { shown = true; } };
  }

  it("waits for a hidden editor to become visible before handing off the exact line", () => {
    const h = handoff();
    try {
      expect(h.mode).toHaveBeenCalledWith("edit");
      h.step();
      expect(jumpToLine).not.toHaveBeenCalled();
      h.reveal();
      h.step();
      expect(jumpToLine).toHaveBeenCalledWith(null, h.view, 11);
    } finally { h.dom.remove(); }
  });

  it("retires held Edit handoffs even if an account switches away and back", () => {
    const h = handoff();
    try {
      act(() => {
        useAppStore.setState({ user: { id: "reader-owner-b" } as never });
        useAppStore.setState({ user: { id: note.user_id } as never });
      });
      h.reveal();
      h.step();
      expect(jumpToLine).not.toHaveBeenCalled();
      expect(opener).not.toHaveFocus();
    } finally { h.dom.remove(); }
  });

  it("removes an open receipt on note switch, and old close events cannot focus its opener", () => {
    const { result } = renderHook(() => useNoteReader({ current: null }, vi.fn()));
    act(() => result.current.open(receipt));
    act(() => useAppStore.setState({ selectedNote: { ...note, id: "other-note" } }));
    expect(result.current.receipt).toBeNull();
    act(() => result.current.restore(new Event("close", { cancelable: true }), receipt));
    expect(opener).not.toHaveFocus();
  });
});
