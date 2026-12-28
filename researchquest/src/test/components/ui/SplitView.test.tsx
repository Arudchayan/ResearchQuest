import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { MenuItem, MoreMenu } from "@/components/ui/Menu";
import { Row, RowList } from "@/components/ui/RowList";
import { Inspector, MetaList, ScrollPane, SplitView, type SplitViewProps } from "@/components/ui/SplitView";
import { ViewHeader } from "@/components/ui/ViewHeader";

/** Gives the split view room for the record beside the list, or not. */
function wide(matches: boolean) {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(matches ? 1064 : 768);
}

function Library(room: Pick<SplitViewProps, "focus" | "instead">) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <SplitView
      {...room}
      inspector={open && (
        <Inspector
          recordKey={open}
          title={open}
          listName="papers"
          actions={<><Button variant="ghost">Edit</Button><MoreMenu><MenuItem onSelect={() => {}}>Delete</MenuItem></MoreMenu></>}
          meta={<MetaList items={[["Status", "Reading"], ["DOI", null]]} />}
          onClose={() => setOpen(null)}
        >
          <input aria-label="Note" />
        </Inspector>
      )}
    >
      <ViewHeader title="Papers" count="2" countLabel="papers" />
      <ScrollPane>
        <RowList label="Papers" items={["One", "Two"]} getKey={(item) => item} selectedKey={open}>
          {(item) => <Row label={item} title={item} selected={item === open} onOpen={() => setOpen(item)} />}
        </RowList>
      </ScrollPane>
    </SplitView>
  );
}

describe("SplitView and Inspector", () => {
  afterEach(() => vi.restoreAllMocks());

  it("moves the keyboard into the record and Escape takes it back to the row", async () => {
    wide(true);
    const user = userEvent.setup();
    render(<Library />);
    screen.getByRole("button", { name: "Two" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { level: 2, name: "Two" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Two" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Two" })).toHaveFocus());
  });

  it("gives a record that is worked in the room, and narrows the list", async () => {
    wide(true);
    const user = userEvent.setup();
    render(<Library focus="record" />);
    const list = screen.getByRole("list", { name: "Papers" }).closest("[data-scroll-pane]")!.parentElement;
    expect(list).toHaveClass("flex-1");
    await user.click(screen.getByRole("button", { name: "Two" }));
    expect(list).not.toHaveClass("flex-1");
    expect(screen.getByRole("region", { name: "Two" })).toHaveClass("flex-1");
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("puts the record in the place of a layout that cannot narrow, however wide the window", async () => {
    wide(true);
    const user = userEvent.setup();
    render(<Library instead />);
    await user.click(screen.getByRole("button", { name: "Two" }));
    expect(screen.getByRole("heading", { level: 1, name: "Two" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Back to papers" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Two" })).toHaveFocus());
  });

  it("closes only the menu when Escape belongs to the menu", async () => {
    wide(true);
    const user = userEvent.setup();
    render(<Library />);
    await user.click(screen.getByRole("button", { name: "One" }));
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "One" })).toBeInTheDocument();
  });

  it("leaves focus where someone put it when they close with the mouse elsewhere focused", async () => {
    wide(true);
    const user = userEvent.setup();
    render(<><Library /><input aria-label="Elsewhere" /></>);
    await user.click(screen.getByRole("button", { name: "One" }));
    await user.click(screen.getByLabelText("Elsewhere"));
    await user.keyboard("{Escape}");
    expect(screen.getByLabelText("Elsewhere")).toHaveFocus();
  });

  it("is the page's main heading when it replaces the list, with a way back", async () => {
    wide(false);
    const user = userEvent.setup();
    render(<Library />);
    await user.click(screen.getByRole("button", { name: "One" }));
    expect(screen.getByRole("heading", { level: 1, name: "One" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Back to papers" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "One" })).toHaveFocus());
  });

  it("leaves a field before it leaves the record", async () => {
    wide(true);
    const user = userEvent.setup();
    render(<Library />);
    await user.click(screen.getByRole("button", { name: "One" }));
    await user.type(screen.getByLabelText("Note"), "half a thought{Escape}");
    expect(screen.getByLabelText("Note")).toHaveValue("half a thought");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "One" })).not.toBeInTheDocument();
  });

  it("lists only the facts it knows", async () => {
    const user = userEvent.setup();
    render(<Library />);
    await user.click(screen.getByRole("button", { name: "One" }));
    expect(screen.getByRole("term")).toHaveTextContent("Status");
    expect(screen.getByRole("definition")).toHaveTextContent("Reading");
  });
});
