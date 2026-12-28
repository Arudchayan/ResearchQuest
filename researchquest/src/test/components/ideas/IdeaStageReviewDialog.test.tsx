import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { IdeaStageReviewDialog } from "../../../components/ideas/IdeaStageReviewDialog";
import type { Idea } from "../../../types/database";

const idea = (overrides: Partial<Idea> = {}): Idea => ({
  id: "i1",
  user_id: "u",
  title: "Reviewed idea",
  stage: "Developing",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...overrides,
});

describe("IdeaStageReviewDialog", () => {
  it("says that there is no evidence, and still lets the idea move, with a reason", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<IdeaStageReviewDialog move={{ idea: idea(), nextStage: "Supported" }} onCancel={vi.fn()} onConfirm={onConfirm} />);
    expect(screen.getByRole("dialog", { name: "Move to Supported" })).toHaveTextContent("Recorded so far: No evidence yet.");
    await user.type(screen.getByLabelText("Why now?"), " Pilot data ");
    await user.click(screen.getByRole("button", { name: "Move to Supported" }));
    expect(onConfirm).toHaveBeenCalledWith("Pilot data");
  });

  it("counts what is recorded, and can be called off", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const evidence = { linked_note_ids: ["n1"], linked_paper_ids: ["p1"], evidence_annotations: { p1: { stance: "supports" as const } } };
    render(<IdeaStageReviewDialog move={{ idea: idea(evidence), nextStage: "Mature" }} onCancel={onCancel} onConfirm={vi.fn()} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("1 for, 0 against. 1 not yet judged. You have not recorded any counter-evidence.");
    await user.click(screen.getByRole("button", { name: "Keep in Developing" }));
    expect(onCancel).toHaveBeenCalled();
  });
});
