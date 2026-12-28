import { useState } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MenuItem } from "@/components/ui/Menu";
import { Row, RowAction, RowList } from "@/components/ui/RowList";
import { beforeRemoval, focusRecord } from "@/lib/recordFocus";

interface Item { id: string; name: string }
const items = (count: number): Item[] => Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `Paper ${i}` }));

function List({ rows, total, onOpen = () => {}, selected }: { rows: Item[]; total?: number; onOpen?: (id: string) => void; selected?: string }) {
  return (
    <RowList label="Papers" items={rows} total={total} getKey={(row) => row.id} selectedKey={selected}>
      {(row) => (
        <Row
          label={row.name}
          verb="Open paper"
          margin="Yao 2022"
          title={row.name}
          secondary="Shunyu Yao"
          trailing="Reading"
          selected={row.id === selected}
          actions={<RowAction>Cite</RowAction>}
          menu={<MenuItem onSelect={() => {}}>Delete</MenuItem>}
          onOpen={() => onOpen(row.id)}
        />
      )}
    </RowList>
  );
}
const row = (n: number) => screen.getByRole("button", { name: `Open paper: Paper ${n}` });

describe("RowList keyboard", () => {
  it("is one tab stop and moves with arrows, j, k, Home and End", async () => {
    const user = userEvent.setup();
    render(<><List rows={items(4)} /><button>After</button></>);
    await user.tab();
    expect(row(0)).toHaveFocus();
    await user.keyboard("{ArrowDown}j");
    expect(row(2)).toHaveFocus();
    await user.keyboard("k{End}");
    expect(row(3)).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(row(3)).toHaveFocus();
    await user.keyboard("{Home}");
    expect(row(0)).toHaveFocus();
    // The row's own actions, then straight out: the other rows are not in the way.
    await user.tab();
    expect(screen.getByRole("button", { name: "Cite: Paper 0" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "More actions: Paper 0" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });

  it("opens with Enter and starts from the record that is open", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<List rows={items(4)} onOpen={onOpen} selected="p2" />);
    await user.tab();
    expect(row(2)).toHaveFocus();
    expect(row(2)).toHaveAttribute("aria-current", "true");
    await user.keyboard("j{Enter}");
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("p3");
  });

  it("goes on to the open record when its row is entered again", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<><List rows={items(2)} onOpen={onOpen} selected="p1" /><div data-inspector=""><h1 data-view-heading="" tabIndex={-1}>Paper 1</h1></div></>);
    await user.tab();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Paper 1" })).toHaveFocus();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("leaves shortcuts with a modifier, and keys inside a row menu, alone", async () => {
    const user = userEvent.setup();
    render(<List rows={items(3)} />);
    await user.tab();
    await user.keyboard("{Control>}j{/Control}");
    expect(row(0)).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "More actions: Paper 0" }));
    await user.keyboard("{ArrowDown}");
    expect(row(1)).not.toHaveFocus();
  });
});

describe("Row", () => {
  it("describes a record with its margin, second line and status", () => {
    render(<List rows={items(1)} />);
    expect(row(0)).toHaveAccessibleDescription("Yao 2022 Shunyu Yao Reading");
  });

  it("picks instead of opening in selection mode, from anywhere on the row", async () => {
    const user = userEvent.setup();
    function Picker() {
      const [picked, setPicked] = useState(false);
      return (
        <RowList label="Papers" items={items(1)} getKey={(item) => item.id}>
          {(item) => <Row label={item.name} title={item.name} checked={picked} onCheckedChange={setPicked} />}
        </RowList>
      );
    }
    render(<Picker />);
    const box = screen.getByRole("checkbox", { name: "Select: Paper 0" });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    await user.tab();
    expect(box).toHaveFocus();
    await user.keyboard(" ");
    expect(box).toBeChecked();
  });

  it("keeps completing a task apart from opening it", async () => {
    const user = userEvent.setup();
    const [onOpen, onCheck] = [vi.fn(), vi.fn()];
    render(
      <RowList label="Tasks" items={items(1)} getKey={(item) => item.id}>
        {(item) => <Row label={item.name} title={item.name} checked={false} checkVerb="Complete" onCheckedChange={onCheck} onOpen={onOpen} />}
      </RowList>,
    );
    await user.click(screen.getByRole("checkbox", { name: "Complete: Paper 0" }));
    expect(onCheck).toHaveBeenCalledWith(true);
    expect(onOpen).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Paper 0" }));
    expect(onOpen).toHaveBeenCalledOnce();
  });
});

describe("focus after a record changes", () => {
  it("lands on a record that appears later, such as one just created or restored", async () => {
    const { rerender } = render(<List rows={items(2)} />);
    act(() => focusRecord("p2"));
    rerender(<List rows={items(3)} />);
    await waitFor(() => expect(row(2)).toHaveFocus());
  });

  it("lands on the next row after a delete, and on the previous one at the end", async () => {
    const { rerender } = render(<List rows={items(3)} />);
    row(1).focus();
    let settle = beforeRemoval("p1");
    rerender(<List rows={[items(3)[0], items(3)[2]]} />);
    act(() => settle());
    await waitFor(() => expect(row(2)).toHaveFocus());

    settle = beforeRemoval("p2");
    rerender(<List rows={[items(3)[0]]} />);
    act(() => settle());
    await waitFor(() => expect(row(0)).toHaveFocus());
  });

  it("lands on the view heading when no row is left", async () => {
    const { rerender } = render(<><h1 data-view-heading tabIndex={-1}>Papers</h1><List rows={items(1)} /></>);
    row(0).focus();
    const settle = beforeRemoval("p0");
    rerender(<><h1 data-view-heading tabIndex={-1}>Papers</h1><List rows={[]} /></>);
    act(() => settle());
    await waitFor(() => expect(screen.getByRole("heading")).toHaveFocus());
  });

  it("does not pull focus back from someone who has moved on", async () => {
    const user = userEvent.setup();
    render(<><h1 data-view-heading tabIndex={-1}>Papers</h1><List rows={items(1)} /><input aria-label="Search" /></>);
    row(0).focus();
    act(() => focusRecord("missing"));
    await user.click(screen.getByLabelText("Search"));
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(screen.getByLabelText("Search")).toHaveFocus();
  });
});

describe("long lists", () => {
  afterEach(() => vi.restoreAllMocks());

  function long(count = 400, total?: number) {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(59);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(590);
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(59 * count);
    const { container } = render(<div data-scroll-pane=""><List rows={items(count)} total={total} /></div>);
    const pane = container.firstElementChild as HTMLElement;
    pane.scrollTo = ((options: ScrollToOptions) => {
      pane.scrollTop = options.top ?? 0;
      pane.dispatchEvent(new Event("scroll"));
    }) as typeof pane.scrollTo;
    const list = screen.getByRole("list", { name: "Papers" });
    list.getBoundingClientRect = () => ({ top: -pane.scrollTop }) as DOMRect;
    return { list, pane };
  }

  it("renders only what is near the screen and still reaches the last row by key", async () => {
    const user = userEvent.setup();
    const { list } = long();
    expect(within(list).getAllByRole("listitem").length).toBeLessThan(60);
    expect(within(list).getAllByRole("listitem")[0]).toHaveAttribute("aria-setsize", "400");
    await user.tab();
    await user.keyboard("{End}");
    await waitFor(() => expect(row(399)).toHaveFocus());
  });

  it("counts the rows of every list in the view, so a board of short columns is a long list too", () => {
    const { list } = long(70, 280);
    expect(within(list).getAllByRole("listitem").length).toBeLessThan(40);
  });

  it("keeps the row with the focus, and so its tab stop, when it is scrolled away", async () => {
    const user = userEvent.setup();
    const { list, pane } = long();
    await user.tab();
    await user.keyboard("j");
    act(() => pane.scrollTo({ top: 59 * 200 }));
    await waitFor(() => expect(row(200)).toBeInTheDocument());
    expect(row(1)).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Open paper: Paper 0" })).not.toBeInTheDocument();
    // First in the document, as it is in the list.
    expect(within(list).getAllByRole("listitem")[0]).toHaveAttribute("aria-posinset", "2");
    await user.keyboard("j");
    await waitFor(() => expect(row(2)).toHaveFocus());
  });
});
