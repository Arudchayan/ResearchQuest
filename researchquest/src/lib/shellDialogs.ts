/** Dialogs the shell owns, so any part of the app can open one without mounting its own copy. */
export type ShellDialog = "profile" | "data" | "api" | "demo-exit" | "sign-out";

const EVENT = "rq-open-dialog";

export function openShellDialog(dialog: ShellDialog): void {
  document.dispatchEvent(new CustomEvent<ShellDialog>(EVENT, { detail: dialog }));
}

export function onOpenShellDialog(listener: (dialog: ShellDialog) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<ShellDialog>).detail);
  document.addEventListener(EVENT, handle);
  return () => document.removeEventListener(EVENT, handle);
}
