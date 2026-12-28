import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { Toaster } from "sonner";
import { expect, it, vi } from "vitest";

import { useUndoDelete } from "../../hooks/useUndoDelete";

// In steps, because act() holds back what is rendered until it ends.
const wait = async (ms: number) => {
  for (let waited = 0; waited < ms; waited += 25) await act(() => new Promise((resolve) => { setTimeout(resolve, 25); }));
};

// Sonner takes 200 ms to close a message. The reply comes at once, while it would be closing, and after.
it.each([0, 150, 400])("keeps Retry Undo on screen when the restore fails after %i ms", async (reply) => {
  const item = { id: `item-${reply}` };
  const restore = vi.fn<(row: typeof item) => Promise<typeof item | null>>()
    .mockImplementationOnce(() => new Promise((resolve) => { setTimeout(() => resolve(null), reply); }))
    .mockImplementation((row) => Promise.resolve(row));
  render(<Toaster />);
  const { result } = renderHook(() => useUndoDelete(() => Promise.resolve(true), restore));
  await act(() => result.current.handleDeleteWithUndo(item));

  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
  await wait(reply + 700);
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Retry Undo" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Retry Undo" })).toBeNull());
  expect(restore.mock.calls).toEqual([[item], [item]]);
});
