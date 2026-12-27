import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBibTeXImport } from "../../hooks/useBibTeXImport";
import { useAppStore } from "../../store/appStore";
import { downloadFile } from "../../utils/export";
import type { CrossrefPaper } from "../../types/database";

vi.mock("../../utils/export", () => ({ downloadFile: vi.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((r, j) => { resolve = r; reject = j; });
  return { promise, resolve, reject };
}
const bib = (key: string, title: string) => `@article{${key}, title={${title}}}`;
function file(name: string, contents: string | Promise<string>) {
  const result = new File(["fixture"], name);
  Object.defineProperty(result, "text", { value: () => Promise.resolve(contents) });
  return result;
}
const changeOwner = (id: string) => useAppStore.setState({ user: { id } as never });
const titles = (entries: { title?: string }[]) => entries.map(entry => entry.title);

describe("bibliography import request lifetime", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ user: { id: "a" } as never, papers: [] });
  });

  it("keeps the newer RIS preview when the old BibTeX file settles last", async () => {
    const old = deferred<string>();
    const { result } = renderHook(() => useBibTeXImport(vi.fn()));
    let pending!: Promise<void>;
    act(() => { pending = result.current.handleFileChange(file("old.bib", old.promise)); });
    await act(() => result.current.handleFileChange(file("new.ris", "TY  - JOUR\nTI  - Newer\nER  - ")));
    await act(async () => { old.resolve(bib("old", "Stale")); await pending; });
    expect(titles(result.current.parsedEntries)).toEqual(["Newer"]);
    expect(result.current.loading).toBe(false);
  });

  it("does not show an old failure or clear a newer pending file's progress", async () => {
    const old = deferred<string>();
    const next = deferred<string>();
    const { result } = renderHook(() => useBibTeXImport(vi.fn()));
    let a!: Promise<void>, b!: Promise<void>;
    act(() => { a = result.current.handleFileChange(file("old.bib", old.promise)); });
    act(() => { b = result.current.handleFileChange(file("new.bib", next.promise)); });
    await act(async () => { old.reject(new Error("old failure")); await a; });
    expect(result.current.error).toBe("");
    expect(result.current.loading).toBe(true);
    await act(async () => { next.resolve(bib("new", "New")); await b; });
    expect(titles(result.current.parsedEntries)).toEqual(["New"]);
  });

  it("supersedes an old DOI lookup and stops its later provider calls", async () => {
    const response = deferred<CrossrefPaper | null>();
    const search = vi.fn(() => response.promise);
    const { result } = renderHook(() => useBibTeXImport(vi.fn()));
    let lookup!: Promise<void>;
    act(() => { lookup = result.current.handleDoiList("10.1234/a 10.1234/b 10.1234/c 10.1234/d", search); });
    expect(search).toHaveBeenCalledTimes(3);
    await act(() => result.current.handleFileChange(file("new.bib", bib("new", "New"))));
    await act(async () => { response.resolve(null); await lookup; });
    expect(search).toHaveBeenCalledTimes(3);
    expect(titles(result.current.parsedEntries)).toEqual(["New"]);
    expect(result.current.importProgress).toBeNull();
  });

  it("clears a past owner's preview and ignores same-owner ABA completion", async () => {
    const old = deferred<string>();
    const onAdd = vi.fn();
    const { result } = renderHook(() => useBibTeXImport(onAdd));
    let pending!: Promise<void>;
    act(() => { pending = result.current.handleFileChange(file("private.bib", old.promise)); });
    act(() => { changeOwner("b"); changeOwner("a"); });
    await act(() => result.current.handleFileChange(file("new.bib", bib("new", "New"))));
    await act(async () => { old.resolve(bib("old", "Previous lifetime")); await pending; });
    expect(titles(result.current.parsedEntries)).toEqual(["New"]);
    act(() => changeOwner("b"));
    expect(result.current.rows).toEqual([]);
    expect(result.current.selectedEntryIds.size).toBe(0);
    await act(() => result.current.handleImport());
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("never compares the new owner's DOI against a stale foreign cache", async () => {
    const { result } = renderHook(() => useBibTeXImport(vi.fn()));
    act(() => {
      useAppStore.setState({
        user: { id: "b" } as never,
        papers: [{ id: "private", user_id: "a", title: "A private paper", authors: ["Private"], doi: "10.1234/x" }] as never,
      });
    });
    const search = vi.fn().mockResolvedValue(null);
    await act(() => result.current.handleDoiList("10.1234/x", search));
    expect(search).toHaveBeenCalledWith("10.1234/x");
    expect(titles(result.current.parsedEntries)).not.toContain("A private paper");
  });

  it("clears an earlier completed receipt on an account switch", async () => {
    const add = vi.fn().mockResolvedValue({ id: "done" });
    const { result } = renderHook(() => useBibTeXImport(add));
    await act(() => result.current.handleFileChange(file("private.bib", bib("old", "Private"))));
    await act(() => result.current.handleImport());
    act(() => result.current.downloadReceipt());
    expect(downloadFile).toHaveBeenCalledTimes(1);
    act(() => changeOwner("b"));
    expect(result.current.importStats).toBeNull();
    act(() => result.current.downloadReceipt());
    expect(downloadFile).toHaveBeenCalledTimes(1);
  });

  it("rejects replacement preview and repeated Apply during a pending import", async () => {
    const write = deferred<null>();
    const add = vi.fn(() => write.promise);
    const { result } = renderHook(() => useBibTeXImport(add));
    await act(() => result.current.handleFileChange(file("old.bib", bib("old", "Original"))));
    let pending!: Promise<number>;
    act(() => { pending = result.current.handleImport(); });
    await act(() => result.current.handleImport());
    await act(() => result.current.handleFileChange(file("replacement.bib", bib("new", "Replacement"))));
    await act(() => result.current.handleDoiList("10.1234/x", vi.fn()));
    expect(add).toHaveBeenCalledTimes(1);
    expect(titles(result.current.parsedEntries)).toEqual(["Original"]);
    await act(async () => { write.resolve(null); await pending; });
    expect(result.current.importStats).toEqual({ success: 0, failed: 1 });
    act(() => result.current.downloadReceipt());
    expect(JSON.parse(vi.mocked(downloadFile).mock.calls[0]![0] as string).entries[0].title).toBe("Original");
  });

  it("stops sequential writes and never publishes old receipts after an owner switch", async () => {
    const write = deferred<null>();
    const add = vi.fn(() => write.promise);
    const { result } = renderHook(() => useBibTeXImport(add));
    await act(() => result.current.handleFileChange(file("private.bib", bib("a", "One") + "\n" + bib("b", "Two"))));
    let pending!: Promise<number>;
    act(() => { pending = result.current.handleImport(); });
    act(() => changeOwner("b"));
    await act(() => result.current.handleFileChange(file("new.bib", bib("new", "New"))));
    await act(async () => { write.resolve(null); await pending; });
    expect(add).toHaveBeenCalledTimes(1);
    expect(titles(result.current.parsedEntries)).toEqual(["New"]);
    expect(result.current.importStats).toBeNull();
    act(() => result.current.downloadReceipt());
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it("ignores a stale batch receipt and row callback when the new owner starts a preview", async () => {
    const pending = deferred<never[]>();
    const batch = vi.fn((_drafts, options) => pending.promise.then(rows => {
      options.onRow(0, { outcome: "imported", paperId: "private" });
      return rows;
    }));
    const { result } = renderHook(() => useBibTeXImport(vi.fn(), batch));
    await act(() => result.current.handleFileChange(file("private.bib", bib("a", "Private"))));
    let importing!: Promise<number>;
    act(() => { importing = result.current.handleImport(); });
    act(() => changeOwner("b"));
    await act(() => result.current.handleFileChange(file("new.bib", bib("new", "New"))));
    await act(async () => { pending.resolve([]); await importing; });
    expect(titles(result.current.parsedEntries)).toEqual(["New"]);
    expect(result.current.importStats).toBeNull();
    expect(result.current.results.size).toBe(0);
  });
});
