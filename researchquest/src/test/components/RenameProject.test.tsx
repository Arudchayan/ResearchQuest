import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import RenameProject from "../../components/projects/RenameProject";

async function nextFrame() {
  await act(async () => { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); });
}

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

for (const kind of ["project", "milestone"] as const) {
  describe(`${kind} rename focus`, () => {
    function setup() {
      const result = deferred();
      const save = vi.fn().mockReturnValue(result.promise);
      render(<><RenameProject name="Draft" label="Name" kind={kind} maxLength={160} onSave={save} />
        <button type="button">Other control</button><div data-testid="outside">Outside</div></>);
      const triggerName = kind === "project" ? "Rename project" : "Rename milestone Draft";
      fireEvent.click(screen.getByRole("button", { name: triggerName }));
      const field = screen.getByRole("textbox", { name: "Name" });
      expect(document.activeElement).toBe(field);
      fireEvent.change(field, { target: { value: "New name" } });
      const submit = () => fireEvent.submit(field.closest("form")!);
      return { ...result, save, field, submit, triggerName };
    }

    it("returns focus after a normal save", async () => {
      const { submit, resolve, save, triggerName } = setup();
      submit();
      await act(async () => resolve());
      await nextFrame();
      expect(save).toHaveBeenCalledWith("New name");
      expect(document.activeElement).toBe(screen.getByRole("button", { name: triggerName }));
    });

    it("returns focus after Cancel", async () => {
      const { triggerName, save } = setup();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await nextFrame();
      expect(save).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: triggerName }));
    });

    it.each(["focused", "blurred", "pointer"] as const)("does not steal focus after outside interaction (%s)", async (mode) => {
      const { submit, resolve, triggerName, field } = setup();
      submit();
      const other = screen.getByRole("button", { name: "Other control" });
      if (mode === "pointer") {
        fireEvent.pointerDown(screen.getByTestId("outside"));
        field.blur();
      } else {
        other.focus();
        if (mode === "blurred") other.blur();
      }
      await act(async () => resolve());
      await nextFrame();
      expect(screen.getByRole("button", { name: triggerName })).toBeInTheDocument();
      expect(document.activeElement).toBe(mode === "focused" ? other : document.body);
    });

    it("returns focus when the user moves away and deliberately re-enters", async () => {
      const { submit, resolve, field, triggerName } = setup();
      submit();
      screen.getByRole("button", { name: "Other control" }).focus();
      field.focus();
      expect(document.activeElement).toBe(field);
      await act(async () => resolve());
      await nextFrame();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: triggerName }));
    });

    it("keeps a failed draft retryable and restores focus on an ordinary retry", async () => {
      const { submit, reject, save, field, triggerName } = setup();
      submit();
      screen.getByRole("button", { name: "Other control" }).focus();
      await act(async () => reject(new Error("Try again")));
      expect(screen.getByRole("alert")).toHaveTextContent("Try again");
      expect(field).toHaveValue("New name");
      const retry = deferred();
      save.mockReturnValue(retry.promise);
      field.focus();
      submit();
      await act(async () => retry.resolve());
      await nextFrame();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: triggerName }));
    });
  });
}
