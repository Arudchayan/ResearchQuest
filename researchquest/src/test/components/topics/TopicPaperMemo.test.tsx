import type { ComponentProps } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConnectedWork } from "../../../components/topics/ConnectedWork";
import type { ConnectedCategory } from "../../../hooks/useTopicConnectedWork";
import type { Paper } from "../../../types/database";

// Only the deterministic presentation helpers are needed; never contact a data provider.
vi.mock("../../../lib/topicConnectedWork", () => ({
  MEMO_LIMIT: 500,
  PAGE_SIZE: 50,
  PIN_LIMIT: 3,
  PREVIEW_SIZE: 3,
  PAPER_ROLES: [],
  PAPER_ROLE_LABELS: {},
  connectedItemTitle: (_kind: string, paper: Paper) => paper.title,
  isPaperRole: () => false,
  matchesConnectedQuery: (_kind: string, paper: Paper, query: string) => paper.title.toLowerCase().includes(query.trim().toLowerCase()),
}));

function fixture() {
  const requests: Array<{
    paperId: string;
    memo: string | null;
    resolve: (value: boolean) => void;
    reject: (error: Error) => void;
  }> = [];
  const onSaveMemo = vi.fn((paperId: string, memo: string | null) =>
    new Promise<boolean>((resolve, reject) => requests.push({ paperId, memo, resolve, reject })),
  );
  const empty: ConnectedCategory = {
    status: "ready", items: [], total: 0, error: null, loadingMore: false,
    moreError: null, meta: {}, extended: true,
  };
  const props: ComponentProps<typeof ConnectedWork> = {
    state: {
      notes: empty,
      ideas: empty,
      papers: {
        ...empty, total: 2,
        items: [
          { id: "a", title: "Paper A", abstract: "" } as Paper,
          { id: "b", title: "Paper B", abstract: "" } as Paper,
        ],
        meta: { a: { memo: "Original A" }, b: { memo: "Original B" } },
      },
    },
    recordedCounts: { notes: 0, ideas: 0, papers: 2 },
    references: { status: "idle", byPaper: {} },
    loading: false,
    onRefresh: vi.fn(), onRetry: vi.fn(), onLoadMore: vi.fn(), onLoadAll: vi.fn(),
    onOpen: vi.fn(), onOpenNote: vi.fn(), onAddExisting: vi.fn(), onRemove: vi.fn(),
    onSetRole: vi.fn(), onPin: vi.fn(), onOpenLatest: vi.fn(), onSaveMemo,
  };
  render(<><button type="button">Outside</button><ConnectedWork {...props} /></>);
  const row = (name: string) => within(screen.getByText(name).closest("li")!);
  const a = row("Paper A"), b = row("Paper B");
  const open = (scope: ReturnType<typeof within>) => fireEvent.click(scope.getByRole("button", { name: "Edit rationale" }));
  const input = (scope: ReturnType<typeof within>) => scope.getByRole("textbox");
  const save = (scope: ReturnType<typeof within>) => scope.getByRole("button", { name: "Save rationale" });
  const change = (scope: ReturnType<typeof within>, value: string) => fireEvent.change(input(scope), { target: { value } });
  const settle = async (index: number, value: boolean) => {
    await act(async () => requests[index]!.resolve(value));
  };
  return { a, b, open, input, save, change, settle, requests, onSaveMemo };
}

describe("Topic paper rationale save ownership", () => {
  it("keeps newer typing and fences duplicate activation while a save is pending", async () => {
    const f = fixture();
    f.open(f.a);
    f.change(f.a, "First");
    const save = f.save(f.a);
    save.focus();
    fireEvent.click(save);
    fireEvent.click(save);
    expect(f.onSaveMemo).toHaveBeenCalledTimes(1);
    expect(f.onSaveMemo).toHaveBeenCalledWith("a", "First");
    expect(save).toHaveFocus();
    expect(save).toHaveAttribute("aria-disabled", "true");
    f.change(f.a, "Newer");
    f.input(f.a).focus();
    await f.settle(0, true);
    expect(f.input(f.a)).toHaveValue("Newer");
    expect(f.input(f.a)).toHaveFocus();
    expect(f.save(f.a)).toHaveAttribute("aria-disabled", "false");
    fireEvent.click(f.save(f.a));
    expect(f.onSaveMemo).toHaveBeenLastCalledWith("a", "Newer");
    await f.settle(1, true);
  });

  it("preserves Cancel/reopen and same-value ABA revisions", async () => {
    const f = fixture();
    f.open(f.a);
    f.change(f.a, "A");
    fireEvent.click(f.save(f.a));
    fireEvent.click(f.a.getByRole("button", { name: "Cancel" }));
    f.open(f.a);
    f.change(f.a, "A");
    f.change(f.a, "B");
    f.change(f.a, "A");
    fireEvent.click(f.save(f.a));
    expect(f.onSaveMemo).toHaveBeenCalledTimes(1);
    await f.settle(0, true);
    expect(f.input(f.a)).toHaveValue("A");
    expect(f.save(f.a)).toHaveAttribute("aria-disabled", "false");
  });

  it("does not close same-editor ABA edits when the old save resolves", async () => {
    const f = fixture();
    f.open(f.a);
    f.change(f.a, "A");
    fireEvent.click(f.save(f.a));
    f.change(f.a, "B");
    f.change(f.a, "A");
    await f.settle(0, true);
    expect(f.input(f.a)).toHaveValue("A");
  });

  it("keeps failed and rejected saves retryable, respecting an explicit blank clear", async () => {
    const f = fixture();
    f.open(f.a);
    f.change(f.a, "First");
    fireEvent.click(f.save(f.a));
    f.change(f.a, "New on failure");
    await f.settle(0, false);
    expect(f.input(f.a)).toHaveValue("New on failure");
    fireEvent.click(f.save(f.a));
    await act(async () => f.requests[1]!.reject(new Error("synthetic rejection")));
    expect(f.input(f.a)).toHaveValue("New on failure");
    expect(f.save(f.a)).toHaveAttribute("aria-disabled", "false");
    f.change(f.a, "   ");
    const save = f.save(f.a);
    save.focus();
    fireEvent.click(save);
    expect(f.onSaveMemo).toHaveBeenLastCalledWith("a", null);
    await f.settle(2, true);
    expect(f.a.queryByRole("textbox")).not.toBeInTheDocument();
    expect(f.a.getByRole("button", { name: "Edit rationale" })).toHaveFocus();
  });

  it("retains same-paper in-flight ownership across search hide and reveal", async () => {
    const f = fixture();
    f.open(f.a);
    f.change(f.a, "Held A");
    fireEvent.click(f.save(f.a));
    const search = screen.getByRole("searchbox", { name: "Search connected work" });
    fireEvent.change(search, { target: { value: "Paper B" } });
    expect(screen.queryByText("Paper A")).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "" } });
    // Search removed the previous DOM row; use the newly mounted one.
    const row = within(screen.getByText("Paper A").closest("li")!);
    f.open(row);
    f.change(row, "New A");
    const save = f.save(row);
    save.focus();
    expect(save).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(save);
    expect(f.onSaveMemo).toHaveBeenCalledTimes(1);
    await f.settle(0, true);
    expect(f.input(row)).toHaveValue("New A");
    expect(save).toHaveFocus();
    expect(save).toHaveAttribute("aria-disabled", "false");
    fireEvent.click(save);
    expect(f.onSaveMemo).toHaveBeenLastCalledWith("a", "New A");
    await f.settle(1, true);
  });

  it("keeps independent paper rows and newer outside focus separate", async () => {
    const f = fixture();
    f.open(f.a);
    f.change(f.a, "First A");
    fireEvent.click(f.save(f.a));
    f.open(f.b);
    f.change(f.b, "First B");
    fireEvent.click(f.save(f.b));
    expect(f.onSaveMemo).toHaveBeenNthCalledWith(1, "a", "First A");
    expect(f.onSaveMemo).toHaveBeenNthCalledWith(2, "b", "First B");
    f.input(f.b).focus();
    await f.settle(0, true);
    expect(f.input(f.b)).toHaveFocus();
    expect(f.input(f.b)).toHaveValue("First B");
    const outside = screen.getByRole("button", { name: "Outside" });
    outside.focus();
    await f.settle(1, true);
    expect(outside).toHaveFocus();
  });
});
