import { createContext, useCallback, useContext, useEffect, useRef } from "react";

import { beforeAccountChange } from "./accountState";

/**
 * Text that is typed but stored nowhere, and the one question asked before it
 * would be lost.
 *
 * A form says what it holds with `useUnsavedForm`. Everything that would take
 * the form away goes through `askBeforeLeaving`: `softNavigate` (links, rows,
 * closing a record), the browser's Back, and closing a Dialog. Signing out asks
 * its own question about the same forms.
 */
export interface OpenForm {
  /** What the text belongs to, as in "paper “Attention”". */
  label: string;
  /** False while the text is still only in the form. */
  save: () => Promise<boolean>;
  /** Saved without asking, as it would be a moment later. */
  autosaves?: boolean;
  /** Keeps the text under its account when the session ends by itself. */
  putAway?: () => void;
}

interface Registered {
  readonly form: { readonly current: OpenForm | null };
  readonly scope: string | null;
}

const openForms = new Set<Registered>();

/** The dialog a form is in. Closing one asks only about the forms inside it. */
export const FormScope = createContext<string | null>(null);

/** Forms with unsaved text; in one dialog, or everywhere. */
export const unsavedForms = (scope?: string): OpenForm[] =>
  [...openForms].flatMap((entry) => (scope === undefined || entry.scope === scope ? (entry.form.current ?? []) : []));

const askable = (scope?: string) => unsavedForms(scope).filter(({ autosaves }) => !autosaves);

const warn = (event: BeforeUnloadEvent) => {
  if (askable().length > 0) event.preventDefault();
};

/**
 * Say what an open form holds that is stored nowhere, or null when it holds
 * nothing. The form has to unmount when its record or dialog closes.
 *
 * Returns what to call once the text is stored, before the form itself goes on
 * to another page: until the next render it would still be asked about.
 */
export function useUnsavedForm(form: OpenForm | null): () => void {
  const scope = useContext(FormScope);
  const latest = useRef(form);
  latest.current = form;
  const hasText = form !== null;
  useEffect(() => {
    if (!hasText) return;
    const registered: Registered = { form: latest, scope };
    openForms.add(registered);
    window.addEventListener("beforeunload", warn);
    return () => {
      openForms.delete(registered);
      if (openForms.size === 0) window.removeEventListener("beforeunload", warn);
    };
  }, [hasText, scope]);
  return useCallback(() => { latest.current = null; }, []);
}

beforeAccountChange(() => unsavedForms().forEach((form) => form.putAway?.()));

/** Asked while there is unsaved text in the way of `leave`. */
export interface LeaveQuestion {
  forms: OpenForm[];
  leave: () => void;
}

let question: LeaveQuestion | null = null;
let answered = false;
const listeners = new Set<() => void>();

function setQuestion(next: LeaveQuestion | null) {
  question = next;
  listeners.forEach((listener) => listener());
}

export function subscribeLeaving(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
export const leaveQuestion = () => question;

/**
 * Runs `leave` now when nothing would be lost by it, and otherwise once the
 * user has saved or given up what they typed. True when it ran.
 */
export function askBeforeLeaving(leave: () => void, scope?: string): boolean {
  const forms = answered ? [] : askable(scope);
  if (forms.length > 0) {
    setQuestion({ forms, leave });
    return false;
  }
  leave();
  return true;
}

/** Ends the question: go on with leaving, or stay. */
export function answerLeaving(go: boolean): void {
  const leave = question?.leave;
  setQuestion(null);
  if (!go || !leave) return;
  answered = true;
  try {
    leave();
  } finally {
    answered = false;
  }
}
