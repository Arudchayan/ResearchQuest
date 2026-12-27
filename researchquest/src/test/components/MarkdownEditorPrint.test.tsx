import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { MarkdownEditor } from "../../components/editor/MarkdownEditor";
import { chooseFromMenu } from "../mocks/menu";

// Mock dependencies
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../store/appStore", () => {
  const fn = vi.fn();
  (fn as any).getState = vi.fn().mockReturnValue({
    topics: [],
    notes: [],
    papers: [],
    ideas: [],
  });
  return {
    useAppStore: fn,
  };
});

vi.mock("zustand/react/shallow", () => ({
  useShallow: (fn: any) => fn,
}));

// Mock Supabase
vi.mock("../../lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: vi
        .fn()
        .mockResolvedValue({ data: { user: { id: "test-user" } } }),
    },
    from: () => {
      const queryBuilder = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        single: vi.fn().mockResolvedValue({ data: {}, error: null }),
        update: vi.fn().mockReturnThis(),
        then: (resolve: any) => resolve({ data: [], error: null }),
      };
      return queryBuilder;
    },
  },
}));

// Mock CodeMirror to avoid rendering issues in JSDOM
vi.mock("@uiw/react-codemirror", () => ({
  default: ({ value, onChange, ...props }: any) => {
    // Remove complex props that cause warnings on textarea
    const { basicSetup, onCreateEditor, extensions, theme, ...validProps } = props;
    return (
      <textarea
        data-testid="codemirror-mock"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...validProps}
      />
    );
  },
}));

// Mock the lazy-loaded EditorContent so it renders synchronously in JSDOM
vi.mock("../../components/editor/sub-components/EditorContent", () => ({
  default: ({ content, setContent }: any) => (
    <div>
      <textarea
        data-testid="codemirror-mock"
        value={content}
        onChange={(e) => setContent(e.target.value)}
      />
    </div>
  ),
}));

// Mock Gamification
vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn(),
  XP_REWARDS: {},
}));

// Mock text utils
vi.mock("../../utils/text", () => ({
  countWords: () => 10,
  estimateReadingTime: () => "1 min",
  deriveTitleFromMarkdown: (body: string) => body.split("\n")[0] || "Untitled Note",
  isPlaceholderNoteTitle: (title?: string | null) =>
    !title?.trim() || title.trim() === "Untitled Note",
  displayNoteTitle: (note: { title?: string | null }) =>
    note.title?.trim() || "Untitled Note",
  persistedNoteTitle: (title?: string | null, body?: string) =>
    title?.trim() && title.trim() !== "Untitled Note"
      ? title.trim()
      : (body ?? "").split("\n")[0] || "",
  PLACEHOLDER_NOTE_TITLE: "Untitled Note",
}));

describe("MarkdownEditor print and rich-text copy", () => {
  const mockPrint = vi.fn();
  const mockOpen = vi.fn();
  const writeText = vi.fn().mockResolvedValue(undefined);
  let printDoc: Document;

  const mockNote = {
    id: "note-1",
    title: "Test <b>Note</b> Title",
    markdown_body: "# Heading\n\nSome **bold** text.",
    tags: [],
    user_id: "test-user",
    created_at: "2023-01-01",
    updated_at: "2023-01-01",
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    printDoc = document.implementation.createHTMLDocument("");
    printDoc.write = (markup: string) => {
      printDoc.documentElement.innerHTML = new DOMParser().parseFromString(markup, "text/html").documentElement.innerHTML;
    };
    let onLoad = () => {};
    printDoc.close = () => onLoad();
    mockOpen.mockReturnValue({
      document: printDoc,
      print: mockPrint,
      focus: vi.fn(),
      close: vi.fn(),
      addEventListener: (type: string, listener: () => void) => {
        if (type === "load") onLoad = listener;
      },
    });
    global.window.open = mockOpen;
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    const { useAppStore } = await import("../../store/appStore");
    const mockState = {
      selectedNote: mockNote,
      setSelectedNote: vi.fn(),
      effectiveTheme: "light",
      topics: [],
      setTopics: vi.fn(),
      setTopicsLoading: vi.fn(),
      upsertTopic: vi.fn(),
      removeTopic: vi.fn(),
      setSelectedTopic: vi.fn(),
      user: { id: "test-user" },
    };
    (useAppStore as any).mockImplementation((selector: any) => {
      if (selector && typeof selector === "function") {
        return selector(mockState);
      }
      return mockState;
    });
    (useAppStore as any).getState = () => mockState;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function typeThen(buttonName: string) {
    render(<MarkdownEditor />);
    await screen.findByDisplayValue(mockNote.title);
    fireEvent.change(await screen.findByTestId("codemirror-mock"), {
      target: { value: "## Latest section\n\nLatest **text** ünï 🧪\n\na < b & \"c\"\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1))" },
    });
    chooseFromMenu("More", "Copy or export", buttonName);
  }

  it("prints the current text and title without scripts or controls", async () => {
    await typeThen("Print note");

    expect(mockOpen).toHaveBeenCalledWith("", "_blank");
    expect(mockPrint).toHaveBeenCalledTimes(1);
    expect(printDoc.title).toBe(mockNote.title);
    expect(printDoc.getElementById("print-title")?.textContent).toBe(mockNote.title);
    const printed = printDoc.getElementById("print-content");
    expect(printed?.querySelector("strong")?.textContent).toBe("text");
    // Section anchors come through; the preview's "copy link" button does not.
    expect(printed?.querySelector("h2")?.id).toBe("user-content-latest-section");
    expect(printed?.querySelector("svg")).toBeNull();
    expect(printed?.textContent).toContain("ünï 🧪");
    expect(printed?.textContent).toContain('a < b & "c"');
    expect(printDoc.querySelector("script, button, img, b")).toBeNull();
    expect(printed?.innerHTML).not.toContain("javascript:");
  });

  it("offers the Markdown export when the browser blocks the print window", async () => {
    mockOpen.mockReturnValue(null);
    await typeThen("Print note");

    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("blocked the print window"),
      { action: expect.objectContaining({ label: "Export Markdown" }) },
    );
  });

  it("copies the current text as plain text when HTML clipboard support is absent", async () => {
    await typeThen("Copy rich text");

    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0]?.[0]).toContain("Latest section\nLatest text ünï 🧪");
  });
});
