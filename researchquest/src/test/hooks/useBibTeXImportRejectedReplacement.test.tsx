import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useBibTeXImport } from "../../hooks/useBibTeXImport";
import type { CreatePapersOptions } from "../../hooks/usePapers";
import { useAppStore } from "../../store/appStore";
import type { PaperDraft } from "../../types/database";
import { downloadFile } from "../../utils/export";

vi.mock("../../utils/export", () => ({ downloadFile: vi.fn() }));

describe("rejected replacement retains partial receipt", () => {
  it.each(["wrong-extension", "oversize", "empty-doi-list"])("%s preserves the accepted import", async (kind) => {
    vi.clearAllMocks();
    useAppStore.setState({ user: { id: "a" } as never, papers: [] });
    const add = vi.fn(async (drafts: PaperDraft[], options?: CreatePapersOptions) => {
      if (drafts.length === 2) {
        options?.onRow?.(0, { outcome: "imported", paperId: "one" });
        options?.onRow?.(1, { outcome: "failed" });
      } else {
        options?.onRow?.(0, { outcome: "imported", paperId: "two" });
      }
      return [];
    });
    const { result } = renderHook(() => useBibTeXImport(vi.fn(), add));
    const file = new File(["fixture"], "good.bib");
    Object.defineProperty(file, "text", {
      value: async () => "@article{a,title={First}}\n@article{b,title={Second}}",
    });
    await act(() => result.current.handleFileChange(file));
    await act(() => result.current.handleImport());
    expect(result.current.importStats).toEqual({ success: 1, failed: 1 });
    expect([...result.current.selectedEntryIds]).toEqual(["b"]);
    const prior = add.mock.calls[0]![1]?.ids?.[1];
    expect(prior).toBeTruthy();
    act(() => result.current.downloadReceipt());
    expect(downloadFile).toHaveBeenCalledTimes(1);
    const receipt = vi.mocked(downloadFile).mock.calls[0]![0];

    const search = vi.fn();
    const read = vi.fn();
    if (kind === "empty-doi-list") {
      await act(() => result.current.handleDoiList(" ", search));
    } else {
      const invalid = new File(
        [kind === "oversize" ? new Uint8Array(5 * 1024 * 1024 + 1) : "fixture"],
        kind === "oversize" ? "large.bib" : "notes.txt",
      );
      Object.defineProperty(invalid, "text", { value: read });
      await act(() => result.current.handleFileChange(invalid));
    }

    expect(search).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(result.current.error).not.toBe("");
    expect(result.current.importStats).toEqual({ success: 1, failed: 1 });
    expect([...result.current.selectedEntryIds]).toEqual(["b"]);
    expect(result.current.parsedEntries.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(add).toHaveBeenCalledTimes(1);
    act(() => result.current.downloadReceipt());
    expect(downloadFile).toHaveBeenCalledTimes(2);
    expect(vi.mocked(downloadFile).mock.calls[1]![0]).toBe(receipt);
    await act(() => result.current.handleImport());
    expect(add).toHaveBeenCalledTimes(2);
    expect(add.mock.calls[1]![0]).toEqual([expect.objectContaining({ title: "Second" })]);
    expect(add.mock.calls[1]![1]?.ids).toEqual([prior]);
  });
});
