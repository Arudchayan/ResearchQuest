import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useBibTeXImport } from "../../hooks/useBibTeXImport";
import { usePapers } from "../../hooks/usePapers";
import { useAppStore } from "../../store/appStore";
import { classifyImportRows } from "../../utils/importPreflight";
import { parseBibTeX } from "../../utils/bibtexParser";
import { parseRIS } from "../../utils/risParser";
import { findLikelyDuplicate } from "../../utils/paperUtils";
import { downloadFile } from "../../utils/export";
import { mockSupabaseClient, mockPaper } from "../mocks/supabase";
import type { Paper } from "../../types/database";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), warning: vi.fn() },
}));
vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(null),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: { CREATE_PAPER: 10 },
}));
vi.mock("../../utils/export", () => ({ downloadFile: vi.fn() }));

const saved: Paper = {
  ...mockPaper,
  id: "kept",
  title: "Attention Is All You Need",
  authors: ["Ashish Vaswani"],
  doi: undefined,
  publication_date: "2017-06-12",
};
const existingDoi: Paper = { ...mockPaper, id: "has-doi", doi: "10.1234/old" };

function file(name: string, content: string): File {
  const made = new File([content], name);
  Object.defineProperty(made, "text", { value: async () => content });
  return made;
}

const MIXED = `
@article{old, title={Old work}, doi={https://doi.org/10.1234/OLD}}
@article{untitled, year={2020}}
@article{fresh, title={Fresh work}, author={Ada Byron}, year={2021}}
@article{twin, title={Attention is all you need.}, author={Vaswani, Ashish}, year={2017}}
`;

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ papers: [existingDoi, saved] });
});
afterEach(() => useAppStore.setState({ papers: [] }));

describe("likely duplicates", () => {
  const twin = { title: "attention is ALL you need", authors: ["Vaswani, Ashish"], publication_date: "2017" };

  it("needs title, first author and year to agree", () => {
    expect(findLikelyDuplicate(twin, [saved])).toBe(saved);
    expect(findLikelyDuplicate({ ...twin, authors: ["Grace Hopper"] }, [saved])).toBeUndefined();
    expect(findLikelyDuplicate({ ...twin, publication_date: "2018" }, [saved])).toBeUndefined();
    expect(findLikelyDuplicate({ ...twin, publication_date: undefined }, [saved])).toBeUndefined();
  });

  it("treats two different DOIs as two works", () => {
    expect(findLikelyDuplicate({ ...twin, doi: "10.1/a" }, [{ ...saved, doi: "10.1/b" }])).toBeUndefined();
  });
});

describe("preflight", () => {
  it("classifies each entry and selects only the new work", async () => {
    const { result } = renderHook(() => useBibTeXImport(vi.fn()));
    await act(() => result.current.handleFileChange(file("a.bib", MIXED)));

    expect(result.current.rows.map((row) => row.status)).toEqual([
      "existing", "incomplete", "new", "possible",
    ]);
    expect([...result.current.selectedEntryIds]).toEqual(["fresh"]);
  });

  it("flags a DOI repeated inside the file and drafts that cannot be saved", () => {
    const rows = classifyImportRows(
      parseBibTeX(`
        @article{a, title={One}, doi={10.1234/x}}
        @article{b, title={One again}, doi={10.1234/X}}
        @article{c, title={Bad DOI}, doi={nonsense}}
        @article{d, title={${"Long ".repeat(60)}}}
      `).entries,
      [],
    );
    // A DOI that is none does not keep the rest of the entry out.
    expect(rows.map((row) => row.status)).toEqual(["new", "repeat", "new", "incomplete"]);
    expect(rows[2]!.entry.notes).toEqual(["“nonsense” is not a DOI and is left out."]);
  });
});

describe("receipt", () => {
  it("lists every entry once with its final disposition and nothing else", async () => {
    const onAddBatch = vi.fn().mockImplementation(async (_drafts, options) => {
      options.onRow(0, { outcome: "imported", paperId: "new-id" });
      return [];
    });
    const { result } = renderHook(() => useBibTeXImport(vi.fn(), onAddBatch));
    await act(() => result.current.handleFileChange(file("a.bib", MIXED)));
    await act(async () => { await result.current.handleImport(); });
    act(() => result.current.downloadReceipt());

    const [content] = vi.mocked(downloadFile).mock.calls[0]!;
    expect(JSON.parse(content as string)).toEqual({
      entries: [
        { sourceKey: "old", title: "Old work", disposition: "already-in-library", paperId: "has-doi" },
        { sourceKey: "untitled", title: "", disposition: "incomplete", detail: "Missing title" },
        { sourceKey: "fresh", title: "Fresh work", disposition: "imported", paperId: "new-id" },
        {
          sourceKey: "twin",
          title: "Attention is all you need.",
          disposition: "possible-duplicate",
          possibleMatchId: "kept",
        },
      ],
    });
  });
});

describe("retry", () => {
  const THREE = `
@article{one, title={First}}
@article{two, title={Second}}
@article{three, title={Third}}
`;

  /** A papers table that refuses "Second" while `broken`, one bad row failing its whole batch. */
  function papersTable() {
    const table = { rows: [] as Paper[], broken: true };
    let wanted: string[] = [];
    const builder: Record<string, unknown> = {};
    builder.select = vi.fn(() => builder);
    builder.eq = vi.fn(() => builder);
    builder.in = vi.fn((column: string, values: string[]) => {
      wanted = column === "id" ? values : [];
      return Promise.resolve({ data: table.rows.filter((row) => wanted.includes(row.id)), error: null });
    });
    builder.insert = vi.fn((payload: Paper | Paper[]) => {
      const drafts = [payload].flat();
      const rejected = table.broken && drafts.some((draft) => draft.title === "Second");
      if (!rejected) table.rows.push(...drafts.map((draft) => ({ ...mockPaper, ...draft })));
      const answer = rejected
        ? { data: null, error: { code: "23514", message: "check violation" } }
        : { data: drafts, error: null };
      return {
        select: () =>
          Object.assign(Promise.resolve(answer), {
            single: () => Promise.resolve({ ...answer, data: answer.data?.[0] ?? null }),
          }),
      };
    });
    mockSupabaseClient.from.mockImplementation(() => builder as never);
    return table;
  }

  it("saves the others, then adds only the failed row, once", async () => {
    useAppStore.setState({ papers: [] });
    const table = papersTable();
    const { result } = renderHook(() => {
      const { createPapers } = usePapers("test-user-id");
      return useBibTeXImport(vi.fn(), createPapers);
    });
    await act(() => result.current.handleFileChange(file("a.bib", THREE)));
    await act(async () => { await result.current.handleImport(); });

    expect(table.rows.map((row) => row.title)).toEqual(["First", "Third"]);
    expect(result.current.importStats).toEqual({ success: 2, failed: 1 });
    expect([...result.current.selectedEntryIds]).toEqual(["two"]);

    table.broken = false;
    await act(async () => { await result.current.handleImport(); });

    expect(table.rows.map((row) => row.title)).toEqual(["First", "Third", "Second"]);
    expect(result.current.importStats).toEqual({ success: 1, failed: 0 });
  });
});

describe("RIS", () => {
  const RIS = [
    "TY  - JOUR",
    "TI  - Über die Gründe",
    "AU  - Müller, Jürgen",
    "AU  - Doe, Jane",
    "PY  - 2021/03/05/",
    "JO  - Fixture Journal",
    "AB  - First line",
    "continued here",
    "ER  - ",
    "",
    "TY  - CONF",
    "T1  - Known work",
    "DO  - 10.1234/OLD",
    "ER  -",
  ].join("\r\n");

  it("maps records onto the shared entry shape", () => {
    expect(parseRIS(`\uFEFF${RIS}`).entries).toEqual([
      {
        id: "record-1",
        draft: {
          title: "Über die Gründe",
          authors: ["Jürgen Müller", "Jane Doe"],
          publication_date: "2021-03-05",
          venue: "Fixture Journal",
          abstract: "First line continued here",
          work_type: "journal-article",
          captured_from: "ris",
        },
      },
      { id: "record-2", draft: expect.objectContaining({ title: "Known work", doi: "10.1234/old" }) },
    ]);
  });

  it("saves the unique work and identifies the existing DOI", async () => {
    const onAddBatch = vi.fn().mockImplementation(async (_drafts, options) => {
      options.onRow(0, { outcome: "imported", paperId: "p" });
      return [];
    });
    const { result } = renderHook(() => useBibTeXImport(vi.fn(), onAddBatch));
    await act(() => result.current.handleFileChange(file("library.ris", RIS)));
    expect(result.current.rows.map((row) => row.status)).toEqual(["new", "existing"]);
    await act(async () => { await result.current.handleImport(); });
    expect(onAddBatch.mock.calls[0]![0]).toEqual([
      expect.objectContaining({ title: "Über die Gründe", authors: ["Jürgen Müller", "Jane Doe"] }),
    ]);
  });
});
