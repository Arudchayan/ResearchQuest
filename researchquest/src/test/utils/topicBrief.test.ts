import { describe, expect, it } from "vitest";
import type { Note, Paper } from "../../types/database";
import { buildTopicBrief } from "../../utils/topicBrief";

const note = (id: string, title: string | undefined, markdown_body: string): Note => ({
  id, ...(title !== undefined ? { title } : {}), markdown_body, user_id: "fixture", tags: [],
  created_at: "2026-01-01", updated_at: "2026-01-01",
});

const paper = (id: string, title: string, doi?: string, source_url?: string): Paper => ({
  id, title, ...(doi !== undefined ? { doi } : {}),
  ...(source_url !== undefined ? { source_url } : {}), user_id: "fixture", authors: ["Ada Lovelace"],
  status: "Read", publication_date: "2020-01-01",
  created_at: "2026-01-01", updated_at: "2026-01-01",
});

const topic = { name: "Research", description: "Summary" };
const notes = [
  note("one", "Selected note", "selected body"),
  note("two", "Unselected note", "unselected body"),
  note("three", undefined, "private first line"),
];

describe("buildTopicBrief", () => {
  it("omits unselected note metadata and bodies and does not derive a title from an excluded body", () => {
    const markdown = buildTopicBrief(topic, notes, [], {
      noteIds: new Set(["one", "three", "stale-id"]), paperIds: new Set(), includeNoteBodies: false,
    });
    expect(markdown).toContain("### Selected note");
    expect(markdown).toContain("### Untitled note");
    expect(markdown).not.toMatch(/unselected|selected body|private first line/i);
  });

  it("does not leak a body line persisted as the title of an originally untitled note", () => {
    const derived = [note("d", "Secret first line", "Secret first line\n\nmore")];
    const without = buildTopicBrief(topic, derived, [], {
      noteIds: new Set(["d"]), paperIds: new Set(), includeNoteBodies: false,
    });
    expect(without).toContain("### Untitled note");
    expect(without).not.toMatch(/secret/i);
    const withBody = buildTopicBrief(topic, derived, [], {
      noteIds: new Set(["d"]), paperIds: new Set(), includeNoteBodies: true,
    });
    expect(withBody).toContain("### Secret first line");
  });

  it("does not double-encode percent-encoded DOI segments", () => {
    const markdown = buildTopicBrief(topic, [], [paper("p", "Encoded", "10.1002/(SICI)1097%2D4571")], {
      noteIds: new Set(), paperIds: new Set(["p"]), includeNoteBodies: false,
    });
    expect(markdown).not.toContain("%25");
    expect(markdown).toContain("<https://doi.org/10.1002/");
  });

  it("includes only the selected bodies after opt-in", () => {
    const markdown = buildTopicBrief(topic, notes, [], {
      noteIds: new Set(["one"]), paperIds: new Set(), includeNoteBodies: true,
    });
    expect(markdown).toContain("selected body");
    expect(markdown).not.toMatch(/unselected|private first line/i);
  });

  it("uses DOI or HTTP(S) source links and retains citations with no safe URL", () => {
    const markdown = buildTopicBrief(topic, [], [
      paper("doi", "DOI paper", "https://doi.org/10.48550/arXiv.1706.03762"),
      paper("arxiv", "arXiv paper", undefined, "https://arxiv.org/abs/1706.03762"),
      paper("none", "<em>No safe link</em>", undefined, "javascript:alert(1)"),
      paper("unselected", "Unselected paper"),
    ], {
      noteIds: new Set(), paperIds: new Set(["doi", "arxiv", "none"]), includeNoteBodies: false,
    });
    expect(markdown).toContain("<https://doi.org/10.48550/arxiv.1706.03762>");
    expect(markdown).toContain("<https://arxiv.org/abs/1706.03762>");
    expect(markdown).toContain("&lt;em&gt;No safe link&lt;/em&gt;");
    expect(markdown).not.toMatch(/javascript:|Unselected paper/);
  });

  it("keeps apostrophes as a valid entity after Markdown escaping", () => {
    const markdown = buildTopicBrief({ name: "Alzheimer's #1", description: "" }, [], [], {
      noteIds: new Set(), paperIds: new Set(), includeNoteBodies: false,
    });
    expect(markdown).toContain("# Alzheimer&#39;s \\#1");
    expect(markdown).not.toContain("&\\#39;");
  });
});
