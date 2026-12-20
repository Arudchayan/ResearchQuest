import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useUndoDelete } from "../../hooks/useUndoDelete";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), dismiss: vi.fn() } }));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

it("binds each Undo toast to its own deletion, and restores it once", async () => {
  const restore = vi.fn(async () => {});
  const { result } = renderHook(() => useUndoDelete(async () => true, restore));
  const a = { id: "a" };
  const b = { id: "b" };

  await act(() => result.current.handleDeleteWithUndo(a));
  await act(() => result.current.handleDeleteWithUndo(b));

  const first = vi.mocked(toast.success).mock.calls[0]?.[1]?.action as { onClick: () => Promise<void> };
  await first.onClick();
  await first.onClick();
  expect(restore).toHaveBeenCalledExactlyOnceWith(a);

  const second = vi.mocked(toast.success).mock.calls[1]?.[1]?.action as { onClick: () => Promise<void> };
  await second.onClick();
  expect(restore.mock.calls).toEqual([[a], [b]]);
});

it("does not restore an expired deletion", async () => {
  vi.useFakeTimers();
  const restore = vi.fn(async () => {});
  const { result } = renderHook(() => useUndoDelete(async () => true, restore));
  await act(() => result.current.handleDeleteWithUndo({ id: "a" }));
  const action = vi.mocked(toast.success).mock.calls[0]?.[1]?.action as { onClick: () => Promise<void> };
  vi.advanceTimersByTime(6000);
  await action.onClick();
  expect(restore).not.toHaveBeenCalled();
});
