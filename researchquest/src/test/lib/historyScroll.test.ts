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

  function fixture() {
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
});
