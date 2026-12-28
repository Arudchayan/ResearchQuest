import { act, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AppToaster } from "@/components/ui/AppToaster";

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(async () => {
  act(() => { toast.dismiss(); });
  await wait(1000);
  vi.useRealTimers();
});

async function deleted() {
  const undo = vi.fn();
  render(<><button>Next row</button><AppToaster /></>);
  screen.getByRole("button", { name: "Next row" }).focus();
  act(() => { toast.success("Paper deleted", { duration: 6000, action: { label: "Undo", onClick: undo } }); });
  await wait(100);
  return undo;
}

it("reaches Undo in one keystroke and keeps it there while it has focus", async () => {
  const undo = await deleted();
  fireEvent.keyDown(document.activeElement!, { altKey: true, code: "KeyT", key: "†" });
  const button = screen.getByRole("button", { name: "Undo" });
  expect(button).toHaveFocus();
  await wait(60_000);
  expect(button).toBeInTheDocument();
  fireEvent.click(button);
  expect(undo).toHaveBeenCalledTimes(1);
});

it("goes back to where you were on Escape, and only then runs out", async () => {
  await deleted();
  fireEvent.keyDown(document.activeElement!, { altKey: true, code: "KeyT", key: "†" });
  await wait(10_000);
  fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
  expect(screen.getByRole("button", { name: "Next row" })).toHaveFocus();
  await wait(7000);
  expect(screen.queryByText("Paper deleted")).not.toBeInTheDocument();
});

it("leaves the shortcut to the page while there is no message", () => {
  render(<AppToaster />);
  expect(fireEvent.keyDown(document.body, { altKey: true, code: "KeyT", key: "†" })).toBe(true);
});

it("tells the page how much room a message needs, for as long as it is there", async () => {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(44);
  await deleted();
  const strip = () => document.documentElement.style.getPropertyValue("--toast-strip");
  expect(strip()).toBe("60px");
  act(() => { toast.dismiss(); });
  await wait(1000);
  expect(strip()).toBe("");
  vi.restoreAllMocks();
});
