import type { BackupInspection, BackupInspectionMessage } from "./backupInspection";

/** For a small file, and what each further MiB adds. */
const WORKER_TIMEOUT_MS = 30_000;
const TIMEOUT_MS_PER_MIB = 1_000;

export async function inspectBackupFile(
  file: File,
  signal: AbortSignal,
): Promise<BackupInspection> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./backupInspection.worker.ts", import.meta.url), { type: "module" });
    } catch {
      reject(new Error("Backup worker unavailable. Try another browser."));
      return;
    }
    let finished = false;
    const finish = (message: BackupInspectionMessage | Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      if (message instanceof Error) reject(message);
      else if ("error" in message) reject(new Error(message.error));
      else resolve(message);
    };
    const abort = () => finish(new DOMException("Canceled", "AbortError"));
    const timeout = setTimeout(() => finish({ error: "Backup check timed out." }),
      WORKER_TIMEOUT_MS + (file.size / 2 ** 20) * TIMEOUT_MS_PER_MIB);
    signal.addEventListener("abort", abort, { once: true });

    worker.onmessage = ({ data }: MessageEvent<BackupInspectionMessage>) => finish(data);
    const failed = () => finish({ error: "Could not check the backup. Choose the file again." });
    worker.onerror = worker.onmessageerror = failed;
    try { worker.postMessage(file); }
    catch { failed(); }
  });
}
