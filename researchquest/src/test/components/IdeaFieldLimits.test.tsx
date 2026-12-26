import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IdeaBoardCreateDialog } from "../../components/ideas/IdeaBoardDialogs";
import { IdeaDetailView } from "../../components/entities/IdeaDetailView";
import { TooltipProvider } from "../../components/ui/tooltip";
import type { Idea } from "../../types/database";

vi.mock("../../components/ideas/IdeaEvidenceSection", () => ({ IdeaEvidenceSection: () => null }));
vi.mock("../../components/topics/TopicSelector", () => ({ TopicSelector: () => null }));
vi.mock("../../components/offline/OfflinePins", () => ({ PinOffline: () => null }));

const idea = (overrides: Partial<Idea> = {}): Idea =>
  ({
    id: "idea-1",
    user_id: "user-1",
    title: "Short title",
    description: "Short description",
    stage: "Seed",
    linked_note_ids: [],
    linked_paper_ids: [],
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  }) as Idea;

const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });

async function edit(current: Idea) {
  const onUpdate = vi.fn().mockResolvedValue(true);
  const user = userEvent.setup();
  render(
    <TooltipProvider>
      <IdeaDetailView idea={current} onUpdate={onUpdate} />
    </TooltipProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Edit idea" }));
  const save = () => user.click(screen.getByRole("button", { name: "Save changes" }));
  return { onUpdate, save };
}

describe("idea text limits", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps an over-length capture whole and blocks it until shortened", async () => {
    const createIdea = vi.fn().mockResolvedValue(null);
    const user = userEvent.setup();
    render(
      <IdeaBoardCreateDialog
        isCreateDialogOpen
        setIsCreateDialogOpen={vi.fn()}
        createIdea={createIdea}
        onCloseAutoFocus={vi.fn()}
      />,
    );
    type("Title", "t".repeat(258));
    type("Description", "d".repeat(5001));

    const title = screen.getByRole("textbox", { name: "Title" });
    expect(title).toHaveValue("t".repeat(258));
    expect(title).toHaveAccessibleDescription(/258\/255.*3 over the limit/);
    expect(screen.getByRole("textbox", { name: "Description" })).toHaveAccessibleDescription(
      /5001\/5000.*1 over the limit/,
    );
    expect(screen.getByRole("button", { name: "Create Idea" })).toBeDisabled();

    type("Title", "t".repeat(255));
    type("Description", "d".repeat(5000));
    await user.click(screen.getByRole("button", { name: "Create Idea" }));
    expect(createIdea).toHaveBeenCalledWith(
      expect.objectContaining({ title: "t".repeat(255), description: "d".repeat(5000) }),
    );
  });

  it("refuses an over-length edit before writing, then saves the shortened draft", async () => {
    const { onUpdate, save } = await edit(idea());
    type("Idea title", "t".repeat(256));
    type("Idea description", "First line\nsecond line " + "d".repeat(5000));
    await save();

    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.getByText("Shorten the text that is over its limit, then save.")).toBeInTheDocument();

    type("Idea title", "A shorter title");
    type("Idea description", "First line\nsecond line");
    await save();
    expect(onUpdate).toHaveBeenCalledWith(
      "idea-1",
      { title: "A shorter title", description: "First line\nsecond line" },
      "Seed",
      expect.objectContaining({ title: idea().title }),
    );
  });

  it("shows older over-length text in full and still allows a rename", async () => {
    const long = "d".repeat(6000);
    const { onUpdate, save } = await edit(idea({ description: long }));
    expect(screen.getByRole("textbox", { name: "Idea description" })).toHaveValue(long);

    type("Idea title", "Renamed");
    await save();
    expect(onUpdate).toHaveBeenCalledWith("idea-1", { title: "Renamed" }, "Seed", expect.objectContaining({ title: idea().title }));
  });
});
