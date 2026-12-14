const sensitiveKey = /token|secret|password|authorization|api[-_]?key/i;

function redact(value: unknown, active = new WeakSet<object>(), depth = 0): unknown {
  if (typeof value === "function") return "[Function]";
  if (typeof value !== "object" || value === null) return value;
  if (depth >= 8) return "[Truncated]";
  if (active.has(value)) return "[Circular]";

  active.add(value);
  try {
    const entries = Object.entries(Object.getOwnPropertyDescriptors(value))
      .filter(([, descriptor]) => descriptor.enumerable)
      .map(([key, descriptor]) => [
        key,
        sensitiveKey.test(key) ? "[Redacted]"
          : "value" in descriptor ? redact(descriptor.value, active, depth + 1)
            : "[Accessor]",
      ] as const);
    // Use a plain snapshot instead of passing live objects to console.
    const snapshot = Object.fromEntries(entries);
    if (!Array.isArray(value)) return snapshot;
    return Object.defineProperties([], Object.getOwnPropertyDescriptors(snapshot));
  } catch {
    return "[Unavailable]";
  } finally {
    active.delete(value);
  }
}

function errorDetail(error: unknown): string | undefined {
  if (typeof error === "string") return error;
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "message");
    return typeof descriptor?.value === "string" ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

/** Production errors report only the operation label. Use fixed labels, not user input. */
export const logger = {
  log: (...args: unknown[]) => {
    if (import.meta.env.DEV) console.log(...args.map((arg) => redact(arg)));
  },
  warn: (...args: unknown[]) => {
    if (import.meta.env.DEV) console.warn(...args.map((arg) => redact(arg)));
  },
  error: (message: string, error?: unknown) => {
    // External error strings can contain personal data or secrets without any key.
    const detail = import.meta.env.DEV ? errorDetail(error) : undefined;
    if (detail) console.error(`[RQ] ${message}: ${detail}`);
    else console.error(`[RQ] ${message}`);
  },
};
