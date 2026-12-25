import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { DeferredDataManagementDialog } from "../../components/settings/DeferredDataManagementDialog";

const chunk = vi.hoisted(() => {
  let finish!: () => void;
  return { started: vi.fn(), pending: new Promise<void>((resolve) => { finish = resolve; }), finish: () => finish() };
});
vi.mock("../../components/settings/DataManagementDialog", async () => {
  chunk.started();
  await chunk.pending;
  const { useState } = await import("react");
  return { DataManagementDialog: ({ open, onClose }: { open: boolean; onClose: () => void }) => {
    const [count, setCount] = useState(0);
    return open ? <div role="dialog" aria-label="Loaded data management">
      <button type="button" onClick={() => setCount((n) => n + 1)}>Count {count}</button>
      <button type="button" onClick={onClose}>Close loaded</button>
    </div> : null;
  } };
});

function Harness({ restore }: { restore: (event: Event) => void }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" onClick={() => setOpen(true)}>Open data</button>
    <DeferredDataManagementDialog open={open} onClose={() => setOpen(false)} onCloseAutoFocus={restore} />
  </>;
}

it("defers the import, permits cancelling the first pending open, and retains loaded dialog state", async () => {
  const user = userEvent.setup();
  const restore = vi.fn((event: Event) => { event.preventDefault(); screen.getByRole("button", { name: "Open data" }).focus(); });
  render(<Harness restore={restore} />);
  const trigger = screen.getByRole("button", { name: "Open data" });
  expect(chunk.started).not.toHaveBeenCalled();
  await user.click(trigger);
  expect(screen.getByRole("dialog", { name: "Data Management" })).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("Opening data management");
  await waitFor(() => expect(chunk.started).toHaveBeenCalledOnce());
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(restore).toHaveBeenCalledOnce();

  await user.click(trigger);
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(restore).toHaveBeenCalledTimes(2);

  await user.click(trigger);
  await act(async () => chunk.finish());
  const loaded = await screen.findByRole("dialog", { name: "Loaded data management" });
  expect(loaded).toBeVisible();
  // Resolving a pending dialog must not restore focus to its old opener.
  expect(restore).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "Count 0" }));
  fireEvent.click(screen.getByRole("button", { name: "Close loaded" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await user.click(trigger);
  expect(await screen.findByRole("button", { name: "Count 1" })).toBeVisible();
  expect(chunk.started).toHaveBeenCalledOnce();
});
