import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useUndoDelete } from "../../hooks/useUndoDelete";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), dismiss: vi.fn() } }));

const click = { preventDefault: vi.fn() };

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

  const first = vi.mocked(toast.success).mock.calls[0]?.[1]?.action as { onClick: (event: Pick<Event, "preventDefault">) => Promise<void> };
  await first.onClick(click);
  await first.onClick(click);
  expect(restore).toHaveBeenCalledExactlyOnceWith(a);

  const second = vi.mocked(toast.success).mock.calls[1]?.[1]?.action as { onClick: (event: Pick<Event, "preventDefault">) => Promise<void> };
  await second.onClick(click);
  expect(restore.mock.calls).toEqual([[a], [b]]);
});

it("offers Undo for exactly as long as its message is on screen", async () => {
  vi.useFakeTimers();
  const restore = vi.fn(async () => {});
  const { result } = renderHook(() => useUndoDelete(async () => true, restore));
  await act(() => result.current.handleDeleteWithUndo({ id: "a" }));
  await act(() => result.current.handleDeleteWithUndo({ id: "b" }));
  const [held, closed] = vi.mocked(toast.success).mock.calls.map(([, options]) => options as unknown as {
    action: { onClick: (event: Pick<Event, "preventDefault">) => Promise<void> }; onAutoClose: () => void;
  });
  // Someone kept the pointer or the keyboard focus on the first message, so it is still there.
  vi.advanceTimersByTime(60_000);
  await held?.action.onClick(click);
  expect(restore).toHaveBeenCalledExactlyOnceWith({ id: "a" });

  closed?.onAutoClose();
  await closed?.action.onClick(click);
  expect(restore).toHaveBeenCalledTimes(1);
});

it("keeps a Retry Undo action when a restore is not confirmed, then restores once", async () => {
  const restore = vi
    .fn<(item: { id: string }) => Promise<{ id: string } | null>>()
    .mockResolvedValueOnce(null)
    .mockImplementation(async (item) => item);
  const { result } = renderHook(() => useUndoDelete(async () => true, restore));
  const a = { id: "a" };
  await act(() => result.current.handleDeleteWithUndo(a));

  const first = vi.mocked(toast.success).mock.calls[0]?.[1]?.action as { label: string; onClick: (event: Pick<Event, "preventDefault">) => Promise<void> };
  expect(first.label).toBe("Undo");
  await first.onClick(click);
  expect(click.preventDefault).toHaveBeenCalledTimes(1);

  const retry = vi.mocked(toast.success).mock.calls[1]?.[1]?.action as { label: string; onClick: (event: Pick<Event, "preventDefault">) => Promise<void> };
  expect(retry.label).toBe("Retry Undo");
  await retry.onClick(click);
  await retry.onClick(click);
  expect(restore).toHaveBeenCalledTimes(2);
  const ids = vi.mocked(toast.success).mock.calls.map(([, options]) => options?.id);
  expect(new Set(ids).size).toBe(2);
  expect(vi.mocked(toast.dismiss).mock.calls).toEqual(ids.map((id) => [id]));
});
