import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useFeedPromotionFlow } from "../../hooks/useFeedPromotionFlow";
import type { FeedPromotionPreview } from "../../hooks/useFeedItems";
import type { FeedItem } from "../../types/database";

const paper = { id: "paper-lead", title: "Paper lead" } as FeedItem;
const task = { id: "task-lead", title: "Task lead" } as FeedItem;
const paperPreview: FeedPromotionPreview = { item: paper, target: "paper", reusable: null };
const taskPreview: FeedPromotionPreview = { item: task, target: "task", reusable: null };

function setup() {
  let finishPaper!: (value: FeedPromotionPreview) => void;
  const pendingPaper = new Promise<FeedPromotionPreview>((resolve) => { finishPaper = resolve; });
  const previewFeedPromotion = vi.fn()
    .mockReturnValueOnce(pendingPaper)
    .mockResolvedValue(taskPreview);
  const promoteFeedItem = vi.fn().mockResolvedValue(true);
  const { result } = renderHook(() => useFeedPromotionFlow({ previewFeedPromotion, promoteFeedItem }));
  return { result, finishPaper, promoteFeedItem };
}

describe("Feed promotion previews", () => {
  it("keeps the Task preview when an older Paper lookup resolves", async () => {
    const { result, finishPaper, promoteFeedItem } = setup();
    const oldRequest = result.current.requestPromotion(paper, "paper");
    await act(async () => { await result.current.requestPromotion(task, "task"); });
    expect(result.current.promotion).toBe(taskPreview);

    await act(async () => { finishPaper(paperPreview); await oldRequest; });
    expect(result.current.promotion).toBe(taskPreview);
    expect(promoteFeedItem).not.toHaveBeenCalled();

    const options = { confirmed: true };
    await act(async () => { await result.current.confirmPromotion(options); });
    expect(promoteFeedItem).toHaveBeenCalledExactlyOnceWith("task-lead", "task", options);
    expect(result.current.promotion).toBeNull();
  });

  it("keeps the dialog closed after Cancel even if the Paper lookup finishes later", async () => {
    const { result, finishPaper, promoteFeedItem } = setup();
    const oldRequest = result.current.requestPromotion(paper, "paper");
    await act(async () => { await result.current.requestPromotion(task, "task"); });
    expect(result.current.promotion).toBe(taskPreview);

    act(() => { result.current.cancelPromotion(); });
    await act(async () => { finishPaper(paperPreview); await oldRequest; });
    expect(result.current.promotion).toBeNull();
    expect(promoteFeedItem).not.toHaveBeenCalled();
  });
});
