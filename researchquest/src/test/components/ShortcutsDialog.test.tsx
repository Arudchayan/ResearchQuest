import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { ShortcutsDialog } from "../../components/layout/ShortcutsDialog";
import { useAppStore } from "../../store/appStore";

describe("ShortcutsDialog", () => {
  beforeEach(() => {
    useAppStore.setState({ currentView: "dashboard" });
  });

  it("is closed by default", () => {
    render(<ShortcutsDialog />);
    expect(screen.queryByText("Keyboard Shortcuts")).not.toBeInTheDocument();
  });

  it("opens when ? is pressed", async () => {
    render(<ShortcutsDialog />);
    fireEvent.keyDown(document, { key: "?", shiftKey: true });

    await waitFor(() => {
      expect(screen.getByText("Keyboard Shortcuts")).toBeInTheDocument();
    });
  });

  it("renders general shortcuts", async () => {
    render(<ShortcutsDialog />);
    fireEvent.keyDown(document, { key: "?", shiftKey: true });

    await waitFor(() => {
      expect(screen.getByText("Open Command Palette (works in editors)")).toBeInTheDocument();
      expect(screen.getByText("Show Keyboard Shortcuts")).toBeInTheDocument();
    });
  });

  it("remaps Insert Link off Ctrl+K", async () => {
    render(<ShortcutsDialog />);
    fireEvent.keyDown(document, { key: "?", shiftKey: true });

    await waitFor(() => {
      expect(screen.getByText("Insert Link")).toBeInTheDocument();
    });
    expect(screen.getByText("Go to Feeds")).toBeInTheDocument();
    // Ctrl/⌘+K must appear exactly once (palette); Insert Link uses Shift+K.
    const paletteEntries = screen.getAllByText(
      "Open Command Palette (works in editors)",
    );
    expect(paletteEntries).toHaveLength(1);
  });

  it("does not open when typing in input", async () => {
    render(
      <div>
        <input data-testid="test-input" />
        <ShortcutsDialog />
      </div>,
    );

    const input = screen.getByTestId("test-input");
    input.focus();

    fireEvent.keyDown(input, { key: "?", shiftKey: true });

    expect(screen.queryByText("Keyboard Shortcuts")).not.toBeInTheDocument();
  });

  it.each(["dashboard", "focus", "feeds"] as const)(
    "leaves Mod+E alone on the %s route",
    (currentView) => {
      useAppStore.setState({ currentView });
      const exportListener = vi.fn();
      document.addEventListener("export-current-view", exportListener);

      render(<ShortcutsDialog />);
      const event = new KeyboardEvent("keydown", {
        key: "e",
        ctrlKey: true,
        cancelable: true,
      });
      document.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
      expect(exportListener).not.toHaveBeenCalled();
      document.removeEventListener("export-current-view", exportListener);
    },
  );

  it("exports on an export-capable route", () => {
    useAppStore.setState({ currentView: "notes" });
    const exportListener = vi.fn();
    document.addEventListener("export-current-view", exportListener);

    render(<ShortcutsDialog />);
    const event = new KeyboardEvent("keydown", {
      key: "e",
      ctrlKey: true,
      cancelable: true,
    });
    document.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(exportListener).toHaveBeenCalledTimes(1);
    document.removeEventListener("export-current-view", exportListener);
  });

  it.each(["input", "textarea", "contenteditable"] as const)(
    "does not intercept Mod+E in a focused %s",
    (elementType) => {
      useAppStore.setState({ currentView: "notes" });
      const exportListener = vi.fn();
      document.addEventListener("export-current-view", exportListener);
      const element = document.createElement(
        elementType === "contenteditable" ? "div" : elementType,
      );
      if (elementType === "contenteditable") {
        element.setAttribute("contenteditable", "true");
      }
      document.body.appendChild(element);
      element.focus();

      render(<ShortcutsDialog />);
      const event = new KeyboardEvent("keydown", {
        key: "e",
        ctrlKey: true,
        cancelable: true,
        bubbles: true,
      });
      element.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
      expect(exportListener).not.toHaveBeenCalled();
      element.remove();
      document.removeEventListener("export-current-view", exportListener);
    },
  );

  it("opens on custom event", async () => {
    render(<ShortcutsDialog />);

    document.dispatchEvent(new CustomEvent("open-shortcuts-help"));

    await waitFor(() => {
      expect(screen.getByText("Keyboard Shortcuts")).toBeInTheDocument();
    });
  });

  it("uses an accessible 320px dialog width and a 44px focused close target", async () => {
    render(<ShortcutsDialog />);
    fireEvent.keyDown(document, { key: "?", shiftKey: true });

    const dialog = await screen.findByRole("dialog", { name: "Keyboard Shortcuts" });
    expect(dialog).toHaveClass("w-[calc(100vw-2rem)]", "max-w-xl");
    expect(screen.getByRole("button", { name: "Close dialog" })).toHaveClass(
      "min-h-11",
      "min-w-11",
      "focus-visible:outline-2",
    );
  });
});


describe("deliberate global shortcuts", () => {
  type State = ReturnType<typeof useAppStore.getState>;
  const selections = {
    selectedNote: { id: "qa-note" } as NonNullable<State["selectedNote"]>,
    selectedPaper: { id: "qa-paper" } as NonNullable<State["selectedPaper"]>,
    selectedIdea: { id: "qa-idea" } as NonNullable<State["selectedIdea"]>,
    selectedTopic: { id: "qa-topic" } as NonNullable<State["selectedTopic"]>,
  };
  const exportListener = vi.fn();
  const stateIds = () => {
    const state = useAppStore.getState();
    return [state.selectedNote?.id, state.selectedPaper?.id, state.selectedIdea?.id, state.selectedTopic?.id];
  };
  const untouched = () => {
    expect(useAppStore.getState().currentView).toBe("notes");
    expect(window.location.pathname).toBe("/notes");
    expect(stateIds()).toEqual(["qa-note", "qa-paper", "qa-idea", "qa-topic"]);
    expect(exportListener).not.toHaveBeenCalled();
  };
  const keydown = (
    init: KeyboardEventInit,
    target: Document | HTMLElement = document,
    guard?: "handled" | "altgraph",
  ) => {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    if (guard === "handled") event.preventDefault();
    if (guard === "altgraph") {
      const modifierState = event.getModifierState.bind(event);
      vi.spyOn(event, "getModifierState").mockImplementation(name => name === "AltGraph" || modifierState(name));
    }
    fireEvent(target, event);
    return event;
  };

  beforeEach(() => {
    window.history.replaceState(null, "", "/notes");
    useAppStore.setState({ currentView: "notes", ...selections });
    exportListener.mockClear();
    document.addEventListener("export-current-view", exportListener);
  });

  afterEach(() => {
    document.removeEventListener("export-current-view", exportListener);
    useAppStore.setState({
      currentView: "dashboard", selectedNote: null, selectedPaper: null,
      selectedIdea: null, selectedTopic: null,
    });
    window.history.replaceState(null, "", "/");
  });

  const actions: KeyboardEventInit[] = [
    { key: "?", shiftKey: true },
    { key: "e", ctrlKey: true },
    { key: "3", ctrlKey: true, altKey: true },
  ];
  const guards: Array<{ name: string; init: KeyboardEventInit; guard?: "handled" | "altgraph" }> = [
    { name: "repeat", init: { repeat: true } },
    { name: "composition", init: { isComposing: true } },
    { name: "legacy IME", init: { keyCode: 229 } },
    { name: "already handled", init: {}, guard: "handled" },
    { name: "AltGraph", init: { ctrlKey: true, altKey: true }, guard: "altgraph" },
  ];
  it.each(guards.flatMap(guard => actions.map(action => ({
    name: guard.name, action, key: action.key, init: guard.init, guard: guard.guard,
  }))))("ignores $name for $key", ({ action, init, guard }) => {
    render(<ShortcutsDialog />);
    keydown({ ...action, ...init }, document, guard);
    expect(screen.queryByRole("dialog", { name: "Keyboard Shortcuts" })).not.toBeInTheDocument();
    untouched();
  });

  it.each([
    { key: "?", ctrlKey: true, shiftKey: true },
    { key: "?", metaKey: true },
    { key: "?", altKey: true },
  ])("ignores literal question mark with unrelated modifiers: %o", (init) => {
    render(<ShortcutsDialog />);
    keydown(init);
    expect(screen.queryByRole("dialog", { name: "Keyboard Shortcuts" })).not.toBeInTheDocument();
    untouched();
  });

  it("opens direct-layout ? and ignores held repeat; Escape restores opener", async () => {
    render(<><button>Open from here</button><ShortcutsDialog /></>);
    const opener = screen.getByRole("button", { name: "Open from here" });
    opener.focus();
    keydown({ key: "?" }, opener);
    const dialog = await screen.findByRole("dialog", { name: "Keyboard Shortcuts" });
    keydown({ key: "?", repeat: true }, dialog);
    expect(dialog).toBeInTheDocument();
    untouched();
    keydown({ key: "Escape" }, dialog);
    await waitFor(() => expect(opener).toHaveFocus());
    expect(screen.queryByRole("dialog", { name: "Keyboard Shortcuts" })).not.toBeInTheDocument();
  });

  it("blocks background shortcuts immediately, including in the same event batch", async () => {
    render(<><button>Opener</button><ShortcutsDialog /></>);
    const opener = screen.getByRole("button", { name: "Opener" });
    opener.focus();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "?", bubbles: true, cancelable: true }));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "e", ctrlKey: true, bubbles: true, cancelable: true }));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "3", ctrlKey: true, altKey: true, bubbles: true, cancelable: true }));
    });
    const dialog = await screen.findByRole("dialog", { name: "Keyboard Shortcuts" });
    keydown({ key: "e", ctrlKey: true }, dialog);
    keydown({ key: "3", ctrlKey: true, altKey: true }, dialog);
    untouched();
    keydown({ key: "?" }, dialog);
    await waitFor(() => expect(opener).toHaveFocus());
    expect(screen.queryByRole("dialog", { name: "Keyboard Shortcuts" })).not.toBeInTheDocument();
    keydown({ key: "e", ctrlKey: true }, opener);
    expect(exportListener).toHaveBeenCalledTimes(1);
  });

  it("dispatches one export for a held Mod+E", () => {
    render(<ShortcutsDialog />);
    const first = keydown({ key: "e", ctrlKey: true });
    keydown({ key: "e", ctrlKey: true, repeat: true });
    expect(first.defaultPrevented).toBe(true);
    expect(exportListener).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["1", "dashboard", "/", [undefined, undefined, undefined, undefined]],
    ["2", "notes", "/notes", ["qa-note", undefined, undefined, undefined]],
    ["3", "papers", "/papers", [undefined, "qa-paper", undefined, undefined]],
    ["4", "ideas", "/ideas", [undefined, undefined, "qa-idea", undefined]],
    ["5", "tasks", "/tasks", [undefined, undefined, undefined, undefined]],
    ["6", "focus", "/focus", [undefined, undefined, undefined, undefined]],
    ["7", "topics", "/topics", [undefined, undefined, undefined, "qa-topic"]],
    ["8", "feeds", "/feeds", [undefined, undefined, undefined, undefined]],
  ] as const)("preserves deliberate editor navigation Mod+Alt+%s", (key, view, path, ids) => {
    render(<><div contentEditable data-testid="editor" /><ShortcutsDialog /></>);
    const editor = screen.getByTestId("editor");
    editor.focus();
    const event = keydown({ key, ctrlKey: true, altKey: true }, editor);
    expect(event.defaultPrevented).toBe(true);
    expect(useAppStore.getState().currentView).toBe(view);
    expect(window.location.pathname).toBe(path);
    expect(stateIds()).toEqual(ids);
    expect(exportListener).not.toHaveBeenCalled();
  });
});
