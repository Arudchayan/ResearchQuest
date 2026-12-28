import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/Dialog";
import { IconButton } from "@/components/ui/IconButton";
import { Select, Textarea } from "@/components/ui/input";
import { Menu, MenuItem, MenuRadioGroup, MenuSub, MoreMenu } from "@/components/ui/Menu";
import { Progress } from "@/components/ui/Progress";
import { Section } from "@/components/ui/Section";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { ReadingStatusLabel, StageLabel } from "@/components/ui/StatusLabel";
import { FilterField, Toolbar } from "@/components/ui/Toolbar";
import { ViewHeader } from "@/components/ui/ViewHeader";

describe("ViewHeader", () => {
  it("gives the view one h1, its count and one More menu", async () => {
    const user = userEvent.setup();
    const onExport = vi.fn();
    render(<ViewHeader title="Papers" count="1,204" countLabel="papers" more={<MenuItem onSelect={onExport}>Export</MenuItem>} action={<Button>Add paper</Button>} />);
    expect(screen.getByRole("heading", { level: 1, name: "Papers" })).toBeInTheDocument();
    expect(screen.getByText(/1,204/)).toHaveTextContent("1,204 papers");
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("menuitem", { name: "Export" }));
    expect(onExport).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "More" })).toHaveFocus();
  });

  it("shows and announces how many records a search leaves, and no number it does not know", async () => {
    const { rerender } = render(<ViewHeader title="Papers" count="100+" countLabel="papers" />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    rerender(<ViewHeader title="Papers" count="100+" matches={3} countLabel="papers" />);
    expect(screen.getByText(/^3 of 100\+/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("3 of 100+ papers match"));
    rerender(<ViewHeader title="Papers" count="100+" matches={0} countLabel="papers" />);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("No loaded papers match"));
    rerender(<ViewHeader title="Papers" count="14" matches={0} countLabel="papers" />);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("No papers match"));
    rerender(<ViewHeader title="Papers" count={null} countLabel="papers" />);
    expect(screen.getByRole("banner")).not.toHaveTextContent(/\d/);
  });
});

describe("Menu", () => {
  it("lets an item open a dialog, which returns focus to the menu button", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Menu trigger={<Button>Actions</Button>}><MenuItem onSelect={() => setOpen(true)}>Rename</MenuItem></Menu>
          <Dialog open={open} onOpenChange={setOpen}><DialogContent title="Rename"><input aria-label="Name" /></DialogContent></Dialog>
        </>
      );
    }
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Rename" }));
    expect(screen.getByRole("dialog", { name: "Rename" })).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Actions" })).toHaveFocus();
  });

  it("offers a choice in a submenu without closing", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Menu trigger={<Button>Account</Button>}>
        <MenuSub label="Theme">
          <MenuRadioGroup label="Theme" value="light" onChange={onChange} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
        </MenuSub>
      </Menu>,
    );
    await user.click(screen.getByRole("button", { name: "Account" }));
    await user.keyboard("{ArrowDown}{Enter}");
    expect(await screen.findByRole("menuitemradio", { name: "Light" })).toBeChecked();
    await user.click(screen.getByRole("menuitemradio", { name: "Dark" }));
    expect(onChange).toHaveBeenCalledWith("dark");
    expect(screen.getByRole("menuitemradio", { name: "Dark" })).toBeInTheDocument();
  });
});

describe("Toolbar", () => {
  function Library() {
    const [query, setQuery] = useState("");
    const [status, setStatus] = useState("all");
    const [sort, setSort] = useState("updated");
    return (
      <Toolbar
        noun="papers"
        search={{ value: query, onChange: setQuery, placeholder: "Titles, authors, abstracts" }}
        filters={
          <FilterField label="Status">
            <Select aria-label="Status" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">Any</option><option value="Reading">Reading</option>
            </Select>
          </FilterField>
        }
        active={status === "all" ? [] : [{ id: "status", label: status, onRemove: () => setStatus("all") }]}
        onClearFilters={() => setStatus("all")}
        sort={{ value: sort, onChange: setSort, options: [{ value: "updated", label: "Updated" }, { value: "title", label: "Title" }] }}
      />
    );
  }

  it("clears the search with the button or Escape and keeps focus in the field", async () => {
    const user = userEvent.setup();
    render(<Library />);
    const field = screen.getByRole("searchbox", { name: "Search papers" });
    await user.type(field, "agents");
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(field).toHaveValue("");
    expect(field).toHaveFocus();
    await user.type(field, "agents{Escape}");
    expect(field).toHaveValue("");
  });

  it("keeps filters under one button, counts them and lets each be removed", async () => {
    const user = userEvent.setup();
    render(<Library />);
    expect(screen.queryByLabelText("Status")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Status" }), "Reading");
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filter 1 active" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Remove filter: Reading" }));
    expect(screen.getByRole("button", { name: "Filter" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Active filters" })).not.toBeInTheDocument();
  });

  it("sorts", async () => {
    const user = userEvent.setup();
    render(<Library />);
    await user.selectOptions(screen.getByRole("combobox", { name: "Sort papers" }), "Title");
    expect(screen.getByRole("combobox", { name: "Sort papers" })).toHaveValue("title");
  });
});

describe("small controls", () => {
  it("moves a segmented choice with the arrow keys", async () => {
    const user = userEvent.setup();
    function View() {
      const [view, setView] = useState<"board" | "list">("board");
      return <SegmentedControl label="View" value={view} onChange={setView} options={[{ value: "board", label: "Board" }, { value: "list", label: "List" }]} />;
    }
    render(<View />);
    await user.tab();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "List" })).toBeChecked();
  });

  it("names an icon button and shows the name on focus", async () => {
    const user = userEvent.setup();
    render(<IconButton label="Close"><svg /></IconButton>);
    await user.tab();
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Close");
  });

  it("says states in words", () => {
    render(<><ReadingStatusLabel status="To Read" detail="p. 14" /><StageLabel stage="Developing" /></>);
    expect(screen.getByText("To read")).toBeInTheDocument();
    expect(screen.getByText("p. 14")).toBeInTheDocument();
    expect(screen.getByText("Developing")).toBeInTheDocument();
  });

  it("labels a section by its heading and keeps progress inside its range", () => {
    render(<Section title="Your notes" count={2} level={3}><Progress label="Pages read" value={40} max={32} /></Section>);
    expect(screen.getByRole("region", { name: "Your notes" })).toContainElement(screen.getByRole("progressbar", { name: "Pages read" }));
    expect(screen.getByRole("heading", { level: 3, name: "Your notes" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "32");
  });

  it("types into a textarea through its label", async () => {
    const user = userEvent.setup();
    render(<label>Abstract<Textarea /></label>);
    await user.type(screen.getByLabelText("Abstract"), "Line");
    expect(screen.getByLabelText("Abstract")).toHaveValue("Line");
  });
});

it("opens a second level in place where a phone has no room beside the first", async () => {
  const chosen = vi.fn();
  const user = userEvent.setup();
  render(<MoreMenu><MenuSub label="Export"><MenuItem onSelect={chosen}>BibTeX</MenuItem></MenuSub></MoreMenu>);
  await user.click(screen.getByRole("button", { name: "More" }));
  const second = screen.getByRole("menuitem", { name: "Export" });
  expect(second).toHaveAttribute("aria-expanded", "false");
  await user.click(second);
  expect(screen.getAllByRole("menu")).toHaveLength(1);
  await user.keyboard("{ArrowDown}{Enter}");
  expect(chosen).toHaveBeenCalledOnce();
});
