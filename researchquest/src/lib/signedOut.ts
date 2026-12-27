/**
 * Signing out on purpose removes the text an account left in this browser. An
 * open editor, a waiting request or another tab may still hold some of it and
 * hear about it later, so until the account signs in again none of them may
 * write it back.
 */

/** A checksum, so the mark says nothing about whose it is. */
function mark(userId: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < userId.length; index += 1) {
    hash = Math.imul(hash ^ userId.charCodeAt(index), 0x01000193);
  }
  return `rq:signed-out:${(hash >>> 0).toString(36)}`;
}

export function hasSignedOut(userId: string): boolean {
  try {
    return localStorage.getItem(mark(userId)) !== null;
  } catch {
    return false; // Then there is nothing to write to either.
  }
}

export function setSignedOut(userId: string, signedOut: boolean): void {
  try {
    if (signedOut) localStorage.setItem(mark(userId), "1");
    else localStorage.removeItem(mark(userId));
  } catch {
    // See above.
  }
}

/** Every write of an account's own text goes through here. Throws if storage does. */
export function storeText(userId: string, key: string, text: string): void {
  if (!hasSignedOut(userId)) localStorage.setItem(key, text);
}
