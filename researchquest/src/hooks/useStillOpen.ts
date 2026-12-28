import { useEffect, useRef, type RefObject } from "react";

/**
 * False once the form is closed. A save can be given up while it has no answer
 * yet, and the late answer must leave the next form alone.
 */
export function useStillOpen(): RefObject<boolean> {
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);
  return open;
}
