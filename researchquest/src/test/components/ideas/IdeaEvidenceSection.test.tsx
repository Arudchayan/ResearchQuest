import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IdeaEvidenceSection } from "../../../components/ideas/IdeaEvidenceSection";
import { useAppStore } from "../../../store/appStore";
import type { Idea, Note, Paper } from "../../../types/database";

const note = (id: string, title: string): Note => ({
  id,
  user_id: "u",
  title,
  markdown_body: "",
  tags: [],
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
});
const paper = (id: string, title: string): Paper => ({
  id,
  user_id: "u",
  title,
  authors: [],
  status: "to-read",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
});

const baseIdea: Idea = {
  id: "idea-1",
  user_id: "u",
  title: "Idea",
  stage: "Developing",
  linked_note_ids: ["n-live", "n-deleted"],
  linked_paper_ids: ["p-live"],
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("IdeaEvidenceSection", () => {
  beforeEach(() => {
    useAppStore.setState({
      notes: [note("n-live", "Methods note"), note("n-other", "Unlinked note")],
      papers: [paper("p-live", "Key paper"), paper("p-other", "Unlinked paper")],
    });
  });

  it("shows two destination links and an unavailable state for a removed source", () => {
    render(<IdeaEvidenceSection idea={baseIdea} onUpdate={vi.fn()} />);
    expect(screen.getByRole("link", { name: "Methods note" })).toHaveAttribute(
      "href",
      "/notes/n-live",
    );
    expect(screen.getByRole("link", { name: "Key paper" })).toHaveAttribute(
      "href",
      "/papers/p-live",
    );
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByText("Unavailable note")).toBeInTheDocument();
    // Unclassified legacy links stay readable.
    expect(screen.getAllByText("Unclassified")).toHaveLength(3);
  });

  it("links an existing note or paper and removes one link without touching the other", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(true);
    render(<IdeaEvidenceSection idea={baseIdea} onUpdate={onUpdate} />);

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Link an existing note" }),
      "Unlinked note",
    );
    expect(onUpdate).toHaveBeenLastCalledWith(
      "idea-1",
      { evidence_change: { kind: "note", link: ["n-other"] } },
      "Developing",
    );

    await user.click(screen.getByRole("button", { name: "Remove Key paper from idea" }));
    expect(onUpdate).toHaveBeenLastCalledWith("idea-1", { evidence_change: { unlink: "p-live" } }, "Developing");
  });

  it("saves a stance and rationale, and clears the entry when both are emptied", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(true);
    const { rerender } = render(<IdeaEvidenceSection idea={baseIdea} onUpdate={onUpdate} />);

    await user.click(screen.getByRole("button", { name: "Edit evidence details for Key paper" }));
    await user.selectOptions(screen.getByLabelText("Stance for Key paper"), "challenges");
    await user.type(screen.getByLabelText("Rationale for Key paper"), "Fails to replicate");
    await user.click(screen.getByRole("button", { name: "Save evidence details" }));
    expect(onUpdate).toHaveBeenLastCalledWith(
      "idea-1",
      { evidence_change: { annotate: "p-live", annotation: { stance: "challenges", rationale: "Fails to replicate" } } },
      "Developing",
    );

    const annotated: Idea = {
      ...baseIdea,
      evidence_annotations: { "p-live": { stance: "challenges", rationale: "Fails to replicate" } },
    };
    rerender(<IdeaEvidenceSection idea={annotated} onUpdate={onUpdate} />);
    const row = screen.getByRole("link", { name: "Key paper" }).closest("li")!;
    expect(within(row).getByText("Challenges")).toBeInTheDocument();
    expect(within(row).getByText("Fails to replicate")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit evidence details for Key paper" }));
    await user.selectOptions(screen.getByLabelText("Stance for Key paper"), "");
    await user.clear(screen.getByLabelText("Rationale for Key paper"));
    await user.click(screen.getByRole("button", { name: "Save evidence details" }));
    await waitFor(() =>
      expect(onUpdate).toHaveBeenLastCalledWith("idea-1", { evidence_change: { annotate: "p-live", annotation: {} } }, "Developing"),
    );
  });
});
