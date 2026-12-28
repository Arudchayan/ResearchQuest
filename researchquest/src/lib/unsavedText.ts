import { createContext, useCallback, useContext, useEffect, useRef } from "react";

import { beforeAccountChange } from "./accountState";
import { removeKeptEdits } from "./keptEdits";
import { setSignedOut } from "./signedOut";
import { removeAllNoteDrafts } from "../utils/noteDraft";
import { storedKeys } from "../utils/storageKeys";

/** Where one account's typed but unsaved text is kept on this device. */
export const todayDraftKey = (userId: string) => `researchquest-today-draft:${encodeURIComponent(userId)}`;
export const learningDraftKey = (userId: string) => `rq_learning_handoff_draft_${userId}`;
export const ideaEditPrefix = (userId: string) => `rq:idea-edit:${userId}:`;
export const paperEditPrefix = (userId: string) => `rq:paper-edit:${userId}:`;
export const entryPrefix = (userId: string) => `rq:new-entry:${userId}:`;

/** Remove all of it, for good: nothing still open may write it back. Throws if storage does. */
export function removeUnsavedText(userId: string): void {
  setSignedOut(userId, true);
  removeAllNoteDrafts(userId);
  removeKeptEdits(userId);
  for (const prefix of [ideaEditPrefix(userId), paperEditPrefix(userId), entryPrefix(userId)]) {
    storedKeys(prefix).forEach((key) => localStorage.removeItem(key));
  }
  localStorage.removeItem(todayDraftKey(userId));
  localStorage.removeItem(learningDraftKey(userId));
}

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
  /** Stores the text. Done when the form then closes or is empty; what fails stays, with its own message. */
  save: () => Promise<unknown>;
  /** For fields that keep their own text: whether they hold any now. */
  isDirty?: () => boolean;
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

const holding = ({ form: { current } }: Registered) => (current && current.isDirty?.() !== false ? current : []);

/** Forms with unsaved text; in one dialog, or everywhere. */
export const unsavedForms = (scope?: string): OpenForm[] =>
  [...openForms].flatMap((entry) => (scope === undefined || entry.scope === scope ? holding(entry) : []));

const askable = (scope?: string) => unsavedForms(scope).filter(({ autosaves }) => !autosaves);

const settled = new Set<() => void>();

function runSettled() {
  const due = [...settled];
  settled.clear();
  due.forEach((run) => run());
}

/** Runs `then` now, or once the last form that holds text is saved, emptied or closed. True when it ran. */
export function whenNothingUnsaved(then: () => void): boolean {
  if (askable().length > 0) settled.add(then);
  else then();
  return !settled.has(then);
}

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
      if (settled.size > 0 && askable().length === 0) queueMicrotask(runSettled);
      if (openForms.size === 0) window.removeEventListener("beforeunload", warn);
    };
  }, [hasText, scope]);
  return useCallback(() => { latest.current = null; }, []);
}

/** `useUnsavedForm` for the fields of a dialog: closing it asks only about forms rendered inside it. */
export function UnsavedForm({ form }: { form: OpenForm | null }) {
  useUnsavedForm(form);
  return null;
}

beforeAccountChange(() => unsavedForms().forEach((form) => form.putAway?.()));

/** Asked while there is unsaved text in the way of `leave`. */
export interface LeaveQuestion {
  forms: OpenForm[];
  scope?: string | undefined;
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
    setQuestion({ forms, scope, leave });
    return false;
  }
  leave();
  return true;
}

/** Saves these forms. False when one of those `left` counts still holds text: a saved form empties with its next render. */
export async function saveForms(forms: readonly Pick<OpenForm, "save">[], left: () => number): Promise<boolean> {
  for (const { save } of forms) await save();
  for (let tries = 0; left() > 0 && tries < 10; tries += 1) {
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
  return left() === 0;
}

/** Saves what the question is about; true when nothing of it is left to lose. */
export const saveBeforeLeaving = ({ forms, scope }: LeaveQuestion) => saveForms(forms, () => askable(scope).length);

/** True while leaving after the user gave up what they typed. */
export const isGivenUp = () => answered;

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
