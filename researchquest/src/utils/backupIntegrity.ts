/**
 * Accidental-corruption check for backup files. `metadata.integrity` holds a
 * SHA-256 of the rest of the file. It is not a signature: anyone who edits a
 * file can recompute it, so it says nothing about deliberate tampering.
 *
 * The hashed bytes are the UTF-8 encoding of `canonicalJson` of the parsed
 * file with `metadata.integrity` removed. Hashing the parsed value, not the
 * raw text, means re-indenting or changed line endings are not reported.
 */

/** JSON with no whitespace and object keys in UTF-16 code unit order. Takes parsed JSON only. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

type BackupFile = { metadata: object };

/** `null` where Web Crypto is missing (a page served over plain HTTP). */
export async function backupDigest({ metadata, ...rest }: BackupFile): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const described: Record<string, unknown> = { ...metadata };
  delete described.integrity;
  const bytes = new TextEncoder().encode(canonicalJson({ ...rest, metadata: described }));
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export type BackupIntegrity = "match" | "mismatch" | "missing" | "unavailable";

export async function checkBackupIntegrity(backup: BackupFile): Promise<BackupIntegrity> {
  const saved = (backup.metadata as { integrity?: { algorithm?: unknown; digest?: unknown } }).integrity;
  if (saved === undefined) return "missing";
  if (saved?.algorithm !== "SHA-256") return "unavailable";
  const digest = await backupDigest(backup);
  if (digest === null) return "unavailable";
  return digest === saved.digest ? "match" : "mismatch";
}
