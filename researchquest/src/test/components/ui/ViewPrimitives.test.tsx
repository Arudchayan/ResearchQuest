import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";

describe("view primitives", () => {
  it("exposes empty state status semantics and runs its action", async () => {
    const user = userEvent.setup();
    const handleAction = vi.fn();

    render(
      <EmptyState
        title="No papers yet"
        description="Add a paper to start building your research library."
        action={<Button onClick={handleAction}>Add paper</Button>}
      />,
    );

    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText("No papers yet")).toBeInTheDocument();
    expect(screen.getByText("Add a paper to start building your research library.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add paper" }));

    expect(handleAction).toHaveBeenCalledOnce();
  });

  it("keeps disabled buttons unavailable", async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(
      <Button disabled onClick={handleClick}>
        Continue
      </Button>,
    );

    const button = screen.getByRole("button", { name: "Continue" });
    expect(button).toBeDisabled();

    await user.click(button);

    expect(handleClick).not.toHaveBeenCalled();
  });
});
