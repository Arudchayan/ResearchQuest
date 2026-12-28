import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import InsightsView from "../../components/insights/InsightsView";
import { readFocusHistory, readFocusTopicBreakdown } from "../../components/insights/focusHistory";
import { buildDemoTables, DEMO_USER_ID } from "../../lib/demoData";
import { useLibraryStore } from "../../store/libraryStore";
import { useTopicsStore } from "../../store/topicsStore";
import type { Paper, Topic } from "../../types/database";
import type { FocusInsightRow } from "../../utils/insights";

vi.mock("../../components/insights/focusHistory", () => ({
  readFocusHistory: vi.fn(),
  readFocusTopicBreakdown: vi.fn(async (_owner: string, rows: FocusInsightRow[]) => rows),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  useLibraryStore.setState({ papers: [], ideas: [], notes: [] });
  useTopicsStore.setState({ topics: [] });
  vi.resetAllMocks();
});

function table(title: string) {
  const chart = within(screen.getByRole("region", { name: title }));
  fireEvent.click(chart.getByText("Data table"));
  return within(chart.getByRole("table", { name: title }));
}

it("shows hand-counted demo reading states and 125 focus minutes in the latest week", async () => {
  const demo = buildDemoTables();
  useLibraryStore.setState({ papers: demo.papers as unknown as Paper[] });
  vi.mocked(readFocusHistory).mockResolvedValue(demo.focus_sessions as unknown as FocusInsightRow[]);
  render(<InsightsView owner={DEMO_USER_ID} />);
  const papers = table("Paper reading status");
  expect(papers.getByRole("row", { name: /^Read 11$/ })).toBeVisible();
  await screen.findByRole("heading", { name: "Focus time" });
  expect(table("Focus time").getAllByRole("row").at(-1)).toHaveTextContent("125");
  fireEvent.change(screen.getByLabelText("Weekly date range"), { target: { value: "4" } });
  expect(table("Notes created").getAllByRole("row")).toHaveLength(5);
});

it("drops late focus results from a different owner and distinguishes a failure from no activity", async () => {
  let finish: (rows: FocusInsightRow[]) => void = () => {};
  vi.mocked(readFocusHistory)
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce([]);
  const { rerender } = render(<InsightsView owner="old" />);
  rerender(<InsightsView owner="new" />);
  expect(await screen.findByText("Couldn’t load focus history.")).toBeVisible();
  await act(async () => finish([{ duration_seconds: 120, completed_at: new Date().toISOString(), target_id: null, target_type: null }]));
  expect(screen.queryByRole("heading", { name: "Focus time" })).not.toBeInTheDocument();
  expect(readFocusTopicBreakdown).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry focus history" }));
  await screen.findByRole("heading", { name: "Focus time" });
  expect(table("Focus time").getAllByRole("row").at(-1)).toHaveTextContent(/ 0$|0$/);
});

const focusFixture: FocusInsightRow[] = [
  { duration_seconds: 7200, completed_at: new Date().toISOString(), target_type: "note", target_id: "focus-note" },
  { duration_seconds: 300, completed_at: new Date().toISOString(), target_type: null, target_id: null },
];

function topicFixture() {
  useTopicsStore.setState({ topics: [
    { id: "topic-a", user_id: "a", name: "Synthetic topic A" },
    { id: "topic-b", user_id: "b", name: "Synthetic topic B" },
  ] as Topic[] });
}

it("keeps weekly totals visible and retries only the topic lookup", async () => {
  topicFixture();
  let finish: (rows: FocusInsightRow[]) => void = () => {};
  vi.mocked(readFocusHistory).mockResolvedValue(focusFixture);
  vi.mocked(readFocusTopicBreakdown)
    .mockRejectedValueOnce(new Error("topic links unavailable"))
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  render(<InsightsView owner="a" />);

  const retry = await screen.findByRole("button", { name: "Retry focus topic breakdown" });
  expect(screen.getByText("Couldn’t load the focus topic breakdown.")).toBeVisible();
  const weekTable = table("Focus time");
  expect(weekTable.getAllByRole("row").at(-1)).toHaveTextContent("125");
  expect(screen.queryByRole("table", { name: "Focus by topic" })).not.toBeInTheDocument();
  retry.focus();
  fireEvent.click(retry);
  expect(retry).toHaveFocus();
  expect(retry).toHaveAttribute("aria-disabled", "true");
  expect(weekTable.getAllByRole("row").at(-1)).toHaveTextContent("125");
  fireEvent.click(retry);
  expect(readFocusHistory).toHaveBeenCalledOnce();
  expect(readFocusTopicBreakdown).toHaveBeenCalledTimes(2);
  expect(readFocusTopicBreakdown).toHaveBeenLastCalledWith("a", focusFixture, expect.any(AbortSignal));

  await act(async () => finish([{ ...focusFixture[0], topicIds: ["topic-a"] }, focusFixture[1]]));
  expect(table("Focus by topic").getByRole("row", { name: /Synthetic topic A 120/ })).toBeVisible();
  expect(weekTable.getAllByRole("row").at(-1)).toHaveTextContent("125");
});

it("ignores late topic lookup results after the owner changes", async () => {
  topicFixture();
  let finishA: (rows: FocusInsightRow[]) => void = () => {};
  vi.mocked(readFocusHistory).mockResolvedValue(focusFixture);
  vi.mocked(readFocusTopicBreakdown)
    .mockImplementationOnce(() => new Promise((resolve) => { finishA = resolve; }))
    .mockResolvedValueOnce([{ ...focusFixture[0], topicIds: ["topic-b"] }, focusFixture[1]]);
  const { rerender } = render(<InsightsView owner="a" />);
  await waitFor(() => expect(readFocusTopicBreakdown).toHaveBeenCalledOnce());

  await act(async () => { rerender(<InsightsView owner="b" />); });
  await within(screen.getByRole("region", { name: "Focus by topic" })).findByText("Data table");
  const breakdown = table("Focus by topic");
  await act(async () => finishA([{ ...focusFixture[0], topicIds: ["topic-a"] }]));
  expect(breakdown.getByRole("row", { name: /Synthetic topic B 120/ })).toBeVisible();
  expect(screen.queryByText("Synthetic topic A")).not.toBeInTheDocument();
});

it("shows selected calendar-week totals without new reads and hides them during owner change", async () => {
  const today = new Date();
  const prior = new Date(today);
  prior.setDate(prior.getDate() - 7);
  const recent = { duration_seconds: 1800, completed_at: today.toISOString(), target_type: "task", target_id: "synthetic-task" };
  const old = { duration_seconds: 900, completed_at: prior.toISOString(), target_type: "note", target_id: "synthetic-note" };
  let resolveB: (rows: FocusInsightRow[]) => void = () => {};
  vi.mocked(readFocusHistory).mockResolvedValueOnce([recent, old])
    .mockImplementationOnce(() => new Promise(resolve => { resolveB = resolve; }));
  vi.mocked(readFocusTopicBreakdown).mockRejectedValue(new Error("topic links unavailable"));
  const { rerender } = render(<InsightsView owner="a" />);
  const pane = within(await screen.findByRole("region", { name: "Focus by calendar week" }));
  const selector = pane.getByLabelText("Focus week");
  expect(pane.getByRole("row", { name: "Tasks 30 min" })).toBeVisible();
  const previous = within(selector).getAllByRole("option")[1]!;
  fireEvent.change(selector, { target: { value: previous.getAttribute("value") } });
  expect(pane.getByRole("row", { name: "Notes 15 min" })).toBeVisible();
  expect(readFocusHistory).toHaveBeenCalledOnce();
  rerender(<InsightsView owner="b" />);
  expect(screen.queryByRole("region", { name: "Focus by calendar week" })).not.toBeInTheDocument();
  await act(async () => resolveB([]));
  const next = within(await screen.findByRole("region", { name: "Focus by calendar week" }));
  expect(next.getByRole("status")).toHaveTextContent("0 min total");
});

const midnightRows: FocusInsightRow[] = [
  { completed_at: new Date(2026, 11, 14, 12).toISOString(), target_type: "paper", target_id: null, duration_seconds: 900 },
  { completed_at: new Date(2026, 11, 28, 0, 1).toISOString(), target_type: "note", target_id: null, duration_seconds: 60 },
];

it.each([
  { choice: "", expected: "2026-12-28", moved: false },
  { choice: "2026-12-14", expected: "2026-12-14", moved: false },
  { choice: "2026-11-30", expected: "2026-12-28", moved: false },
  { choice: "2026-12-14", expected: "2026-12-14", moved: true },
])("keeps truthful week selection and focus on Sunday-to-Monday refresh ($choice, moved=$moved)", async ({ choice, expected, moved }) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 27, 23, 59));
  vi.mocked(readFocusHistory).mockResolvedValue(midnightRows.slice(0, 1));
  vi.mocked(readFocusTopicBreakdown).mockResolvedValue([]);
  render(<InsightsView owner="a" />);
  const range = screen.getByLabelText("Weekly date range");
  await screen.findByRole("region", { name: "Focus by calendar week" });
  fireEvent.change(range, { target: { value: "4" } });
  await waitFor(() => expect(screen.queryByText("Loading focus history…")).not.toBeInTheDocument());
  const pane = within(screen.getByRole("region", { name: "Focus by calendar week" }));
  const selector = pane.getByLabelText("Focus week");
  expect(selector).toHaveValue("2026-12-21");
  expect(within(selector).getAllByRole("option")).toHaveLength(4);
  selector.focus();
  if (choice) fireEvent.change(selector, { target: { value: choice } });
  let finish: (rows: FocusInsightRow[]) => void = () => {};
  vi.mocked(readFocusHistory).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => {
    vi.setSystemTime(new Date(2026, 11, 28, 0, 2));
    window.dispatchEvent(new Event("focus"));
  });
  expect(pane.getByRole("status")).toHaveTextContent("Loading focus history…");
  expect(pane.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Focus week")).toBe(selector);
  expect(selector).toHaveValue(expected);
  expect(selector).toHaveFocus();
  if (moved) range.focus();
  await act(async () => finish(midnightRows));
  expect(screen.getByLabelText("Focus week")).toBe(selector);
  expect(selector).toHaveValue(expected);
  expect(moved ? range : selector).toHaveFocus();
  expect(pane.getByRole("status")).toHaveTextContent(expected === "2026-12-14" ? "15 min total" : "1 min total");
  expect(readFocusHistory).toHaveBeenCalledTimes(3);
});

it("retires same-owner selection and pending focus history across an A → B → A transition", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 27, 23, 59));
  let finishB: (rows: FocusInsightRow[]) => void = () => {};
  let finishA: (rows: FocusInsightRow[]) => void = () => {};
  vi.mocked(readFocusHistory).mockResolvedValueOnce(midnightRows.slice(0, 1))
    .mockImplementationOnce(() => new Promise(resolve => { finishB = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { finishA = resolve; }));
  vi.mocked(readFocusTopicBreakdown).mockResolvedValue([]);
  const { rerender } = render(<InsightsView owner="a" />);
  const select = await screen.findByLabelText("Focus week");
  select.focus();
  fireEvent.change(select, { target: { value: "2026-12-14" } });
  expect(select).toHaveValue("2026-12-14");
  rerender(<InsightsView owner="b" />);
  expect(screen.queryByLabelText("Focus week")).not.toBeInTheDocument();
  rerender(<InsightsView owner="a" />);
  expect(screen.queryByLabelText("Focus week")).not.toBeInTheDocument();
  expect(screen.getByText("Loading focus history…")).toBeVisible();
  await act(async () => finishB(midnightRows));
  expect(screen.queryByLabelText("Focus week")).not.toBeInTheDocument();
  await act(async () => finishA([]));
  const fresh = screen.getByLabelText("Focus week");
  expect(fresh).not.toBe(select);
  expect(fresh).toHaveValue("2026-12-21");
  expect(fresh).not.toHaveFocus();
  expect(within(screen.getByRole("region", { name: "Focus by calendar week" })).getByRole("status")).toHaveTextContent("0 min total");
});
