import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
import { Button } from "./components/ui/button.tsx";
import { ErrorFallback } from "./components/ui/ErrorFallback.tsx";
import { loadDemo } from "./lib/demo";
import { guardImport } from "./lib/lazyWithReload";
import { capturePaperShare } from "./lib/paperShareTarget";
import { restoreRedirectPath } from "./lib/router";
import { installBackGuard, installSoftLinkInterception } from "./lib/softNavigation";
import { disableDemoModeAndReload, isDemoMode } from "./lib/supabase";
import "./index.css";
import App from "./App.tsx";
import { ensureFocusSessionGuardAttached } from "./components/focus/focusSessionGuard.ts";
import { prepareFocusTimerStorageForNewDocument } from "./components/focus/focusUtils.ts";

prepareFocusTimerStorageForNewDocument();
ensureFocusSessionGuardAttached();

// Recover deep links after public/404.html's full reload fallback (hosts
// without SPA rewrites). Must run before the first React render so App's
// route effect reads the restored pathname.
restoreRedirectPath();
capturePaperShare();

// Before anything else listens to popstate, so that a refused Back is heard by nobody.
installBackGuard();
// Capture-phase same-origin <a> clicks → history.pushState (no document reload).
installSoftLinkInterception();

const root = createRoot(document.getElementById("root")!);
const start = () =>
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );

// The demo's client and sample data stand in for the server, so they come first.
if (isDemoMode) {
  guardImport(async () => ({ default: await loadDemo() })).then(start, (error: Error) =>
    root.render(
      <ErrorFallback error={error} title="The demo did not load" showHomeButton={false}>
        <Button type="button" variant="outline" onClick={() => disableDemoModeAndReload("/")}>Leave the demo</Button>
      </ErrorFallback>,
    ));
} else start();
