import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import InsightsView from "../../components/insights/InsightsView";
import { readFocusHistory } from "../../components/insights/focusHistory";
import { buildDemoTables, DEMO_USER_ID } from "../../lib/demoData";
import { useLibraryStore } from "../../store/libraryStore";
import type { Paper } from "../../types/database";
import type { FocusInsightRow } from "../../utils/insights";

vi.mock("../../components/insights/focusHistory", () => ({ readFocusHistory: vi.fn() }));

afterEach(() => {
  useLibraryStore.setState({ papers: [], ideas: [], notes: [] });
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
  expect(papers.getByRole("row", { name: /^Read 2$/ })).toBeVisible();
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
  fireEvent.click(screen.getByRole("button", { name: "Retry focus history" }));
  await screen.findByRole("heading", { name: "Focus time" });
  expect(table("Focus time").getAllByRole("row").at(-1)).toHaveTextContent(/ 0$|0$/);
});
