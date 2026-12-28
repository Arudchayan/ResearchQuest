import { useEffect, type RefObject } from "react";

import { registerRows } from "../lib/recordFocus";

/**
 * Lets `focusRecord` and `beforeRemoval` find records that are laid out by hand
 * rather than in a RowList. Give each `data-row-key`, and `data-row-main` to
 * the control in it that takes the focus.
 */
export function useRowFocus(container: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const rowOf = (key: string) => container.current?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(key)}"]`);
    return registerRows({
      focus: (key) => {
        const control = rowOf(key)?.querySelector<HTMLElement>("[data-row-main]");
        control?.focus();
        return Boolean(control) && document.activeElement === control;
      },
      neighbour: (key) => {
        const row = rowOf(key);
        const next = row?.nextElementSibling ?? row?.previousElementSibling;
        return next instanceof HTMLElement ? (next.dataset["rowKey"] ?? null) : null;
      },
      isVisible: () => Boolean(container.current && !container.current.closest("[hidden],[inert]")),
    });
  }, [container]);
}
