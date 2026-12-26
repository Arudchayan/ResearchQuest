import { render, screen } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AuthScreen } from "../../components/auth/AuthScreen";
import { DEMO_FIRST_RUN_PATH } from "../../lib/demoData";

vi.mock("../../lib/supabase", () => ({
  isDemoMode: false,
  hasSupabaseConfig: true,
  supabaseConfigErrorMessage: "Missing Supabase environment variables",
  DEMO_MODE_STORAGE_KEY: "rq_demo_mode",
  enableDemoModeAndReload: vi.fn(),
  supabase: {
    auth: {
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      resetPasswordForEmail: vi.fn(),
    },
  },
}));

describe("AuthScreen first-run", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("says what the product does and what the demo is", () => {
    render(<AuthScreen />);

    expect(screen.getByRole("heading", { level: 1, name: "ResearchQuest" })).toBeInTheDocument();
    expect(screen.getByText("Test your ideas against what you have read.")).toBeInTheDocument();
    expect(screen.getByText(/kept on this device\. No account needed/)).toBeInTheDocument();
  });

  it("makes the demo a real link that works before hydration", () => {
    render(<AuthScreen />);

    const demoCta = screen.getByRole("link", { name: /Use demo workspace/i });
    expect(demoCta).toHaveAttribute("href", DEMO_FIRST_RUN_PATH);
    expect(demoCta).toHaveAttribute("data-rq-demo-entry");
  });

  it("links a lesson handoff into the demo task draft", () => {
    window.history.replaceState(null, "", "/tasks?source=learning-platform&subject=Biology&lesson=Cells&title=Review%20cells");
    try {
      render(<AuthScreen />);
      expect(screen.getByRole("link", { name: /Use demo workspace/i })).toHaveAttribute(
        "href",
        "/tasks?source=learning-platform&subject=Biology&lesson=Cells&title=Review%20cells",
      );
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("does not offer Submit application / sign-up on the first-run screen", () => {
    render(<AuthScreen />);

    expect(
      screen.queryByText(/Submit application/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/New scholar/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Create Account/i }),
    ).not.toBeInTheDocument();
  });

  it("keeps the demo apart from signing in to an account", () => {
    render(<AuthScreen />);
    const form = screen.getByRole("form", { name: "Sign in to your account" });
    expect(form).toContainElement(screen.getByRole("button", { name: "Sign in" }));
    expect(form).not.toContainElement(screen.getByRole("link", { name: /Use demo workspace/i }));
  });
});
