import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prefetchPlanChunks } from "../../lib/prefetchChunks";

const { dashboard, palette } = vi.hoisted(() => ({ dashboard: vi.fn(), palette: vi.fn() }));

beforeEach(() => {
  vi.resetModules();
  vi.doMock("../../components/dashboard/Dashboard", () => dashboard());
  vi.doMock("../../components/layout/CommandPalette", () => palette());
  dashboard.mockReset().mockReturnValue({ Dashboard: () => null });
  palette.mockReset().mockReturnValue({ CommandPalette: () => null });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal("navigator", { connection: { saveData: false } });
  vi.stubGlobal("requestIdleCallback", undefined);
});

afterEach(() => {
  vi.doUnmock("../../components/dashboard/Dashboard");
  vi.doUnmock("../../components/layout/CommandPalette");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("loads both imports when the idle callback runs", async () => {
  const schedule = vi.fn<(callback: () => void, options: object) => void>();
  vi.stubGlobal("requestIdleCallback", schedule);
  prefetchPlanChunks();
  expect(schedule).toHaveBeenCalledWith(expect.any(Function), { timeout: 4000 });
  expect(dashboard).not.toHaveBeenCalled();
  expect(palette).not.toHaveBeenCalled();
  schedule.mock.calls[0][0]();
  await vi.dynamicImportSettled();
  expect(dashboard).toHaveBeenCalledOnce();
  expect(palette).toHaveBeenCalledOnce();
});

it("does not schedule anything with data saver enabled", () => {
  const idle = vi.fn();
  const timeout = vi.spyOn(window, "setTimeout");
  vi.stubGlobal("requestIdleCallback", idle);
  vi.stubGlobal("navigator", { connection: { saveData: true } });
  prefetchPlanChunks();
  expect(idle).not.toHaveBeenCalled();
  expect(timeout).not.toHaveBeenCalled();
});

it("checks visibility when work runs", async () => {
  const idle = vi.fn<(callback: () => void) => void>();
  vi.stubGlobal("requestIdleCallback", idle);
  prefetchPlanChunks();
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  idle.mock.calls[0][0]();
  await vi.dynamicImportSettled();
  expect(dashboard).not.toHaveBeenCalled();
  expect(palette).not.toHaveBeenCalled();
});

it("falls back to a timer and continues if one import fails", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("navigator", undefined);
  dashboard.mockRejectedValueOnce(new Error("fixture import failed"));
  prefetchPlanChunks();
  expect(palette).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await vi.dynamicImportSettled();
  expect(dashboard).toHaveBeenCalledOnce();
  expect(palette).toHaveBeenCalledOnce();
});
