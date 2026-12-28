import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { PaperDetailView } from "../../components/entities/PaperDetailView";
import { TooltipProvider } from "../../components/ui/tooltip";
import type { Paper } from "../../types/database";

vi.mock("../../components/topics/TopicSelector", () => ({ TopicSelector: () => null }));
vi.mock("../../hooks/usePaperLinkedNote", () => ({
  usePaperLinkedNote: () => ({ createPaperLinkedNote: vi.fn(), isCreatingLinkedNote: false }),
}));

const paper: Paper = {
  id: "p1",
  user_id: "user1",
  title: "A paper",
  authors: ["Author A"],
  status: "To Read",
  created_at: "2023-01-01T00:00:00Z",
  updated_at: "2023-01-01T00:00:00Z",
};

const renderPaper = (patch: Partial<Paper>) =>
  render(
    <TooltipProvider>
      <PaperDetailView paper={{ ...paper, ...patch }} onUpdate={vi.fn()} />
    </TooltipProvider>,
  );

describe("reading progress", () => {
  it("claims none for an unread paper", () => {
    renderPaper({});
    expect(screen.queryByText(/% (read|complete)/)).not.toBeInTheDocument();
  });

  it("comes from the recorded page, not the status", () => {
    renderPaper({ status: "Reading", reading_position: "14 of 32" });
    expect(screen.getByText("Page 14 of 32 · 44% read")).toBeInTheDocument();
  });
});
