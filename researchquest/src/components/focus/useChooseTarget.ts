import { useEffect, useRef } from "react";

/**
 * The phone layout puts the picker below the timer. This sends the user to it
 * and, once they have picked something startable, back to Start.
 */
export function useChooseTarget(ready: boolean, expandTasks: () => void) {
  const startRef = useRef<HTMLButtonElement>(null);
  const choosing = useRef(false);

  useEffect(() => {
    if (!ready || !choosing.current) return;
    choosing.current = false;
    startRef.current?.focus();
    startRef.current?.scrollIntoView?.({ block: "center" });
  }, [ready]);

  const chooseTarget = () => {
    choosing.current = true;
    expandTasks();
    // The task card is missing while lists load; typing an intention is not.
    const picker =
      document.getElementById("focus-task-picker") ?? document.getElementById("focus-freeform");
    picker?.focus();
    picker?.scrollIntoView?.({ block: "start" });
  };

  return { startRef, chooseTarget };
}
