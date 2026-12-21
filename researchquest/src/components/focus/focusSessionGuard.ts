// Lifecycle events remount the view when needed, but never write timer state.
// A live document keeps its deadline, including during BFCache and tab hiding.
import { useSyncExternalStore } from "react";
import { hasInProgressFocusTimer } from "./focusUtils";

let attached = false;
let navigationBound: EventTarget | null = null;
let hydrateEpoch = 0;
const hydrateListeners = new Set<() => void>();
const listenerOpts: AddEventListenerOptions = { capture: true };

function notifyHydrateEpoch(): void {
  hydrateEpoch += 1;
  hydrateListeners.forEach((listener) => listener());
}

function onPageShow(event: Event): void {
  if ((event as PageTransitionEvent).persisted || hasInProgressFocusTimer()) {
    notifyHydrateEpoch();
  }
}

function navigateDestinationUrl(event: Event): string {
  if (!("destination" in event)) return "";
  const dest = (event as { destination?: { url?: string } }).destination;
  return typeof dest?.url === "string" ? dest.url : "";
}

function isSameDocumentNavigate(event: Event): boolean {
  if (!("destination" in event)) return false;
  return (event as { destination?: { sameDocument?: boolean } }).destination?.sameDocument === true;
}

function isHardRefreshNavigate(event: Event): boolean {
  const navType =
    "navigationType" in event
      ? String((event as { navigationType?: string }).navigationType)
      : "";
  if (navType === "reload") return true;
  if (navType !== "replace") return false;
  // history.replaceState (e.g. history scroll tagging each soft-navigation
  // entry) keeps this document and its mounted views; only a document load
  // that replaces the current entry is a refresh.
  if (isSameDocumentNavigate(event)) return false;
  const raw = navigateDestinationUrl(event);
  if (!raw) return true;
  try {
    const dest = new URL(raw, window.location.href);
    return dest.pathname === window.location.pathname;
  } catch {
    return false;
  }
}

function onNavigate(event: Event): void {
  if (!isHardRefreshNavigate(event)) return;
  notifyHydrateEpoch();
}

export function currentFocusHydrateEpoch(): number {
  return hydrateEpoch;
}

export function subscribeFocusHydrateEpoch(listener: () => void): () => void {
  hydrateListeners.add(listener);
  return () => {
    hydrateListeners.delete(listener);
  };
}

export function useFocusHydrateEpoch(): number {
  return useSyncExternalStore(
    subscribeFocusHydrateEpoch,
    currentFocusHydrateEpoch,
    currentFocusHydrateEpoch,
  );
}

export function ensureFocusSessionGuardAttached(): void {
  if (typeof window === "undefined") return;
  if (!attached) {
    attached = true;
    window.addEventListener("pagehide", notifyHydrateEpoch, listenerOpts);
    window.addEventListener("beforeunload", notifyHydrateEpoch, listenerOpts);
    window.addEventListener("unload", notifyHydrateEpoch, listenerOpts);
    window.addEventListener("freeze", notifyHydrateEpoch, listenerOpts);
    window.addEventListener("pageswap", notifyHydrateEpoch, listenerOpts);
    window.addEventListener("pageshow", onPageShow, listenerOpts);
    document.addEventListener("freeze", notifyHydrateEpoch, listenerOpts);
  }
  const navigation = (
    window as Window & {
      navigation?: EventTarget;
    }
  ).navigation;
  if (
    navigation &&
    typeof navigation.addEventListener === "function" &&
    navigationBound !== navigation
  ) {
    navigationBound = navigation;
    navigation.addEventListener("navigate", onNavigate);
  }
}
