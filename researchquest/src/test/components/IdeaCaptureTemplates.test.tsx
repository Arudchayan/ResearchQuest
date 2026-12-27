import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { IdeaBoardCreateDialog } from "../../components/ideas/IdeaBoardDialogs";
import type { Idea } from "../../types/database";

vi.mock("../../components/entities/IdeaDetailView", () => ({ IdeaDetailView: () => null }));

function setup(createIdea = vi.fn().mockResolvedValue(null)) {
  const setOpen = vi.fn();
  render(<IdeaBoardCreateDialog isCreateDialogOpen setIsCreateDialogOpen={setOpen} createIdea={createIdea} onCloseAutoFocus={vi.fn()} />);
  return {
    user: userEvent.setup(), createIdea, setOpen,
    title: screen.getByRole("textbox", { name: "Title" }),
    description: screen.getByRole("textbox", { name: "Description" }),
    template: screen.getByRole("combobox", { name: "Research template (optional)" }),
    stage: screen.getByRole("combobox", { name: "Starting stage (optional)" }),
    insert: screen.getByRole("button", { name: "Insert template" }),
    submit: screen.getByRole("button", { name: "Create Idea" }),
  };
}

describe("research idea capture templates", () => {
  it.each([
    ["hypothesis", "Research question:", "Evidence that would challenge it:"],
    ["replication", "Original finding:", "Variables and controls:"],
    ["methods", "Research goal:", "Evaluation criteria:"],
  ])("inserts editable %s prompts only on explicit activation", async (id, first, other) => {
    const { user, template, insert, description, createIdea } = setup();
    expect(insert).toBeDisabled();
    await user.selectOptions(template, id);
    expect(description).toHaveValue("");
    await user.click(insert);
    expect((description as HTMLTextAreaElement).value).toContain(first);
    expect((description as HTMLTextAreaElement).value).toContain(other);
    expect(template).toHaveValue("");
    expect(insert).toBeDisabled();
    expect(createIdea).not.toHaveBeenCalled();
  });

  it("preserves written text, title and stage, and saves only the edited draft", async () => {
    const create = vi.fn().mockResolvedValue({ id: "new" } as Idea);
    const { user, title, description, stage, template, insert, submit, setOpen } = setup(create);
    fireEvent.change(title, { target: { value: "Replicate the baseline" } });
    fireEvent.change(description, { target: { value: "My existing plan  " } });
    await user.selectOptions(stage, "Developing");
    await user.selectOptions(template, "replication");
    await user.click(insert);
    expect((description as HTMLTextAreaElement).value).toMatch(/^My existing plan  \n\nOriginal finding:/);
    expect(title).toHaveValue("Replicate the baseline");
    expect(stage).toHaveValue("Developing");
    const revised = (description as HTMLTextAreaElement).value.replace("Original finding:", "Original finding: accuracy improves by 5%");
    fireEvent.change(description, { target: { value: revised } });
    expect(create).not.toHaveBeenCalled();
    await user.click(submit);
    await waitFor(() => expect(setOpen).toHaveBeenCalledWith(false));
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({ title: "Replicate the baseline", description: revised, stage: "Developing" });
  });

  it("supports keyboard insertion and never submits the form from Insert template", async () => {
    const { user, title, template, insert, description, createIdea } = setup();
    await user.type(title, "Keyboard study");
    await user.selectOptions(template, "replication");
    insert.focus();
    await user.keyboard("{Enter}");
    expect((description as HTMLTextAreaElement).value).toContain("Planned replication:");
    expect(createIdea).not.toHaveBeenCalled();
  });

  it("keeps oversized writing intact and explains the insertion limit", async () => {
    const { user, template, insert, description, createIdea } = setup();
    const long = "x".repeat(4999);
    fireEvent.change(description, { target: { value: long } });
    await user.selectOptions(template, "hypothesis");
    expect(insert).toBeDisabled();
    expect(template).toHaveAccessibleDescription("Shorten the description to fit this template.");
    expect(description).toHaveValue(long);
    fireEvent.change(description, { target: { value: "Shorter" } });
    expect(insert).toBeEnabled();
    await user.click(insert);
    expect((description as HTMLTextAreaElement).value).toMatch(/^Shorter\n\nResearch question:/);
    expect(createIdea).not.toHaveBeenCalled();
  });

  it("retains an edited template after a failed create, and Cancel never writes", async () => {
    const { user, title, description, template, insert, submit, createIdea, setOpen } = setup();
    await user.type(title, "Method study");
    await user.selectOptions(template, "methods");
    await user.click(insert);
    const draft = (description as HTMLTextAreaElement).value + "\nCompare held-out results.";
    fireEvent.change(description, { target: { value: draft } });
    await user.click(submit);
    expect(createIdea).toHaveBeenCalledTimes(1);
    expect(description).toHaveValue(draft);
    expect(setOpen).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(setOpen).toHaveBeenCalledWith(false);
    expect(createIdea).toHaveBeenCalledTimes(1);
  });
});
