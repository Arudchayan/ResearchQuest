import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReadingBreakdown } from "../../../components/topics/ReadingBreakdown";

const result = vi.hoisted(() => ({ current: { data: [] as unknown[], count: 0, error: null as unknown } }));

vi.mock("../../../lib/supabase", () => {
  const query = {
    select: () => query,
    eq: () => query,
    then: (done: (value: unknown) => void) => Promise.resolve(result.current).then(done),
  };
  return { supabase: { from: () => query } };
});

const rows = (...statuses: string[]) => ({
  data: statuses.map((status) => ({ papers: { status } })),
  count: statuses.length,
  error: null,
});

describe("ReadingBreakdown", () => {
  it("counts each status and follows a change to a linked paper", async () => {
    result.current = rows("To Read", "Reading", "Read");
    const view = render(<ReadingBreakdown topicId="t" userId="u" links={1} />);
    expect(await screen.findByRole("group", { name: "Reading progress" })).toHaveTextContent(
      "Linked papers: 1 To Read · 1 Reading · 1 Read",
    );
    result.current = rows("Read", "Reading", "Read");
    view.rerender(<ReadingBreakdown topicId="t" userId="u" links={2} />);
    await waitFor(() => expect(screen.getByRole("group")).toHaveTextContent("0 To Read · 1 Reading · 2 Read"));
  });

  it("stays quiet for no papers or a partial read", async () => {
    result.current = { ...rows("Read"), count: 2 };
    render(<ReadingBreakdown topicId="t" userId="u" links={1} />);
    await Promise.resolve();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });
});
