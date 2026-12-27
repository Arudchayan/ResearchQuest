import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IdeaBoardCreateDialog } from "../../components/ideas/IdeaBoardDialogs";


const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });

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
});
