/** Names in this browser's local storage that start with `prefix`; none when storage is unavailable. */
export function storedKeys(prefix: string): string[] {
  const keys: string[] = [];
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith(prefix)) keys.push(key);
    }
  } catch {
    // Nothing can have been kept.
  }
  return keys;
}
