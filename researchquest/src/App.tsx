import { Suspense, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { User } from "@supabase/supabase-js";

import { AuthScreen } from "./components/auth/AuthScreen";
import { SupabaseConfigErrorScreen } from "./components/auth/SupabaseConfigErrorScreen";
import { bindFocusAccount } from "./components/focus/focusUtils";
import { WorkspaceLoading } from "./components/layout/WorkspaceLoading";
import { forgetAccount, leaveAccount } from "./lib/accountState";
import { hasStoredSession, isSameAuthIdentity } from "./lib/authBootstrap";
import { DEFAULT_DOCUMENT_TITLE } from "./lib/documentTitle";
import { lazyWithReload } from "./lib/lazyWithReload";
import { parseRoute } from "./lib/router";
import { setSignedOut } from "./lib/signedOut";
import { navigateToView } from "./lib/softNavigation";
import { hasSupabaseConfig, isDemoMode, supabase } from "./lib/supabase";
import { preloadView } from "./lib/viewChunks";

const loadWorkspace = () => import("./Workspace");
const Workspace = lazyWithReload(loadWorkspace);

/** Fetches ahead; the lazy component above reports a chunk that cannot be loaded. */
function preloadWorkspace() {
  loadWorkspace().catch(() => {});
}

/** Someone who was signed in, or is in the demo, is on their way in: no sign-in screen meanwhile. */
const returning = isDemoMode || hasStoredSession();
if (returning) {
  preloadWorkspace();
  preloadView(parseRoute(window.location.pathname).view);
}

/** Decides who is here: nobody (the sign-in screen) or someone (their workspace). */
export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  // Latest identity announced by getSession() or an auth event. The bootstrap
  // lookup and the subscription can finish in either order; the newest
  // announcement is authoritative.
  const userRef = useRef<User | null>(null);
  const authEventSeenRef = useRef(false);

  useEffect(() => {
    if (!hasSupabaseConfig) return;
    let disposed = false;
    let lastAccount: string | undefined;

    // Returns early for the same person, so a token refresh leaves the mounted
    // workspace (route, drafts, open editors) alone.
    const applyIdentity = (next: User | null) => {
      // Before any render for this identity, and also when nobody is signed in.
      bindFocusAccount(next?.id);
      const current = userRef.current;
      if (isSameAuthIdentity(current, next)) return;
      userRef.current = next;
      if (current?.id !== next?.id) {
        // The old workspace closes first, so its editors put unsaved text away
        // under their own account, and nothing of it is left to show the next.
        leaveAccount();
        flushSync(() => setUser(null));
        forgetAccount();
        // Whoever returns finds the page they left; someone else starts afresh.
        if (next && lastAccount && next.id !== lastAccount) navigateToView("dashboard", "/");
        lastAccount = next?.id ?? lastAccount;
      }
      if (next) setSignedOut(next.id, false);
      setUser(next);
    };

    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        // An auth event already reported newer state (including sign-out).
        if (!disposed && !authEventSeenRef.current) applyIdentity(session?.user ?? null);
      })
      .finally(() => {
        if (!disposed) setChecking(false);
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventSeenRef.current = true;
      // The event is confirmed identity; no need to keep waiting on getSession().
      setChecking(false);
      applyIdentity(session?.user ?? null);
    });

    return () => {
      disposed = true;
      subscription.unsubscribe();
    };
  }, []);

  const signedOut = !user && !(checking && returning);
  useEffect(() => {
    if (!signedOut) return;
    document.title = DEFAULT_DOCUMENT_TITLE;
    // Typing an address means the workspace is next.
    document.addEventListener("input", preloadWorkspace, { once: true });
    return () => document.removeEventListener("input", preloadWorkspace);
  }, [signedOut]);

  if (!hasSupabaseConfig) return <SupabaseConfigErrorScreen />;
  if (signedOut) return <AuthScreen />;
  if (!user) return <WorkspaceLoading />;
  return (
    <Suspense fallback={<WorkspaceLoading />}>
      <Workspace user={user} />
    </Suspense>
  );
}
