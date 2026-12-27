import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../../components/layout/v2/AppShell";
import { TooltipProvider } from "../../../components/ui/tooltip";
import { installSoftLinkInterception } from "../../../lib/softNavigation";
import { useAppStore } from "../../../store/appStore";
import { useLibraryPagingStore } from "../../../store/libraryPagingStore";

const { demo, signOut } = vi.hoisted(() => ({ demo: { on: false }, signOut: vi.fn() }));
vi.mock("../../../lib/supabase", () => ({
  get isDemoMode() { return demo.on; },
  disableDemoModeAndReload: vi.fn(),
  supabase: { from: vi.fn(), auth: { signOut: vi.fn() } },
}));
vi.mock("../../../lib/demo", () => {
  const quiet = { degraded: false, modified: false, recovered: [] };
  return { DEMO_USER_ID: "demo", demo: () => ({ getDemoStorageStatus: () => quiet, subscribeDemoStorage: () => () => {} }) };
});
vi.mock("../../../lib/signOut", () => ({ signOutOfWorkspace: signOut }));
vi.mock("../../../utils/achievementGrant", () => ({ requestAchievementGrant: vi.fn() }));
vi.mock("../../../components/layout/ProfileDailyAllowance", () => ({ ProfileDailyAllowance: () => null }));
vi.mock("../../../components/dashboard/ActivityHeatmap", () => ({ ActivityHeatmap: () => null }));
vi.mock("../../../components/layout/RightSidebar", () => ({ RightSidebar: () => <p>What links here</p> }));

const paper = (id: string) => ({ id, title: id, user_id: "u" }) as never;

function renderShell(children = <p>View</p>) {
  return render(<TooltipProvider><AppShell>{children}</AppShell></TooltipProvider>);
}

/** The one that is on screen at desktop width; the tab bar carries the same name. */
const sidebar = () => screen.getByRole("complementary", { name: "Sidebar" });
const openAccount = async () => {
  const user = userEvent.setup();
  await user.click(within(sidebar()).getByRole("button", { name: /account/ }));
  return { user, menu: screen.getByRole("menu") };
};

describe("AppShell", () => {
  let uninstall = () => {};
  beforeEach(() => {
    demo.on = false;
    localStorage.clear();
    signOut.mockClear();
    uninstall = installSoftLinkInterception();
    window.history.replaceState(null, "", "/papers");
    useLibraryPagingStore.setState(useLibraryPagingStore.getInitialState());
    useAppStore.setState({ dataSyncStatus: { papers: { checkedAt: 1 } } });
    useAppStore.setState({
      currentView: "papers",
      user: { id: "u", username: "Ada Scholar", current_level: 1, total_xp: 0 } as never,
      papers: [paper("a"), paper("b")],
      notes: [], ideas: [], topics: [], tasks: [],
      isRightSidebarOpen: false,
      isZenMode: false,
    });
  });
  afterEach(() => uninstall());

  it("skips to the main region, which can take focus", () => {
    renderShell();
    const target = screen.getByRole("link", { name: "Skip to content" }).getAttribute("href")!.slice(1);
    const main = screen.getByRole("main");
    expect(main.id).toBe(target);
    main.focus();
    expect(main).toHaveFocus();
  });

  it("says where you are and how much is behind each destination", () => {
    renderShell();
    const nav = within(sidebar()).getByRole("navigation", { name: "Primary" });
    const papers = within(nav).getByRole("link", { name: "Papers" });
    expect(papers).toHaveAttribute("aria-current", "page");
    expect(papers).toHaveAccessibleDescription("2 papers");
    expect(within(nav).getByRole("link", { name: "Notes" })).not.toHaveAttribute("aria-current");
    expect(within(nav).getByRole("link", { name: "Notes" })).not.toHaveAccessibleDescription();
    expect(within(nav).getAllByRole("link").map((link) => link.textContent))
      .toEqual(["Today", "Tasks", "Focus", "Papers", "Notes", "Ideas", "Topics", "Feeds"]);
  });

  it("does not claim a total while older records are still on the server", () => {
    useLibraryPagingStore.setState((state) => ({ pages: { ...state.pages, papers: { ...state.pages.papers, done: false } } }) as never);
    renderShell();
    expect(within(sidebar()).getByRole("link", { name: "Papers" })).toHaveAccessibleDescription("2+ papers");
  });

  it("opens Topics as a list, and leaves modified clicks to the browser", () => {
    renderShell();
    const topics = within(sidebar()).getByRole("link", { name: "Topics" });
    expect(topics).toHaveAttribute("href", "/topics");
    fireEvent.click(topics, { ctrlKey: true });
    expect(useAppStore.getState().currentView).toBe("papers");
    fireEvent.click(topics);
    expect(useAppStore.getState().currentView).toBe("topics");
    expect(window.location.pathname).toBe("/topics");
  });

  it("keeps everything about the account in one menu", async () => {
    renderShell();
    const { user, menu } = await openAccount();
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Profile", "Insights", "Theme", "Zen modeCtrl+Shift+F", "Keyboard shortcuts?", "Data and backup", "Sign out",
    ]);
    await user.click(within(menu).getByRole("menuitem", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalledWith("u");
  });

  it("changes the theme from the menu", async () => {
    renderShell();
    const { user } = await openAccount();
    await user.keyboard("[ArrowDown][ArrowDown][ArrowDown][ArrowRight]");
    await user.click(await screen.findByRole("menuitemradio", { name: "Dark" }));
    expect(useAppStore.getState().theme).toBe("dark");
  });

  it("returns focus to the account button when a dialog it opened closes", async () => {
    renderShell();
    const { user, menu } = await openAccount();
    await user.click(within(menu).getByRole("menuitem", { name: "Profile" }));
    expect(await screen.findByRole("dialog", { name: "Researcher profile" }, { timeout: 5000 })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(within(sidebar()).getByRole("button", { name: /account/ })).toHaveFocus());
  });

  it("clears everything but the view in zen mode, and always shows the way out", () => {
    useAppStore.setState({ isRightSidebarOpen: true });
    renderShell();
    expect(screen.getByRole("complementary", { name: "Context panel" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "F", ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Exit zen mode" }));
    expect(sidebar()).toBeInTheDocument();
  });

  it("toggles the context panel with Ctrl+.", () => {
    renderShell();
    const toggle = () => fireEvent.keyDown(window, { key: ".", ctrlKey: true });
    toggle();
    expect(screen.getByRole("complementary", { name: "Context panel" })).toHaveTextContent("What links here");
    toggle();
    expect(screen.queryByRole("complementary", { name: "Context panel" })).not.toBeInTheDocument();
  });

  it("names the demo once, and keeps the way out after the message is hidden", async () => {
    demo.on = true;
    const { unmount } = renderShell();
    const bar = screen.getByRole("region", { name: "Demo workspace" });
    expect(within(bar).getByRole("button", { name: "Exit demo" })).toBeInTheDocument();
    act(() => within(bar).getByRole("button", { name: "Hide this message" }).click());
    expect(screen.queryByRole("region", { name: "Demo workspace" })).not.toBeInTheDocument();
    unmount();
    renderShell();
    expect(screen.queryByRole("region", { name: "Demo workspace" })).not.toBeInTheDocument();
    const { menu } = await openAccount();
    expect(within(menu).getByRole("menuitem", { name: "Exit demo" })).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: "Sign out" })).not.toBeInTheDocument();
  });
});
