import { vi } from "vitest";

/**
 * How many characters the regular expressions in `work` move over. Unlike the
 * time it takes, this is the same on every machine, so it can show that a
 * reader does not go over its input again and again.
 */
export function scannedText(work: () => void): number {
  const exec = RegExp.prototype.exec;
  let scanned = 0;
  const spy = vi.spyOn(RegExp.prototype, "exec").mockImplementation(function (this: RegExp, text: string) {
    const from = this.global || this.sticky ? this.lastIndex : 0;
    const match = exec.call(this, text);
    if (match) scanned += match.index + match[0].length - from;
    else scanned += this.sticky ? 1 : String(text).length - from;
    return match;
  });
  try {
    work();
  } finally {
    spy.mockRestore();
  }
  return scanned;
}
