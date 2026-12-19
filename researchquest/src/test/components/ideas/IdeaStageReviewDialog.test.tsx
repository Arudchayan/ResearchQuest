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
  it("warns about missing evidence but still lets the user continue with a reason", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <IdeaStageReviewDialog
        move={{ idea: idea(), nextStage: "Supported" }}
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByText(/No evidence is linked yet/)).toBeInTheDocument();
    await user.type(
      screen.getByLabelText("Reason for moving forward (optional)"),
      " Pilot data ",
    );
    await user.click(screen.getByRole("button", { name: "Move to Supported anyway" }));
    expect(onConfirm).toHaveBeenCalledWith("Pilot data");
  });

  it("acknowledges linked evidence and offers a plain continue", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <IdeaStageReviewDialog
        move={{
          idea: idea({
            linked_note_ids: ["n1"],
            linked_paper_ids: ["p1"],
            evidence_annotations: { n1: { stance: "supports" }, p1: { stance: "challenges" } },
          }),
          nextStage: "Supported",
        }}
        onCancel={onCancel}
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.getByText("Evidence linked: 1 note, 1 paper.")).toBeInTheDocument();
    expect(screen.getByText("1 supporting, 1 challenging, 0 unclassified.")).toBeInTheDocument();
    expect(screen.queryByText(/No evidence is linked yet/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move to Supported" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep in Developing" }));
    expect(onCancel).toHaveBeenCalled();
  });

  it("flags linked evidence with no supporting source", () => {
    render(
      <IdeaStageReviewDialog
        move={{ idea: idea({ linked_note_ids: ["n1"] }), nextStage: "Mature" }}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.getByText(/None of the linked evidence is marked as supporting/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move to Mature anyway" })).toBeInTheDocument();
  });
});
