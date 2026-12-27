import { describe, it, expect } from "vitest";
import {
  countWords,
  displayNoteTitle,
  persistedNoteTitle,
  PLACEHOLDER_NOTE_TITLE,
} from "../../utils/text";

describe("text utils", () => {
  describe("countWords", () => {
    it("returns 0 for empty string", () => {
      expect(countWords("")).toBe(0);
    });

    it("returns 0 for whitespace only", () => {
      expect(countWords("   ")).toBe(0);
      expect(countWords("\n\t")).toBe(0);
    });

    it("counts single word", () => {
      expect(countWords("hello")).toBe(1);
      expect(countWords("  hello  ")).toBe(1);
    });

    it("counts multiple words", () => {
      expect(countWords("hello world")).toBe(2);
      expect(countWords("hello   world")).toBe(2);
      expect(countWords("one two three")).toBe(3);
    });

    it("handles newlines and tabs", () => {
      expect(countWords("hello\nworld")).toBe(2);
      expect(countWords("hello\tworld")).toBe(2);
      expect(countWords("one\ntwo\tthree")).toBe(3);
    });

    it("handles markdown syntax", () => {
      expect(countWords("# Heading")).toBe(2);
      expect(countWords("**bold** text")).toBe(2);
      expect(countWords("- list item")).toBe(3);
    });
  });

  describe("displayNoteTitle", () => {
    it("prefers an explicit title", () => {
      expect(
        displayNoteTitle({
          title: "Demo research synthesis",
          markdown_body: "First line in the body",
        }),
      ).toBe("Demo research synthesis");
    });

    it("derives from markdown when title is empty or Untitled Note", () => {
      expect(
        displayNoteTitle({
          title: "",
          markdown_body: "Synthesis: agentic literature review",
        }),
      ).toBe("Synthesis: agentic literature review");
      expect(
        displayNoteTitle({
          title: "Untitled Note",
          markdown_body: "# Capture quickly\n\nBody",
        }),
      ).toBe("Capture quickly");
    });
  });

  describe("persistedNoteTitle", () => {
    it("stores an explicit title", () => {
      expect(persistedNoteTitle("Demo research synthesis", "body")).toBe(
        "Demo research synthesis",
      );
    });

    it("stores a derived title from markdown when the field is empty", () => {
      expect(
        persistedNoteTitle("", "# Demo research synthesis\n\nBody"),
      ).toBe("Demo research synthesis");
    });

    it("never writes the placeholder string as a real title", () => {
      expect(persistedNoteTitle("", "")).toBe("");
      expect(persistedNoteTitle(PLACEHOLDER_NOTE_TITLE, "")).toBe("");
      expect(persistedNoteTitle("  Untitled Note  ", "   ")).toBe("");
    });
  });
});
