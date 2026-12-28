// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { installHistoryScroll } from "../../lib/historyScroll";
import { softNavigate } from "../../lib/softNavigation";

describe("history scroll", () => {
  let cleanup: (() => void) | undefined;

  afterEach(() => {
    cleanup?.();
    document.body.replaceChildren();
    window.history.replaceState(null, "", "/");
    vi.restoreAllMocks();
  });

  function fixture(prepare?: (main: HTMLElement) => void) {
    const main = document.body.appendChild(document.createElement("main"));
    let height = 1200;
    Object.defineProperties(main, {
      scrollHeight: { get: () => height },
      clientHeight: { value: 400 },
    });
    let id = 0;
    const frames = new Map<number, FrameRequestCallback>();
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => {
      frames.set(++id, callback);
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(key => { frames.delete(key); });
    prepare?.(main);
    cleanup = installHistoryScroll(main);
    const step = () => {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach(run => run(0));
    };
    return { main, frames, step, changeHeight: (value: number) => { height = value; } };
  }

  it("waits for a tall enough layout, restoring the saved offset before a URL fragment", () => {
    window.history.replaceState({ other: "keep" }, "", "/feeds#item");
    const { main, step, changeHeight } = fixture();
    const state = window.history.state;
    expect(state.other).toBe("keep");
    main.scrollTop = 410;
    softNavigate("/tasks");
    step();
    step();
    expect(main.scrollTop).toBe(0);

    const anchor = main.appendChild(document.createElement("div"));
    anchor.id = "item";
    anchor.scrollIntoView = vi.fn();
    window.history.replaceState(state, "", "/feeds#item");
    window.dispatchEvent(new PopStateEvent("popstate", { state }));
    changeHeight(460);
    step();
    step();
    expect(main.scrollTop).toBe(0);
    changeHeight(1200);
    step();
    expect(main.scrollTop).toBe(410);
    expect(anchor.scrollIntoView).not.toHaveBeenCalled();
  });

  it("cancels a pending restoration when the reader starts scrolling", () => {
    const { main, frames, step, changeHeight } = fixture();
    const state = window.history.state;
    main.scrollTop = 350;
    softNavigate("/tasks");
    step();
    step();
    window.history.replaceState(state, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate", { state }));
    changeHeight(450);
    step();
    step();
    expect(frames.size).toBe(1);
    window.dispatchEvent(new Event("wheel"));
    changeHeight(1200);
    main.scrollTop = 130;
    step();
    expect(main.scrollTop).toBe(130);
  });

  it("leaves a list alone while a record opens over it, and restores it after another view", () => {
    const pane = (top: number) => {
      const list = document.createElement("div");
      list.setAttribute("data-scroll-pane", "");
      Object.defineProperties(list, { scrollHeight: { value: 5000 }, clientHeight: { value: 400 } });
      list.scrollTop = top;
      return list;
    };
    window.history.replaceState(null, "", "/papers");
    const { main, step } = fixture((element) => element.append(pane(900)));
    const papers = window.history.state;
    const list = main.firstElementChild as HTMLElement;
    softNavigate("/papers/p1");
    step();
    step();
    expect(list.scrollTop).toBe(900);

    window.history.replaceState(papers, "", "/papers");
    window.dispatchEvent(new PopStateEvent("popstate", { state: papers }));
    step();
    step();
    softNavigate("/tasks");
    main.replaceChildren();
    step();
    step();
    window.history.replaceState(papers, "", "/papers");
    window.dispatchEvent(new PopStateEvent("popstate", { state: papers }));
    const again = pane(0);
    main.append(again);
    step();
    step();
    expect(again.scrollTop).toBe(900);
  });

  it("waits for the lazy route on a cold section link, then scrolls to and focuses the heading", () => {
    window.history.replaceState(null, "", "/insights#focus-heading");
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const loading = document.createElement("div");
    loading.setAttribute("data-route-loading", "");
    const { main, step } = fixture((element) => element.appendChild(loading));
    step();
    step();
    now = 6000; // A slow chunk must not use up the time allowed for the section.
    step();
    now = 7000;
    loading.remove();
    const heading = main.appendChild(document.createElement("h2"));
    heading.id = "focus-heading";
    heading.scrollIntoView = vi.fn();
    step();
    expect(heading.scrollIntoView).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(heading);
  });

  it("leaves the reader where they are when a cold fragment matches nothing", () => {
    window.history.replaceState(null, "", "/#nothing-here");
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const { main, frames, step } = fixture();
    main.scrollTop = 80;
    step();
    step();
    now = 3000;
    step();
    expect(frames.size).toBe(0);
    expect(main.scrollTop).toBe(80);
  });
});
