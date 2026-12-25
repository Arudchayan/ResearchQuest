import { inspectBackupContents, type BackupInspectionMessage } from "./backupInspection";

// Keep the worker's protocol explicit without adding competing WebWorker and
// Window declarations to the application's DOM tsconfig.
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<File>) => void) | null;
  postMessage: (message: BackupInspectionMessage) => void;
};

scope.onmessage = async ({ data: file }) => {
  try {
    scope.postMessage(await inspectBackupContents(file));
  } catch (error) {
    scope.postMessage({ error: error instanceof SyntaxError ? "This file is not valid JSON." :
      error instanceof Error ? error.message : "Could not inspect backup." });
  }
};
