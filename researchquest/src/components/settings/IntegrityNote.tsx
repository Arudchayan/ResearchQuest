import type { BackupIntegrity } from "../../utils/backupIntegrity";

const MESSAGES: Record<BackupIntegrity, string> = {
  match: "Integrity check passed: the contents match the digest saved in this file.",
  mismatch: "Integrity check failed: the contents changed after this backup was made. Use another copy if you did not edit it.",
  missing: "Integrity cannot be checked: this file has no digest, like backups made before digests were added.",
  unavailable: "Integrity cannot be checked: this digest cannot be computed here.",
};

export function IntegrityNote({ result }: { result: BackupIntegrity }) {
  return <p role={result === "mismatch" ? "alert" : undefined} className={`text-small ${result === "mismatch" ? "text-destructive" : "text-text-secondary"}`}>
    {MESSAGES[result]} The digest detects accidental corruption, not deliberate tampering.
  </p>;
}
