import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { saveFocusRecording, useFocusRecording } from "../../components/focus/focusRecording";
import { useAppStore } from "../../store/appStore";
import { initialFocusTimerData, useFocusTimerStore } from "../../store/focusTimerStore";

const { insert } = vi.hoisted(() => ({ insert: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { from: () => ({ upsert: insert }) } }));

const owner = (id: string) => ({ id } as NonNullable<ReturnType<typeof useAppStore.getState>["user"]>);
const row = { id: "row-a", user_id: "a", duration_seconds: 1500, target_type: null, target_id: null, completed_at: "2026-06-15T12:00:00Z" };

beforeEach(() => {
  useAppStore.setState({ user: owner("a") });
  useFocusTimerStore.setState({ ...initialFocusTimerData, runId: "run-a", status: "complete" });
  useFocusRecording.setState({ receipt: null });
  insert.mockReset();
});

afterEach(() => {
  useFocusTimerStore.setState(initialFocusTimerData);
  useAppStore.setState({ user: null });
});

it("never republishes a receipt that settled after changing accounts", async () => {
  let answer = () => {};
  insert.mockImplementationOnce(() => new Promise((resolve) => { answer = () => resolve({ error: null }); }));
  const write = saveFocusRecording({ runId: "run-a", userId: "a", status: "saving", row });
  expect(useFocusRecording.getState().receipt?.status).toBe("saving");
  useAppStore.setState({ user: owner("b") });
  useAppStore.setState({ user: owner("a") });
  answer();
  await write;
  expect(useFocusRecording.getState().receipt).toBeNull();
  expect(insert).toHaveBeenCalledTimes(1);
});
