import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect } from "vitest";
import { CitationDialog } from "../../components/papers/CitationDialog";
import { toast } from "sonner";
import type { Paper } from "../../types/database";

// Mock toast
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

// Mock navigator.clipboard
Object.defineProperty(navigator, "clipboard", {
  value: {
    writeText: vi.fn(),
  },
  writable: true,
  configurable: true,
});

const mockPaper: Paper = {
  id: "1",
  user_id: "user1",
  title: "Test Paper",
  authors: ["Author One", "Author Two"],
  publication_date: "2023",
  doi: "10.1000/xyz",
  status: "To Read",
  created_at: "2023-01-01",
  updated_at: "2023-01-01",
};

describe("CitationDialog", () => {
  it("renders correctly and defaults to BibTeX", () => {
    render(
      <CitationDialog
        paper={mockPaper}
        isOpen={true}
        onOpenChange={() => {}}
      />,
    );

    expect(screen.getByText("Cite Paper")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "BibTeX" })).toHaveAttribute(
      "data-state",
      "active",
    );
    expect(screen.getByText(/@article{One2023Test/)).toBeInTheDocument();
  });

  it("switches tabs and updates citation format", async () => {
    const user = userEvent.setup();
    render(
      <CitationDialog
        paper={mockPaper}
        isOpen={true}
        onOpenChange={() => {}}
      />,
    );

    // Switch to APA
    const apaTab = screen.getByRole("tab", { name: "APA" });
    await user.click(apaTab);

    expect(apaTab).toHaveAttribute("data-state", "active");
    expect(
      screen.getByText(/One, A. & Two, A. \(2023\). Test Paper./),
    ).toBeInTheDocument();

    // Switch to MLA
    const mlaTab = screen.getByRole("tab", { name: "MLA" });
    await user.click(mlaTab);

    expect(mlaTab).toHaveAttribute("data-state", "active");
    expect(
      screen.getByText(/One, Author, and Author Two "Test Paper." 2023./),
    ).toBeInTheDocument();
  });

  it("copies to clipboard", async () => {
    const user = userEvent.setup();

    // Re-mock clipboard to ensure it's a spy, as userEvent.setup might have overwritten it
    const writeTextMock = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: writeTextMock,
      },
      writable: true,
      configurable: true,
    });

    render(
      <CitationDialog
        paper={mockPaper}
        isOpen={true}
        onOpenChange={() => {}}
      />,
    );

    const copyBtn = screen.getByRole("button", { name: /Copy BibTeX/i });
    await user.click(copyBtn);

    expect(writeTextMock).toHaveBeenCalled();
  });

  const journalPaper: Paper = { ...mockPaper, title: "Cells & <Tissues>", venue: "Journal of Fixtures" };

  const openApa = async (write: ReturnType<typeof vi.fn>) => {
    const user = userEvent.setup();
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      value: { write, writeText },
      writable: true,
      configurable: true,
    });
    render(<CitationDialog paper={journalPaper} isOpen onOpenChange={() => {}} />);
    await user.click(screen.getByRole("tab", { name: "APA" }));
    await user.click(screen.getByRole("button", { name: /Copy APA/i }));
    return writeText;
  };

  it("copies italics as HTML alongside markup-free plain text", async () => {
    const items: Record<string, Blob>[] = [];
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(data: Record<string, Blob>) {
          items.push(data);
        }
      },
    );
    try {
      const writeText = await openApa(vi.fn().mockResolvedValue(undefined));
      const read = (blob: Blob) =>
        new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.readAsText(blob);
        });

      expect(screen.getByText("Journal of Fixtures").tagName).toBe("EM");
      expect(await read(items[0]!["text/html"]!)).toContain(
        "Cells &amp; &lt;Tissues&gt;. <i>Journal of Fixtures</i>.",
      );
      expect(await read(items[0]!["text/plain"]!)).toContain(
        "Cells & <Tissues>. Journal of Fixtures.",
      );
      expect(writeText).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falls back to plain text when rich copy is refused", async () => {
    vi.stubGlobal("ClipboardItem", class {});
    try {
      const writeText = await openApa(vi.fn().mockRejectedValue(new Error("denied")));
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Journal of Fixtures."));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("CitationDialog clipboard lifecycle", () => {
  function setup() {
    const pending: { resolve: () => void; reject: (error: Error) => void }[] = [];
    const writeText = vi.fn(() => new Promise<void>((resolve, reject) => pending.push({ resolve, reject })));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    const dialog = (paper = mockPaper, isOpen = true) => <CitationDialog paper={paper} isOpen={isOpen} onOpenChange={() => {}} />;
    const view = render(dialog());
    const copy = () => fireEvent.click(screen.getByRole("button", { name: "Copy citation to clipboard" }));
    const settle = async (index: number, reject = false) => {
      await act(async () => {
        if (reject) pending[index]!.reject(new Error("denied"));
        else pending[index]!.resolve();
      });
    };
    return { ...view, dialog, copy, settle, writeText };
  }

  it("shares a synchronous pending lock across both controls, then allows retry", async () => {
    const f = setup();
    f.copy();
    fireEvent.click(screen.getByRole("button", { name: "Copying…" }));
    expect(f.writeText).toHaveBeenCalledTimes(1);
    await f.settle(0);
    expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();
    f.copy();
    expect(f.writeText).toHaveBeenCalledTimes(2);
    await f.settle(1);
  });

  it.each(["format", "round-trip", "paper", "reopen"] as const)("ignores held success after %s changes", async change => {
    const f = setup();
    f.copy();
    if (change === "format" || change === "round-trip") {
      fireEvent.mouseDown(screen.getByRole("tab", { name: "APA" }), { button: 0 });
      if (change === "round-trip") fireEvent.mouseDown(screen.getByRole("tab", { name: "BibTeX" }), { button: 0 });
    } else if (change === "paper") {
      f.rerender(f.dialog({ ...mockPaper, id: "2", title: "Other Paper" }));
    } else {
      f.rerender(f.dialog(mockPaper, false));
      f.rerender(f.dialog());
    }
    await f.settle(0);
    expect(screen.queryByRole("button", { name: "Copied!" })).not.toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
    f.copy();
    await f.settle(1);
    expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();
  });

  it("suppresses an obsolete rejection but reports a current denial", async () => {
    const f = setup();
    f.copy();
    f.rerender(f.dialog(mockPaper, false));
    f.rerender(f.dialog());
    await f.settle(0, true);
    expect(toast.error).not.toHaveBeenCalled();
    f.copy();
    await f.settle(1, true);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Copy BibTeX" })).toBeInTheDocument();
  });

  it("expires only the latest success after two seconds", async () => {
    vi.useFakeTimers();
    try {
      const f = setup();
      f.copy();
      await f.settle(0);
      act(() => vi.advanceTimersByTime(1500));
      f.copy();
      await f.settle(1);
      act(() => vi.advanceTimersByTime(500));
      expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1500));
      expect(screen.getByRole("button", { name: "Copy BibTeX" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("CitationDialog obsolete rich fallback", () => {
  it.each(["format", "close", "paper", "unmount"] as const)("does not launch a new plain write after %s", async change => {
    const user = userEvent.setup();
    const paper: Paper = { ...mockPaper, venue: "Journal of Fixtures" };
    let rejectRich!: (error: Error) => void;
    const write = vi.fn(() => new Promise<void>((_, reject) => { rejectRich = reject; }));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write, writeText } });
    vi.stubGlobal("ClipboardItem", class {});
    try {
      const dialog = (p = paper, isOpen = true) => <CitationDialog paper={p} isOpen={isOpen} onOpenChange={() => {}} />;
      const view = render(dialog());
      await user.click(screen.getByRole("tab", { name: "APA" }));
      await user.click(screen.getByRole("button", { name: "Copy APA" }));
      expect(write).toHaveBeenCalledTimes(1);
      if (change === "format") await user.click(screen.getByRole("tab", { name: "BibTeX" }));
      else if (change === "close") view.rerender(dialog(paper, false));
      else if (change === "paper") view.rerender(dialog({ ...paper, id: "2" }));
      else {
        view.unmount();
        render(dialog({ ...paper, id: "2" }));
        await user.click(screen.getByRole("button", { name: "Copy BibTeX" }));
      }
      await act(async () => rejectRich(new Error("rich denied")));
      expect(writeText).toHaveBeenCalledTimes(change === "unmount" ? 1 : 0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
