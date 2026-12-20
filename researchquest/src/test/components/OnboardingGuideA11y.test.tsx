import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { OnboardingGuide } from "../../components/layout/OnboardingGuide";
import { DEMO_FIRST_RUN_PATH } from "../../lib/demoData";
import {
  completeOnboardingTip,
  tipForView,
  useOnboardingTipsStore,
} from "../../store/onboardingTipsStore";

const STORAGE_KEY = "rq_test_onboarding_pr12";

function renderGuide() {
  return render(<OnboardingGuide storageKey={STORAGE_KEY} />);
}

describe("OnboardingGuide accessibility", () => {
  beforeEach(() => {
    window.localStorage.removeItem(STORAGE_KEY);
  });

  it("exposes a named landmark region", () => {
    renderGuide();
    expect(
      screen.getByRole("region", { name: "Onboarding guide" }),
    ).toBeInTheDocument();
  });

  it("announces the current step position to screen readers", () => {
    renderGuide();
    expect(screen.getByText("Step 1 of 3: Capture quickly")).toHaveClass(
      "sr-only",
    );
  });

  it("hides the decorative progress dots from assistive technology", () => {
    const { container } = renderGuide();
    const dots = container.querySelector('div[aria-hidden="true"]');
    expect(dots).not.toBeNull();
    expect(dots?.querySelectorAll("span").length).toBe(3);
  });

  it("labels every control and disables Back on the first step", () => {
    renderGuide();
    expect(
      screen.getByRole("button", { name: "Back to the previous onboarding tip" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Next tip (onboarding)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Dismiss onboarding guide" }),
    ).toBeInTheDocument();
  });

  it("advances the step announcement with Next and returns with Back", () => {
    renderGuide();
    fireEvent.click(screen.getByRole("button", { name: "Next tip (onboarding)" }));
    expect(
      screen.getByText("Step 2 of 3: Link your research"),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Back to the previous onboarding tip" }),
    );
    expect(
      screen.getByText("Step 1 of 3: Capture quickly"),
    ).toBeInTheDocument();
  });

  it("dismisses via Done and persists the dismissal", () => {
    renderGuide();
    fireEvent.click(screen.getByRole("button", { name: "Next tip (onboarding)" }));
    fireEvent.click(screen.getByRole("button", { name: "Next tip (onboarding)" }));
    fireEvent.click(screen.getByRole("button", { name: "Done with onboarding" }));
    expect(
      screen.queryByRole("region", { name: "Onboarding guide" }),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("true");
  });

  it("stays dismissed on re-mount once the storage flag is set", () => {
    window.localStorage.setItem(STORAGE_KEY, "true");
    renderGuide();
    expect(
      screen.queryByRole("region", { name: "Onboarding guide" }),
    ).not.toBeInTheDocument();
  });
});

describe("welcome guide storage", () => {
  it.each(["getter", "getItem", "setItem"] as const)(
    "remembers dismissal across remount when %s throws",
    (failure) => {
      const key = `welcome-guide-${failure}`;
      const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage")!;
      const storage = window.localStorage;
      function deny(): never {
        throw new DOMException("Storage denied", "SecurityError");
      }
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get: failure === "getter" ? deny : () => ({
          getItem: failure === "getItem" ? deny : storage.getItem.bind(storage),
          setItem: failure === "setItem" ? deny : storage.setItem.bind(storage),
        }),
      });
      try {
        const guide = render(<OnboardingGuide storageKey={key} />);
        fireEvent.click(screen.getByRole("button", { name: "Dismiss onboarding guide" }));
        expect(screen.queryByRole("region")).not.toBeInTheDocument();
        guide.unmount();
        render(<OnboardingGuide storageKey={key} />);
        expect(screen.queryByRole("region")).not.toBeInTheDocument();
      } finally {
        Object.defineProperty(window, "localStorage", descriptor);
        storage.removeItem(key);
      }
    },
  );

  it("reopens after a persisted dismissal is removed", () => {
    window.localStorage.removeItem(STORAGE_KEY);
    const guide = renderGuide();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss onboarding guide" }));
    guide.unmount();
    window.localStorage.removeItem(STORAGE_KEY);
    renderGuide();
    expect(screen.getByRole("region", { name: "Onboarding guide" })).toBeInTheDocument();
  });
});

describe("OnboardingGuide contextual tips", () => {
  beforeEach(() => {
    window.localStorage.removeItem("researchquest-onboarding-tips");
    useOnboardingTipsStore.setState({ doneIds: [] });
  });

  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("shows the papers coachmark until that action is done", () => {
    const { rerender } = render(
      <OnboardingGuide variant="contextual" view="papers" />,
    );
    expect(
      screen.getByRole("region", { name: "Workspace tip" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Add a paper")).toBeInTheDocument();

    rerender(<OnboardingGuide variant="contextual" view="notes" />);
    expect(screen.getByText("Capture a note")).toBeInTheDocument();
    expect(screen.queryByText("Add a paper")).not.toBeInTheDocument();

    completeOnboardingTip("add-paper");
    rerender(<OnboardingGuide variant="contextual" view="papers" />);
    expect(
      screen.queryByRole("region", { name: "Workspace tip" }),
    ).not.toBeInTheDocument();
  });

  it("keeps Plan Today out of the floating overlay and shows it inline", () => {
    const { rerender } = render(
      <OnboardingGuide variant="contextual" view="dashboard" />,
    );
    expect(
      screen.queryByRole("region", { name: "Workspace tip" }),
    ).not.toBeInTheDocument();

    rerender(
      <OnboardingGuide variant="contextual" view="dashboard" placement="inline" />,
    );
    expect(screen.getByText("Plan Today")).toBeInTheDocument();

    rerender(
      <OnboardingGuide variant="contextual" view="papers" placement="inline" />,
    );
    expect(
      screen.queryByRole("region", { name: "Workspace tip" }),
    ).not.toBeInTheDocument();
  });

  it("dismisses a contextual tip without blocking the rest of the catalog", () => {
    render(<OnboardingGuide variant="contextual" view="ideas" />);
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss workspace tip" }),
    );
    expect(
      screen.queryByRole("region", { name: "Workspace tip" }),
    ).not.toBeInTheDocument();
    expect(tipForView("ideas")).toBeNull();
    expect(tipForView("tasks")?.id).toBe("add-task");
  });

  it("does not show a contextual overlay on the demo first-run door", () => {
    window.history.replaceState(null, "", DEMO_FIRST_RUN_PATH);
    render(<OnboardingGuide variant="contextual" view="dashboard" />);
    expect(
      screen.queryByRole("region", { name: "Workspace tip" }),
    ).not.toBeInTheDocument();
  });

  it("still shows the welcome carousel on the first-run topic", () => {
    window.localStorage.removeItem(STORAGE_KEY);
    window.history.replaceState(null, "", DEMO_FIRST_RUN_PATH);
    render(<OnboardingGuide storageKey={STORAGE_KEY} />);
    expect(
      screen.getByRole("region", { name: "Onboarding guide" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Workspace tip" }),
    ).not.toBeInTheDocument();
  });

  it("shows contextual tips after leaving the demo first-run door", () => {
    window.history.replaceState(null, "", DEMO_FIRST_RUN_PATH);
    const { unmount } = render(
      <OnboardingGuide variant="contextual" view="dashboard" />,
    );
    expect(
      screen.queryByRole("region", { name: "Workspace tip" }),
    ).not.toBeInTheDocument();
    unmount();

    window.history.replaceState(null, "", "/papers");
    render(<OnboardingGuide variant="contextual" view="papers" />);
    expect(
      screen.getByRole("region", { name: "Workspace tip" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Add a paper")).toBeInTheDocument();
  });
});

