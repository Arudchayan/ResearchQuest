import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect } from "vitest";
import { CitationDialog } from "../../components/papers/CitationDialog";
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
    const apaTab = screen.getByRole("tab", { name: "APA 7" });
    await user.click(apaTab);

    expect(apaTab).toHaveAttribute("data-state", "active");
    expect(
      screen.getByText(/One, A., & Two, A. \(2023\)\./),
    ).toBeInTheDocument();

    // Switch to MLA
    const mlaTab = screen.getByRole("tab", { name: "MLA 9" });
    await user.click(mlaTab);

    expect(mlaTab).toHaveAttribute("data-state", "active");
    expect(
      screen.getByText(/One, Author, and Author Two\./),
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
    await user.click(screen.getByRole("tab", { name: "APA 7" }));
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
        "Cells &amp; &lt;Tissues&gt;. <i>Journal of Fixtures</i>. https://doi.org/10.1000/xyz",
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
