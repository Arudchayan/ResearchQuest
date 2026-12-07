import { describe, expect, it } from "vitest";
import {
  collectPaperUpdates, conflictingPaperFields, editPaperField, keepPaperChanges,
  type PaperEditorDraft,
} from "../../utils/paperEditorDraft";

const initial = { title: "First", authors: "Author", abstract: "Original", status: "To Read" as const };
const clean: PaperEditorDraft = { paperId: "paper", changes: {} };

describe("Paper editor field-level drafts", () => {
  it("ignores unrelated newer fields and keeps an intentionally empty abstract", () => {
    const edited = editPaperField(clean, initial, "abstract", "");
    const newer = { ...initial, status: "Read" as const, authors: "New Author" };
    expect(conflictingPaperFields(edited, newer)).toEqual([]);
    expect(collectPaperUpdates(edited, newer)).toEqual({ abstract: null });
  });
  it("omits untouched and reverted fields even after another tab saves", () => {
    const edited = editPaperField(clean, initial, "title", "New title");
    const newer = { ...initial, abstract: "New abstract" };
    expect(collectPaperUpdates(edited, newer)).toEqual({ title: "New title" });
    expect(collectPaperUpdates(editPaperField(edited, newer, "title", "First"), newer)).toEqual({});
  });
  it("detects a conflict in the same field and keeps the draft through explicit resolution", () => {
    const edited = editPaperField(clean, initial, "abstract", "Mine");
    const newer = { ...initial, abstract: "Theirs" };
    expect(conflictingPaperFields(edited, newer)).toEqual(["abstract"]);
    const kept = keepPaperChanges(edited, newer);
    expect(conflictingPaperFields(kept, newer)).toEqual([]);
    expect(collectPaperUpdates(kept, newer)).toEqual({ abstract: "Mine" });
  });
  it("does not write a field whose latest value already equals the draft", () => {
    const edited = editPaperField(clean, initial, "title", "Mine");
    expect(collectPaperUpdates(edited, { ...initial, title: "Mine" })).toEqual({});
  });
});
