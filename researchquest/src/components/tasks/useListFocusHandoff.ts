import { useLayoutEffect, useRef } from "react";
import type { SyntheticEvent } from "react";
import type { Task } from "../../types/database";

/**
 * Completing, deleting or filing a task can unmount the control that did it.
 * Focus then moves to the same control on the card now in that position, or to
 * the empty-state heading when the list has none left.
 *
 * Cards are marked `data-task-id`, their controls `data-task-action`.
 */
export function useListFocusHandoff(tasks: readonly Task[]) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef<{ task: Task; action: string; index: number } | null>(null);

  const cards = () => Array.from(containerRef.current?.querySelectorAll<HTMLElement>("[data-task-id]") ?? []);

  const remember = (event: SyntheticEvent) => {
    const control = (event.target as Element).closest<HTMLElement>("[data-task-action]");
    const id = control?.closest<HTMLElement>("[data-task-id]")?.dataset["taskId"];
    const task = tasks.find((item) => item.id === id);
    if (!control || !task) return;
    pendingRef.current = {
      task,
      action: control.dataset["taskAction"]!,
      index: cards().findIndex((card) => card.dataset["taskId"] === id),
    };
  };

  useLayoutEffect(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    const current = tasks.find((task) => task.id === pending.task.id);
    if (current === pending.task) return; // the action has not landed yet
    pendingRef.current = null;
    // Never pull focus away from something the user has moved to.
    if (document.activeElement && document.activeElement !== document.body) return;

    const all = cards();
    const card = all.find((item) => item.dataset["taskId"] === pending.task.id)
      ?? all[Math.min(pending.index, all.length - 1)];
    const target = card
      ? card.querySelector<HTMLElement>(`[data-task-action="${pending.action}"]`)
        ?? card.querySelector<HTMLElement>('[data-task-action="toggle"]')
      : containerRef.current?.querySelector<HTMLElement>("[data-empty-heading]");
    target?.focus();
  }, [tasks]);

  return { containerRef, remember };
}
