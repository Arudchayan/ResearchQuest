import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AddPaperView } from "../../components/entities/AddPaperView";
import { useAppStore } from "../../store/appStore";
import { TooltipProvider } from "../../components/ui/tooltip";
import { mockPaper } from "../mocks/supabase";

afterEach(() => useAppStore.setState({ papers: [] }));

describe("manual add duplicate prompt", () => {
  it("asks before saving a likely duplicate and saves only on request", async () => {
    useAppStore.setState({
      papers: [{ ...mockPaper, title: "Known Work", authors: ["Ada Byron"], doi: undefined, publication_date: "2020" }],
    });
    const onAdd = vi.fn().mockResolvedValue(null);
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <AddPaperView onAdd={onAdd} searchByDOI={vi.fn()} searchByQuery={vi.fn()} />
      </TooltipProvider>,
    );
    await user.click(screen.getByRole("tab", { name: "Manual Entry" }));
    await user.type(screen.getByLabelText(/title/i), "known work");
    await user.type(screen.getByLabelText(/authors/i), "Byron, Ada");
    await user.type(screen.getByLabelText(/year/i), "2020");
    await user.click(screen.getByRole("button", { name: "Add Paper" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Possible duplicate: “Known Work”");
    expect(onAdd).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Add anyway" }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});
