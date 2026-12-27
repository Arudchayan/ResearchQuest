export const isMac = typeof navigator !== "undefined" && navigator.platform.includes("Mac");

/** A shortcut as this keyboard prints it: ⇧⌘F or Ctrl+Shift+F. */
export const shortcut = (key: string, { shift = false } = {}) =>
  isMac ? `${shift ? "⇧" : ""}⌘${key}` : `Ctrl+${shift ? "Shift+" : ""}${key}`;
