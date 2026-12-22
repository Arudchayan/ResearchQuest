import { useEffect, useRef, useState } from "react";
import type { FocusTimerStatus } from "../../store/focusTimerStore";

/**
 * Speaks pause and resume, never the countdown. Completion is left to its
 * toast, so it is announced once, even while another view is open.
 */
export function FocusStatusAnnouncer({ status }: { status: FocusTimerStatus }) {
  const previous = useRef(status);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const from = previous.current;
    if (from === status) return;
    previous.current = status;
    setMessage(
      from === "running" && status === "paused"
        ? "Focus session paused"
        : from === "paused" && status === "running"
          ? "Focus session resumed"
          : "",
    );
  }, [status]);

  return <p role="status" className="sr-only">{message}</p>;
}
