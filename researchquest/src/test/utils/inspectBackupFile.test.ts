import { afterEach, describe, expect, it, vi } from "vitest";
import { inspectBackupFile } from "../../utils/inspectBackupFile";
import type { BackupInspectionMessage } from "../../utils/backupInspection";

const data = { metadata: { appName: "ResearchQuest", version: "1.0" }, notes: [{ id: "one", markdown_body: "x" }], papers: [], ideas: [], tasks: [], topics: [] } as const;
const large = () => new File([JSON.stringify({ ...data, notes: [{ id: "large", markdown_body: "x".repeat((512 * 1024)) }] })], "large.json");
class HeldWorker {
  static instances: HeldWorker[] = [];
  onmessage: ((event: MessageEvent<BackupInspectionMessage>) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() { HeldWorker.instances.push(this); }
}
const mockWorker = () => { HeldWorker.instances = []; vi.stubGlobal("Worker", HeldWorker); };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("inspectBackupFile", () => {
  it("sends the original bounded large File to a worker, terminates on result", async () => {
    mockWorker();
    const controller = new AbortController(), file = large();
    const pending = inspectBackupFile(file, controller.signal);
    const worker = HeldWorker.instances[0];
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith(file);
    const result = { parsed: data, integrity: "missing" } as unknown as BackupInspection;
    worker.onmessage?.({ data: result } as MessageEvent<BackupInspectionMessage>);
    await expect(pending).resolves.toEqual(result);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
  it("cancel immediately terminates and ignores an already queued result; a fresh request is independent", async () => {
    mockWorker();
    const controller = new AbortController();
    const pending = inspectBackupFile(large(), controller.signal);
    const old = HeldWorker.instances[0], deliver = old.onmessage!;
    const rejection = pending.catch((error: unknown) => error);
    controller.abort();
    await expect(rejection).resolves.toMatchObject({ name: "AbortError" });
    expect(old.terminate).toHaveBeenCalledTimes(1);
    const next = inspectBackupFile(large(), new AbortController().signal);
    const fresh = HeldWorker.instances[1];
    const result = { parsed: data, integrity: "match" } as unknown as BackupInspection;
    deliver({ data: result } as MessageEvent<BackupInspectionMessage>);
    expect(fresh.terminate).not.toHaveBeenCalled();
    fresh.onmessage?.({ data: result } as MessageEvent<BackupInspectionMessage>);
    await expect(next).resolves.toEqual(result);
    expect(fresh.terminate).toHaveBeenCalledTimes(1);
  });
  it("preserves size limit and syntax classification, fails closed on unavailable worker", async () => {
    mockWorker();
    await expect(inspectBackupFile(new File(["x".repeat(5*1024*1024+1)],"oversize.json"), new AbortController().signal)).rejects.toThrow(/5MB/);
    expect(HeldWorker.instances).toHaveLength(0);
    const pending=inspectBackupFile(large(),new AbortController().signal);
    HeldWorker.instances[0].onmessage?.({data:{error:"This file is not valid JSON."}} as MessageEvent<BackupInspectionMessage>);
    await expect(pending).rejects.toThrow("This file is not valid JSON.");
    vi.stubGlobal("Worker",undefined);
    await expect(inspectBackupFile(large(),new AbortController().signal)).rejects.toThrow(/another browser/);
  });
  it("terminates a stalled worker on timeout", async () => {
    mockWorker(); vi.useFakeTimers();
    const pending=inspectBackupFile(large(),new AbortController().signal);
    const rejection=pending.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(rejection).resolves.toMatchObject({ message: expect.stringMatching(/timed out/) });
    expect(HeldWorker.instances[0].terminate).toHaveBeenCalledTimes(1);
  });
  it("uses the same bounded worker for small files", async () => {
    mockWorker();
    const file = new File([JSON.stringify(data)], "small.json");
    const pending = inspectBackupFile(file, new AbortController().signal);
    const worker = HeldWorker.instances[0];
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith(file);
    const result = { parsed: data, integrity: "missing" } as unknown as BackupInspection;
    worker.onmessage?.({ data: result } as MessageEvent<BackupInspectionMessage>);
    await expect(pending).resolves.toEqual(result);
  });
});
