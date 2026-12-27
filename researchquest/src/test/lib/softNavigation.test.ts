// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  installSoftLinkInterception,
  navigateToView,
  shouldSoftNavigateAnchor,
  softNavigate,
  subscribeSoftNavigation,
} from "../../lib/softNavigation";
import { useShellStore } from "../../store/shellStore";

describe("shouldSoftNavigateAnchor", () => {
  const loc = { origin: "https://app.test", href: "https://app.test/notes" };

  function anchor(html: string): HTMLAnchorElement {
    document.body.innerHTML = html;
    return document.querySelector("a")!;
  }

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("soft-navigates plain same-origin primary clicks", () => {
    const el = anchor('<a href="/papers">Papers</a>');
    expect(
      shouldSoftNavigateAnchor(
        el,
        {
          button: 0,
          metaKey: false,
          ctrlKey: false,
          shiftKey: false,
          altKey: false,
          defaultPrevented: false,
        },
        loc,
      ),
    ).toBe("/papers");
  });

  it("allows modifier-clicks and demo hard-entry to use the browser", () => {
    const papers = anchor('<a href="/papers">Papers</a>');
    expect(
      shouldSoftNavigateAnchor(
        papers,
        {
          button: 0,
          metaKey: true,
          ctrlKey: false,
          shiftKey: false,
          altKey: false,
          defaultPrevented: false,
        },
        loc,
      ),
    ).toBeNull();

    const selfNavigating = anchor('<a href="/ideas/idea-1" data-rq-self-navigate>Idea</a>');
    expect(
      shouldSoftNavigateAnchor(selfNavigating, {
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        defaultPrevented: false,
      }),
    ).toBeNull();

    const demo = anchor(
      '<a href="/topics/topic-ai-agents" data-rq-demo-entry>Demo</a>',
    );
    expect(
      shouldSoftNavigateAnchor(
        demo,
        {
          button: 0,
          metaKey: false,
          ctrlKey: false,
          shiftKey: false,
          altKey: false,
          defaultPrevented: false,
        },
        loc,
      ),
    ).toBeNull();
  });

  it("ignores hash, mailto, and cross-origin links", () => {
    expect(
      shouldSoftNavigateAnchor(
        anchor('<a href="#main-content">Skip</a>'),
        {
          button: 0,
          metaKey: false,
          ctrlKey: false,
          shiftKey: false,
          altKey: false,
          defaultPrevented: false,
        },
        loc,
      ),
    ).toBeNull();

    expect(
      shouldSoftNavigateAnchor(
        anchor('<a href="mailto:a@b.test">Mail</a>'),
        {
          button: 0,
          metaKey: false,
          ctrlKey: false,
          shiftKey: false,
          altKey: false,
          defaultPrevented: false,
        },
        loc,
      ),
    ).toBeNull();

    expect(
      shouldSoftNavigateAnchor(
        anchor('<a href="https://evil.test/x">Ext</a>'),
        {
          button: 0,
          metaKey: false,
          ctrlKey: false,
          shiftKey: false,
          altKey: false,
          defaultPrevented: false,
        },
        loc,
      ),
    ).toBeNull();
  });
});

describe("softNavigate + link interception", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    window.history.pushState(null, "", "/");
  });

  it("pushStates and notifies subscribers without reloading", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSoftNavigation(listener);
    const pushSpy = vi.spyOn(window.history, "pushState");

    softNavigate("/ideas");

    expect(pushSpy).toHaveBeenCalledWith(expect.anything(), "", "/ideas");
    expect(listener).toHaveBeenCalledWith("/ideas");
    unsubscribe();
    pushSpy.mockRestore();
  });

  it("intercepts sidebar-style anchor clicks at capture time", () => {
    document.body.innerHTML = '<a href="/tasks">Tasks</a>';
    const uninstall = installSoftLinkInterception();
    const listener = vi.fn();
    const unsubscribe = subscribeSoftNavigation(listener);
    const pushSpy = vi.spyOn(window.history, "pushState");

    const link = document.querySelector("a")!;
    link.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );

    expect(pushSpy).toHaveBeenCalledWith(expect.anything(), "", "/tasks");
    expect(listener).toHaveBeenCalledWith("/tasks");

    unsubscribe();
    uninstall();
    pushSpy.mockRestore();
  });

  it("does not re-notify when navigating to the current view and path", () => {
    useShellStore.setState({ currentView: "dashboard" });
    window.history.pushState(null, "", "/");
    const listener = vi.fn();
    const unsubscribe = subscribeSoftNavigation(listener);
    const pushSpy = vi.spyOn(window.history, "pushState");

    navigateToView("ideas");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(useShellStore.getState().currentView).toBe("ideas");

    listener.mockClear();
    pushSpy.mockClear();
    navigateToView("ideas");
    expect(listener).not.toHaveBeenCalled();
    expect(pushSpy).not.toHaveBeenCalled();

    unsubscribe();
    pushSpy.mockRestore();
  });

  it("rejects a view/path mismatch without publishing a mismatched view or URL", () => {
    window.history.replaceState(null, "", "/notes");
    useShellStore.getState().setCurrentView("notes");
    const views: string[] = [];
    const unsubscribeStore = useShellStore.subscribe((state) => views.push(state.currentView));
    const listener = vi.fn();
    const unsubscribe = subscribeSoftNavigation(listener);

    expect(navigateToView("ideas", "/papers")).toBe(false);
    expect(navigateToView("ideas", "/not-a-route")).toBe(false);

    expect(views).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/notes");
    expect(useShellStore.getState().currentView).toBe("notes");
    unsubscribe();
    unsubscribeStore();
  });

  it("selects the destination exactly once on a normal transition", () => {
    window.history.replaceState(null, "", "/notes");
    useShellStore.getState().setCurrentView("notes");
    const views: string[] = [];
    const unsubscribeStore = useShellStore.subscribe((state) => views.push(state.currentView));

    expect(navigateToView("papers", "/papers/p1?from=topic#x")).toBe(true);

    expect(views).toEqual(["papers"]);
    expect(window.location.pathname).toBe("/papers/p1");
    unsubscribeStore();
  });

  it("keeps the current view when history rejects the change", () => {
    window.history.replaceState(null, "", "/notes");
    useShellStore.getState().setCurrentView("notes");
    const pushSpy = vi.spyOn(window.history, "pushState").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    expect(navigateToView("tasks")).toBe(false);
    expect(useShellStore.getState().currentView).toBe("notes");
    pushSpy.mockRestore();
  });
});
