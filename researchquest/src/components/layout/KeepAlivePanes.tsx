import { useState, type ReactNode } from "react";

import {
  isKeepAliveVisible,
  recordKeepAliveVisit,
  shouldMountKeepAlive,
  type KeepAliveView,
} from "../../lib/keepAlive";

interface KeepAlivePanesProps {
  currentView: string;
  notes: ReactNode;
  focus: ReactNode;
}

/** Notes and Focus stay mounted once visited, so drafts and a running timer survive a trip elsewhere. */
export function KeepAlivePanes({ currentView, notes, focus }: KeepAlivePanesProps) {
  const [visited, setVisited] = useState<Set<string>>(() => new Set());
  const next = recordKeepAliveVisit(visited, currentView);
  if (next !== visited) setVisited(next);

  const pane = (view: KeepAliveView, children: ReactNode) => {
    if (!shouldMountKeepAlive(view, currentView, visited)) return null;
    const visible = isKeepAliveVisible(view, currentView);
    // Full height even while hidden: without it a list inside measures itself
    // as empty when it comes back, and shows nothing.
    return <div key={view} hidden={!visible} inert={!visible} className="h-full">{children}</div>;
  };

  return <>{pane("notes", notes)}{pane("focus", focus)}</>;
}
