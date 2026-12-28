import { Suspense, useEffect, useLayoutEffect, useState } from "react";

import { useDialogFocusReturn } from "../../../hooks/useDialogFocusReturn";
import { lazyWithReload } from "../../../lib/lazyWithReload";
import { onOpenShellDialog, type ShellDialog } from "../../../lib/shellDialogs";
import { isDemoMode } from "../../../lib/supabase";
import { useAppStore } from "../../../store/appStore";
import { ErrorBoundary } from "../../ErrorBoundary";
import { SignOut } from "../../auth/SignOut";
import { DemoExitDialog } from "../../demo/DemoWorkspaceNotices";
import { DeferredDataManagementDialog as DataManagementDialog } from "../../settings/DeferredDataManagementDialog";
import { Dialog, DialogContent } from "../../ui/Dialog";
import { InlineError } from "../../ui/ErrorFallback";
import { apiAccessEnabled } from "./apiAccess";

const ProfileDialog = lazyWithReload(() =>
  import("../ProfileDialog").then((module) => ({ default: module.ProfileDialog })),
);
const ApiAccessDialog = apiAccessEnabled
  ? lazyWithReload(() => import("../../settings/ApiKeysPanel").then((module) => ({ default: module.ApiAccessDialog })))
  : null;

function Opening({ label, onCancel }: { label: string; onCancel: (event: KeyboardEvent) => void }) {
  // Radix cannot handle Escape before its dialog code has loaded.
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.stopPropagation();
      onCancel(event);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel]);
  return <span role="status" className="sr-only">{label}</span>;
}

/** A dialog that could not be shown says so in a dialog, not in place of the workspace. */
function FailedDialog({ resetError }: { resetError: () => void }) {
  return (
    <Dialog open onOpenChange={resetError}>
      <DialogContent title="This did not open">
        <InlineError
          message="Part of ResearchQuest could not be loaded. Save your work, then reload the page."
          retryLabel="Reload"
          onRetry={() => window.location.reload()}
        />
      </DialogContent>
    </Dialog>
  );
}

/** The account dialogs, mounted once for whichever menu or link asks for them. */
export function ShellDialogs() {
  const userId = useAppStore((state) => state.user?.id);
  const { remember, restore } = useDialogFocusReturn();
  // API access belongs to the account it was opened for and closes with it.
  const [open, setOpen] = useState<{ dialog: ShellDialog; userId: string | undefined } | null>(null);
  // Closing a loaded dialog leaves it mounted, so it can play out and return focus itself.
  const [profileSeen, setProfileSeen] = useState(false);

  useEffect(() => onOpenShellDialog((dialog) => {
    remember();
    if (dialog === "profile") setProfileSeen(true);
    setOpen({ dialog, userId: useAppStore.getState().user?.id });
  }), [remember]);

  const close = () => setOpen(null);
  const cancel = (event: KeyboardEvent) => { close(); restore(event); };
  const showing = open?.dialog;

  // Nothing of the failed dialog may be left to render again.
  const failed = () => { close(); setProfileSeen(false); };

  return (
    <>
      <ErrorBoundary fallback={FailedDialog} onError={failed}>
        {profileSeen && (
          <Suspense fallback={showing === "profile" ? <Opening label="Opening profile…" onCancel={cancel} /> : null}>
            <ProfileDialog open={showing === "profile"} onClose={close} onCloseAutoFocus={restore} />
          </Suspense>
        )}
        {ApiAccessDialog && !isDemoMode && userId && showing === "api" && open?.userId === userId && (
          <Suspense fallback={<Opening label="Opening API access…" onCancel={cancel} />}>
            <ApiAccessDialog owner={userId} onClose={close} onCloseAutoFocus={restore} />
          </Suspense>
        )}
      </ErrorBoundary>
      <DataManagementDialog open={showing === "data"} onClose={close} onCloseAutoFocus={restore} />
      {userId && showing === "sign-out" && open?.userId === userId && (
        <SignOut userId={userId} onStay={close} onCloseAutoFocus={restore} />
      )}
      {isDemoMode && <DemoExitDialog open={showing === "demo-exit"} onClose={close} />}
    </>
  );
}
