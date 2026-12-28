import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { LeaveDialog } from "../../components/layout/LeaveDialog";
import { useRecordRoute } from "../../hooks/useRecordRoute";
import { useUnsavedForm } from "../../lib/unsavedText";
import { installBackGuard, softNavigate } from "../../lib/softNavigation";

const records = [{ id: "a" }, { id: "b" }];
const save = vi.fn(async () => true);
let select: (record: { id: string } | null) => void;

function Form() {
  const [text, setText] = useState("");
  useUnsavedForm(text ? { label: "paper “A”", save: async () => { if (await save()) setText(""); } } : null);
  return <input aria-label="Text" value={text} onChange={(event) => setText(event.target.value)} />;
}

function View() {
  const [selected, setSelected] = useState<{ id: string } | null>(null);
  select = setSelected;
  const { open, close } = useRecordRoute("papers", selected, setSelected);
  return (
    <>
      {records.map((record) => <button key={record.id} onClick={() => open(record)}>{`Open ${record.id}`}</button>)}
      {selected && <><h1>{`Record ${selected.id}`}</h1><button onClick={close}>Close</button><Form key={selected.id} /></>}
      <LeaveDialog />
    </>
  );
}

const user = userEvent.setup();
const press = (name: string) => user.click(screen.getByRole("button", { name }));
const record = () => screen.queryByRole("heading", { level: 1 })?.textContent ?? null;
const path = () => window.location.pathname;
/** The entries below this one, which Back walks through. */
let start = 0;
const steps = () => window.history.length - start;
let uninstall: () => void;

beforeEach(() => {
  save.mockClear();
  // An entry of its own for each test: jsdom keeps one history for the file.
  window.history.pushState(null, "", "/papers");
  uninstall = installBackGuard();
  render(<View />);
  start = window.history.length;
});
afterEach(() => uninstall());

it("adds one step for the record, and Back returns to the list from any of them", async () => {
  await press("Open a");
  expect([path(), record(), steps()]).toEqual(["/papers/a", "Record a", 1]);
  await press("Open b");
  expect([path(), record(), steps()]).toEqual(["/papers/b", "Record b", 1]);
  window.history.back();
  await waitFor(() => expect([path(), record()]).toEqual(["/papers", null]));
});

it("closes without leaving a step behind, and opens again straight after", async () => {
  await press("Open a");
  await press("Close");
  expect([path(), record()]).toEqual(["/papers", null]);
  // The browser is still on its way back.
  await press("Open b");
  await waitFor(() => expect([path(), record(), steps()]).toEqual(["/papers/b", "Record b", 1]));
});

it("replaces the address of a record that was opened from outside the list", async () => {
  act(() => { softNavigate("/papers/a?fromTopic=t"); select({ id: "a" }); });
  const before = window.history.length;
  await press("Close");
  expect([path(), window.location.search, record(), window.history.length]).toEqual(["/papers", "", null, before]);
});

it("leaves no address behind for a record that is gone", async () => {
  await press("Open a");
  act(() => select(null));
  await waitFor(() => expect(path()).toBe("/papers"));
  await waitFor(() => expect(window.history.state?.rqFromList).toBeUndefined());
  window.history.forward();
  await new Promise((done) => { setTimeout(done, 50); });
  expect([path(), record()]).toEqual(["/papers", null]);
});

it("follows a selection made elsewhere", () => {
  act(() => select({ id: "b" }));
  expect(path()).toBe("/papers/b");
});

describe("with unsaved text", () => {
  beforeEach(async () => {
    await press("Open a");
    await user.type(screen.getByRole("textbox"), "x");
  });
  const question = () => screen.findByRole("alertdialog", { name: "Save your changes?" });

  it.each([
    ["another record", () => press("Open b"), "Record b", "/papers/b"],
    ["closing it", () => press("Close"), null, "/papers"],
    ["a link", async () => act(() => softNavigate("/papers")), null, "/papers"],
    ["Back", async () => window.history.back(), null, "/papers"],
  ])("asks before %s, and stays or goes as told", async (_, leave, next, address) => {
    await leave();
    expect(await question()).toHaveTextContent("Not saved yet: paper “A”.");
    await press("Keep editing");
    await waitFor(() => expect([path(), record()]).toEqual(["/papers/a", "Record a"]));
    expect(screen.getByRole("textbox")).toHaveValue("x");

    await leave();
    await question();
    await press("Discard");
    await waitFor(() => expect([path(), record()]).toEqual([address, next]));
    expect(save).not.toHaveBeenCalled();
  });

  it("goes on once it is saved, and stays when it cannot be", async () => {
    save.mockResolvedValueOnce(false);
    await press("Open b");
    await question();
    await press("Save");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(record()).toBe("Record a");

    await press("Open b");
    await question();
    await press("Save");
    await waitFor(() => expect(record()).toBe("Record b"));
  });
});
