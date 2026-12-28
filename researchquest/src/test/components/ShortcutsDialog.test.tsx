import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, it, expect } from "vitest";
import { ShortcutsDialog } from "../../components/layout/ShortcutsDialog";
import { useAppStore } from "../../store/appStore";

describe("ShortcutsDialog", () => {
  beforeEach(() => {
    useAppStore.setState({ currentView: "dashboard" });
  });

  it("is closed by default", () => {
    render(<ShortcutsDialog />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens when ? is pressed", async () => {
    render(<ShortcutsDialog />);
    fireEvent.keyDown(document, { key: "?", shiftKey: true });

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
    });
  });

  it("lists the keys that work in a list", async () => {
    render(<ShortcutsDialog />);
    fireEvent.keyDown(document, { key: "?", shiftKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    const keys = (does: string) => within(dialog).getByText(does).nextElementSibling;
    expect(keys("Next row")).toHaveTextContent("↓orJ");
    expect(keys("First or last row")).toHaveTextContent("HomeorEnd");
    expect(keys("Bold")).toHaveTextContent("CtrlplusB");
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

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens on custom event", async () => {
    render(<ShortcutsDialog />);

    document.dispatchEvent(new CustomEvent("open-shortcuts-help"));

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
    });
  });
});
