import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { AppLoadingSkeleton } from "@/components/ui/Skeleton";

describe("view primitives", () => {
  it("renders a page header with title, description, and actions", () => {
    render(
      <PageHeader
        title="Research library"
        description="Keep the sources that shape your next idea close at hand."
        actions={<Button>New paper</Button>}
      />,
    );

    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "Research library" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Keep the sources that shape your next idea close at hand."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New paper" })).toBeInTheDocument();
  });

  it("supports an explicit heading level without changing the visual contract", () => {
    render(<PageHeader headingLevel={2} title="Research library" />);

    expect(
      screen.getByRole("heading", { level: 2, name: "Research library" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });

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

  it("accepts a bounded class override for the app loading skeleton", () => {
    render(<AppLoadingSkeleton className="min-h-0 h-64" />);

    expect(screen.getByRole("status")).toHaveClass("min-h-0", "h-64");
  });
});
