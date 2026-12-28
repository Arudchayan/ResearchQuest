import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

function textSelectedIn(element: HTMLElement): string {
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  if (!selection || !range || !element.contains(range.startContainer)) return "";
  if (element.contains(range.endContainer)) return selection.toString().trim();
  // Three clicks select a paragraph, and end at the start of whatever follows it.
  const part = range.cloneRange();
  part.setEnd(element, element.childNodes.length);
  return part.toString().trim();
}

/**
 * The passage selected inside an element. `take` is for a button that uses it:
 * pressing a button can clear the selection before the click arrives.
 */
export function useSelectedText(within: RefObject<HTMLElement | null>): { text: string; take: () => string } {
  const [text, setText] = useState("");
  const now = useRef("");
  const pressed = useRef("");

  useEffect(() => {
    const read = () => {
      now.current = within.current ? textSelectedIn(within.current) : "";
      setText(now.current);
    };
    const press = () => { pressed.current = now.current; };
    // A key press is not preceded by one, so what was cleared before it stays cleared.
    const forget = () => { pressed.current = ""; };
    document.addEventListener("selectionchange", read);
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("keydown", forget, true);
    return () => {
      document.removeEventListener("selectionchange", read);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("keydown", forget, true);
    };
  }, [within]);

  const take = useCallback(() => {
    const taken = now.current || pressed.current;
    pressed.current = "";
    return taken;
  }, []);
  return { text, take };
}
