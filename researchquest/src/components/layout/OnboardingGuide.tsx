import { useCallback, useState } from "react";
import { Compass, NotebookPen, Target, X } from "lucide-react";
import { Button } from "../ui/button";
import { useShellStore } from "../../store/shellStore";
import {
  completeOnboardingTip,
  tipForView,
  useOnboardingTipsStore,
  type ContextualTipId,
} from "../../store/onboardingTipsStore";
import { isDemoFirstRunPath } from "../../lib/demoData";
import type { AppView } from "../../lib/router";

interface OnboardingGuideProps {
  storageKey?: string;
  variant?: "welcome" | "contextual";
  view?: AppView;
  /** Contextual tips only: the floating shell overlay or a screen's own inline slot. */
  placement?: "overlay" | "inline";
}

const DEFAULT_STORAGE_KEY = "rq_onboarding_complete";

// A failed write must survive a remount even when reads still return null.
const welcomeDismissals = new Map<string, "session" | "persisted">();

const STEPS = [
  {
    title: "Capture quickly",
    description:
      "Use the quick-add buttons in Notes and Ideas to capture sparks without leaving your current flow.",
    icon: NotebookPen,
  },
  {
    title: "Link your research",
    description:
      "Attach topics and papers to each note or idea so Focus Studio can suggest the best next sprint.",
    icon: Target,
  },
  {
    title: "Plan Today",
    description:
      "Open Today and add the few things you will actually do — study, exercise, or a paper. Focus Studio works from that list.",
    icon: Compass,
  },
];

const CONTEXTUAL_ICONS: Record<
  ContextualTipId,
  typeof Compass | typeof NotebookPen | typeof Target
> = {
  "plan-today": Compass,
  "capture-note": NotebookPen,
  "add-paper": Target,
  "capture-idea": NotebookPen,
  "add-task": Target,
};

export function OnboardingGuide({
  storageKey = DEFAULT_STORAGE_KEY,
  variant = "welcome",
  view,
  placement = "overlay",
}: OnboardingGuideProps) {
  switch (variant) {
    case "welcome":
      return <WelcomeGuide storageKey={storageKey} />;
    case "contextual":
      return <ContextualGuide view={view} placement={placement} />;
    default: {
      const _exhaustive: never = variant;
      return _exhaustive;
    }
  }
}

function WelcomeGuide({ storageKey }: { storageKey: string }) {
  const [stepIndex, setStepIndex] = useState(0);
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === "undefined") {
      return false;
    }
    const dismissal = welcomeDismissals.get(storageKey);
    if (dismissal === "session") return true;
    try {
      return window.localStorage.getItem(storageKey) === "true";
    } catch {
      return dismissal === "persisted";
    }
  });

  const currentStep = STEPS[stepIndex];

  const handleDismiss = useCallback(() => {
    setDismissed(true);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(storageKey, "true");
        welcomeDismissals.set(storageKey, "persisted");
      } catch {
        welcomeDismissals.set(storageKey, "session");
      }
    }
  }, [storageKey]);

  const nextStep = useCallback(() => {
    setStepIndex((prev) => (prev + 1) % STEPS.length);
  }, []);

  const previousStep = useCallback(() => {
    setStepIndex((prev) => (prev - 1 + STEPS.length) % STEPS.length);
  }, []);

  if (!currentStep) return null;

  if (dismissed) {
    return null;
  }

  const isLastStep = stepIndex === STEPS.length - 1;
  const Icon = currentStep.icon;

  return (
    <section
      aria-label="Onboarding guide"
      className="mb-4 rounded-surface border border-border-moderate bg-bg-surface shadow-sm"
    >
      <div className="flex items-start gap-3 p-3 sm:p-4">
        <div className="shrink-0 rounded-xl bg-primary-500/10 p-3 text-primary-600">
          <Icon className="w-6 h-6" aria-hidden="true" />
        </div>
        <div className="flex-1 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-caption font-semibold uppercase tracking-wide text-primary-500">
                Welcome to ResearchQuest
              </p>
              <p className="text-body-lg font-semibold text-text-primary">
                {currentStep.title}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleDismiss}
              className="shrink-0 rounded-full text-text-tertiary hover:bg-bg-base hover:text-text-primary"
              aria-label="Dismiss onboarding guide"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
          <p className="text-small text-text-secondary">
            {currentStep.description}
          </p>
          <div className="flex items-center justify-between pt-2">
            <div className="flex items-center gap-2" aria-hidden="true">
              {STEPS.map((_, index) => (
                <span
                  key={index}
                  className={`h-2 w-2 rounded-full transition-colors ${
                    index === stepIndex ? "bg-primary-500" : "bg-border-subtle"
                  }`}
                />
              ))}
            </div>
            <span className="sr-only" aria-live="polite">
              Step {stepIndex + 1} of {STEPS.length}: {currentStep.title}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={previousStep}
                disabled={stepIndex === 0}
                aria-label="Back to the previous onboarding tip"
              >
                Back
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={isLastStep ? handleDismiss : nextStep}
                aria-label={
                  isLastStep ? "Done with onboarding" : "Next tip (onboarding)"
                }
              >
                {isLastStep ? "Done" : "Next tip"}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function ContextualGuide({
  view,
  placement,
}: {
  view?: AppView;
  placement: "overlay" | "inline";
}) {
  const shellView = useShellStore((state) => state.currentView);
  const doneIds = useOnboardingTipsStore((state) => state.doneIds);
  const resolvedView = view ?? shellView;
  const tip = tipForView(resolvedView);

  const handleDismiss = useCallback(() => {
    const active = tipForView(resolvedView);
    if (active) completeOnboardingTip(active.id);
  }, [resolvedView]);

  if (
    typeof window !== "undefined" &&
    isDemoFirstRunPath(window.location.pathname)
  ) {
    return null;
  }

  if (!tip || doneIds.includes(tip.id)) {
    return null;
  }

  if ((tip.placement ?? "overlay") !== placement) {
    return null;
  }

  const Icon = CONTEXTUAL_ICONS[tip.id];

  return (
    <section
      aria-label="Workspace tip"
      className="rounded-surface border border-border-moderate bg-bg-surface shadow-sm"
    >
      <div className="flex items-start gap-3 p-3 sm:p-4">
        <div className="shrink-0 rounded-xl bg-primary-500/10 p-3 text-primary-600">
          <Icon className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-caption font-semibold uppercase tracking-wide text-primary-500">
                Tip
              </p>
              <p className="text-body font-semibold text-text-primary">
                {tip.title}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleDismiss}
              className="shrink-0 rounded-full text-text-tertiary hover:bg-bg-base hover:text-text-primary"
              aria-label="Dismiss workspace tip"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
          <p className="text-small text-text-secondary">{tip.description}</p>
        </div>
      </div>
    </section>
  );
}
