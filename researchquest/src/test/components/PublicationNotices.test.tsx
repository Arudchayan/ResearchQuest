import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DOISearchTab } from "../../components/entities/AddPaperTabs/DOISearchTab";
import { TooltipProvider } from "../../components/ui/tooltip";

const lookup = {
  doi: "10.5555/retracted",
  title: "A retracted study",
  authors: ["Doe, Jane"],
  abstract: "",
  url: "https://doi.org/10.5555/retracted",
};

function renderResult(about: "this-work" | "other-work") {
  render(
    <TooltipProvider>
      <DOISearchTab
        doiInput={lookup.doi}
        setDoiInput={vi.fn()}
        onSearch={vi.fn()}
        onAdd={vi.fn()}
        loading={false}
        isAdding={false}
        isValidUrl={() => true}
        doiResult={{ ...lookup, notices: [{ type: "retraction", about, doi: "10.5555/notice" }] }}
      />
    </TooltipProvider>,
  );
}

describe("retraction notices before a paper is added", () => {
  it("says a looked-up work is retracted and links the notice", () => {
    renderResult("this-work");

    expect(screen.getByRole("list", { name: "Publication notices" })).toHaveTextContent("Retracted.");
    expect(screen.getByRole("link", { name: "Read the notice" })).toHaveAttribute(
      "href",
      "https://doi.org/10.5555/notice",
    );
  });

  it("does not call the notice itself a retracted work", () => {
    renderResult("other-work");

    const list = screen.getByRole("list", { name: "Publication notices" });
    expect(list).toHaveTextContent("retraction notice about another work");
    expect(list).not.toHaveTextContent("Retracted.");
  });
});
