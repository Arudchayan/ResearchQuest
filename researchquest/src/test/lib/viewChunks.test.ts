// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { installViewPreloading, viewChunks } from "../../lib/viewChunks";

const loaded: string[] = [];
let idle: (() => void)[] = [];
let uninstall = () => {};
const settle = () => vi.dynamicImportSettled().then(() => new Promise((resolve) => setTimeout(resolve)));

vi.mock("../../components/layout/CommandPaletteIndex", () => ({}));

beforeEach(() => {
  loaded.length = 0;
  idle = [];
  for (const view of Object.keys(viewChunks) as (keyof typeof viewChunks)[]) {
    vi.spyOn(viewChunks, view).mockImplementation(async () => { loaded.push(view); return {} as never; });
  }
  vi.stubGlobal("requestIdleCallback", (run: () => void) => idle.push(run));
  document.body.innerHTML = '<a href="/papers/p1"><span>A paper</span></a><a href="https://example.com/notes">Away</a>';
});

afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("starts loading a view when someone points at a link to it, and only for links into the app", () => {
  uninstall = installViewPreloading();
  document.querySelector("span")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
  document.querySelectorAll("a")[1]!.dispatchEvent(new Event("focusin", { bubbles: true }));
  expect(loaded).toEqual(["papers"]);
});

it("fetches the rest one at a time while idle, and carries on past one that fails", async () => {
  vi.spyOn(viewChunks, "dashboard").mockRejectedValue(new Error("offline"));
  uninstall = installViewPreloading();
  expect(idle).toHaveLength(1);
  idle.shift()!();
  expect(idle).toHaveLength(0);
  await settle();
  expect(idle).toHaveLength(1);
  idle.shift()!();
  await settle();
  expect(loaded).toEqual(["tasks"]);
});

it("waits for the tab to be looked at", async () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  uninstall = installViewPreloading();
  idle.shift()!();
  await settle();
  expect(loaded).toEqual([]);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  idle.shift()!();
  expect(loaded).toEqual(["dashboard"]);
});

it("fetches nothing ahead on a connection that saves data", () => {
  vi.stubGlobal("navigator", { connection: { saveData: true } });
  uninstall = installViewPreloading();
  document.querySelector("a")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
  expect(idle).toEqual([]);
  expect(loaded).toEqual([]);
});
