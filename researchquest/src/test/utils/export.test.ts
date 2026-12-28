// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import {
  downloadBackup,
  convertPapersToMarkdown,
  convertPapersToCSV,
  convertPapersToJSON,
  convertNotesToCSV,
  convertNotesToJSON,
  convertNotesToMarkdown,
  convertIdeasToMarkdown,
  convertIdeasToCSV,
} from "../../utils/export";
import { convertPapersToBibTeX, generateBibTeX } from "../../utils/bibtexWriter";
import type { Paper, Note } from "../../types/database";

const mockPapers: Paper[] = [
  {
    id: "1",
    user_id: "user1",
    title: 'Test Paper "With Quotes"',
    authors: ["Author One", "Author Two"],
    publication_date: "2023-01-01",
    doi: "10.1000/1",
    source_url: "http://example.com",
    abstract: "This is a test abstract, with commas.",
    status: "To Read",
    created_at: "2023-01-01T00:00:00Z",
    updated_at: "2023-01-01T00:00:00Z",
  },
  {
    id: "2",
    user_id: "user1",
    title: "Another Paper",
    authors: [],
    publication_date: undefined,
    doi: undefined,
    source_url: undefined,
    abstract: undefined,
    status: "Reading",
    created_at: "2023-02-01T00:00:00Z",
    updated_at: "2023-02-01T00:00:00Z",
  },
];

const mockNotes: Note[] = [
  {
    id: "n1",
    user_id: "user1",
    title: "My First Note",
    markdown_body: "# Heading\nThis is a body.",
    tags: ["research", "important"],
    created_at: "2023-01-01T10:00:00Z",
    updated_at: "2023-01-01T10:00:00Z",
    linked_entity_ids: [],
  },
  {
    id: "n2",
    user_id: "user1",
    title: "", // Untitled
    markdown_body: 'Just a quick thought with "quotes" and, commas.',
    tags: [],
    created_at: "2023-01-02T10:00:00Z",
    updated_at: "2023-01-02T10:00:00Z",
    linked_entity_ids: [],
  },
];

describe("Export Utils", () => {
  describe("Papers", () => {
    it("converts papers to Markdown correctly", () => {
      const md = convertPapersToMarkdown(mockPapers);
      expect(md).toContain('# Test Paper "With Quotes"');
      expect(md).toContain("*Added:");
      expect(md).toContain("Status: To Read");
      expect(md).toContain("Authors: Author One, Author Two");
      expect(md).toContain("Publication Date: 2023-01-01");
      expect(md).toContain("DOI: 10.1000/1");
      expect(md).toContain("Source URL: http://example.com");
      expect(md).toContain("This is a test abstract, with commas.");

      expect(md).toContain("\n\n---\n\n");

      expect(md).toContain("# Another Paper");
      expect(md).toContain("Status: Reading");
      // Since it's a negative assertion against the entire string, it will fail
      // if "Authors: " appears ANYWHERE in the string (e.g. from the first paper).
      // Let's assert that the second paper's section doesn't contain these.
      const secondPaperMd = md.split("\n\n---\n\n")[1];
      expect(secondPaperMd).not.toContain("Authors: ");
      expect(secondPaperMd).not.toContain("Publication Date: ");
      expect(secondPaperMd).not.toContain("DOI: ");
      expect(secondPaperMd).not.toContain("Source URL: ");
      expect(secondPaperMd).toContain("Abstract: not available");
      expect(secondPaperMd).not.toContain("No abstract provided.");
    });

    it("converts papers to CSV correctly", () => {
      const csv = convertPapersToCSV(mockPapers);
      const lines = csv.split("\n");
      expect(lines.length).toBe(3); // Header + 2 rows

      // Check header
      expect(lines[0]).toBe(
        "Title,Authors,Publication Year,DOI,Source URL,Abstract,Created At,Venue,Publisher,Type,Volume,Issue,Pages,Citation Key,Access Links,Abstract Status",
      );

      // Check first row (escaping)
      const row1 = lines[1];
      expect(row1).toContain('"Test Paper ""With Quotes"""');
      // "Author One; Author Two" does not contain special chars, so it won't be quoted
      expect(row1).toContain("Author One; Author Two");
      expect(row1).toContain('"This is a test abstract, with commas."');
      expect(row1).toContain("2023"); // Year extracted

      // Check second row (empty fields)
      const row2 = lines[2];
      expect(row2).toContain("Another Paper");
      expect(row2).toMatch(/^Another Paper,,,,,,2023-02-01/);
    });

    it("converts papers to JSON correctly", () => {
      const json = convertPapersToJSON(mockPapers);
      const parsed = JSON.parse(json);
      expect(parsed).toHaveLength(2);
      expect(parsed[0].title).toBe('Test Paper "With Quotes"');
      expect(parsed[1].status).toBe("Reading");
    });

    it("converts papers to BibTeX correctly", () => {
      const bibtex = convertPapersToBibTeX(mockPapers);
      // Check first paper
      expect(bibtex).toContain("@article{One2023Test");

      expect(bibtex).toContain('title = {Test Paper "With Quotes"}');
      expect(bibtex).toContain("author = {One, Author and Two, Author}");
      expect(bibtex).toContain("year = {2023}");

      // Check second paper
      expect(bibtex).toContain("@article{anonndAnother");
    });

    it("dedups bulk BibTeX keys with a shared set (base, base-a, base-b)", () => {
      const mk = (id: string, title: string): Paper => ({
        id,
        user_id: "user1",
        title,
        authors: ["John Doe"],
        publication_date: "2023-01-01",
        status: "To Read",
        created_at: "2023-01-01T00:00:00Z",
        updated_at: "2023-01-01T00:00:00Z",
      });
      const bulk = convertPapersToBibTeX([
        mk("a", "Same Title"),
        mk("b", "Same Topic"),
        mk("c", "Same Theory"),
      ]);
      expect(bulk).toContain("@article{Doe2023Same,");
      expect(bulk).toContain("@article{Doe2023Same-a,");
      expect(bulk).toContain("@article{Doe2023Same-b,");
      // Hyphenated letters, deliberately distinct from the import -2 scheme.
      expect(bulk).not.toContain("Doe2023Same-2");
    });

    it("does not leak the shared key set into single-paper calls", () => {
      const mk = (id: string): Paper => ({
        id,
        user_id: "user1",
        title: "Same Title",
        authors: ["John Doe"],
        publication_date: "2023-01-01",
        status: "To Read",
        created_at: "2023-01-01T00:00:00Z",
        updated_at: "2023-01-01T00:00:00Z",
      });
      // Bulk call dedups...
      const bulk = convertPapersToBibTeX([mk("a"), mk("b")]);
      expect(bulk).toContain("@article{Doe2023Same-a,");
      // ...but a fresh single-paper call still gets the base key.
      expect(generateBibTeX(mk("c"))).toContain("@article{Doe2023Same,");
    });

    it("escapes CSV injection characters correctly", () => {
      const maliciousPapers: Paper[] = [
        {
          ...mockPapers[0],
          id: "bad1",
          title: "=1+1", // Formula injection
          authors: ["@evil"], // Another trigger
          abstract: "-cmd /c calc", // Command execution trigger
          doi: "+1234567890", // Plus trigger
        },
      ];

      const csv = convertPapersToCSV(maliciousPapers);
      const lines = csv.split("\n");
      const row = lines[1];

      // Expect single quote prepended to prevent execution
      // Note: If quotes are added by escapeCSV due to other chars, the single quote should be INSIDE the double quotes?
      // Or outside? Usually inside. E.g. "'=1+1".

      // However, our implementation will prepend ' to the string BEFORE wrapping in quotes if needed.
      // Since these strings don't have commas/quotes, they might not be wrapped in double quotes unless we force it.
      // Let's see what the implementation does.
      // If input is "=1+1", output should be "'=1+1" (if not quoted) or "\"'=1+1\"" (if quoted).

      // We expect the raw cell value in CSV to start with '.
      // In CSV format:
      // =1+1  -> ,=1+1,  (vulnerable)
      // '=1+1 -> ,'=1+1, (safe, shows ' in cell)

      const parts = row.split(",");
      // Title is first column
      expect(parts[0]).toBe("'=1+1");
      // Authors is second column
      expect(parts[1]).toBe("'@evil");
      // DOI is 4th column (index 3). 3rd is Year.
      expect(parts[3]).toBe("'+1234567890");
      // Abstract is 6th column (index 5)
      expect(parts[5]).toBe("'-cmd /c calc");
    });

    it("escapes CSV injection characters correctly, even with leading whitespace", () => {
      const maliciousPapers: Paper[] = [
        {
          ...mockPapers[0],
          id: "bad2",
          title: "   =1+1", // Leading spaces
          authors: ["\t@evil"], // Leading tab
          doi: "+cmd",
        },
      ];

      const csv = convertPapersToCSV(maliciousPapers);
      const lines = csv.split("\n");
      const row = lines[1];

      const parts = row.split(",");
      // Title is first column
      expect(parts[0]).toBe("'   =1+1");
      // Authors is second column
      expect(parts[1]).toBe("'\t@evil");
    });

    it("escapes DDE injection triggers like Tab and Carriage Return", () => {
      const maliciousPapers: Paper[] = [
        {
          ...mockPapers[0],
          id: "bad-dde",
          title: "\tcmd /c calc", // Tab trigger
          authors: ["\rshutdown -s"], // CR trigger
        },
      ];

      const csv = convertPapersToCSV(maliciousPapers);
      const lines = csv.split("\n");
      const row = lines[1];

      const parts = row.split(",");

      // Title starts with \t, should be escaped
      expect(parts[0]).toBe("'\tcmd /c calc");

      // Authors starts with \r, should be escaped
      expect(parts[1]).toBe("'\rshutdown -s");
    });
  });

  describe("Notes", () => {
    it("converts notes to CSV correctly", () => {
      const csv = convertNotesToCSV(mockNotes);

      // Check header
      expect(csv).toContain("Title,Markdown Body,Tags,Created At,Updated At");

      // Check content presence
      expect(csv).toContain("My First Note");
      // The embedded newline means simple line splitting is insufficient, but the content should be there
      expect(csv).toContain('"# Heading\nThis is a body."');
      expect(csv).toContain("research; important");

      // Check second note
      expect(csv).toContain('Just a quick thought with ""quotes"" and'); // Quotes escaped
    });

    it("converts notes to JSON correctly", () => {
      const json = convertNotesToJSON(mockNotes);
      const parsed = JSON.parse(json);
      expect(parsed).toHaveLength(2);
      expect(parsed[0].title).toBe("My First Note");
      expect(parsed[1].markdown_body).toContain("Just a quick thought");
    });

    it("converts notes to Markdown correctly", () => {
      const md = convertNotesToMarkdown(mockNotes);

      expect(md).toContain("# My First Note");
      expect(md).toContain("*Created:");
      expect(md).toContain("Tags: research, important");
      expect(md).toContain("# Heading\nThis is a body.");

      // Separator
      expect(md).toContain("\n\n---\n\n");

      // Second note
      expect(md).toContain("# Just a quick thought"); // Derived title from content
      expect(md).toContain("Just a quick thought");
    });
  });
});

it("downloads only the backup collections even if a caller includes API key fields", async () => {
  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:backup");
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    const data = {
      user: null, notes: mockNotes, ideas: [], topics: [], papers: [], tasks: [],
      topicNotes: [], topicPapers: [], topicIdeas: [], topicQuests: [],
      api_keys: [{ key_hash: "synthetic-hash", secret: "synthetic-raw-key" }],
    };
    await downloadBackup(data);
    const json = await (createObjectURL.mock.calls[0][0] as Blob).text();
    expect(JSON.parse(json).notes).toEqual(mockNotes);
    expect(JSON.parse(json).topicQuests).toEqual([]);
    expect(json).not.toMatch(/api_keys|synthetic-hash|synthetic-raw-key/);
  } finally {
    createObjectURL.mockRestore();
    click.mockRestore();
  }
});

describe("idea brief export with evaluation criteria", () => {
  const idea = {
    id: "i1",
    user_id: "u",
    title: "Criteria idea",
    description: "A hypothesis",
    stage: "Developing" as const,
    success_criteria: "AUC above 0.9",
    falsification_criteria: "No gain over baseline",
    next_review_date: "2026-05-01",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
  };

  it("adds distinct success and falsification sections to the markdown brief", () => {
    const md = convertIdeasToMarkdown([idea]);
    expect(md).toContain("## Success criterion\n\nAUC above 0.9");
    expect(md).toContain("## Falsification criterion\n\nNo gain over baseline");
    expect(convertIdeasToMarkdown([{ ...idea, success_criteria: null, falsification_criteria: undefined }])).not.toContain(
      "criterion",
    );
  });

  it("exports each source with its stance, place, quotation and reason", () => {
    const judged = {
      ...idea, linked_paper_ids: ["p1", "p2"], linked_note_ids: ["n1"],
      evidence_annotations: {
        p1: { stance: "supports" as const, locator: "p. 4", quote: "It works.", rationale: "Same\nsetting" },
        p2: { stance: "challenges" as const },
      },
    };
    const nameOf = ({ id }: { id: string }) => ({ p1: "First (Yao 2022)", p2: "Second (Li 2023)" })[id] ?? "My note";
    const md = convertIdeasToMarkdown([judged], nameOf);
    expect(md).toContain("## Supports\n\n- First (Yao 2022), p. 4: “It works.” Same setting\n\n## Challenges\n\n- Second (Li 2023)\n\n## Not yet judged\n\n- My note");
    const [header, row] = convertIdeasToCSV([judged], nameOf).split("\n");
    expect(header).toContain("Next Review Date,Supports,Challenges,Not yet judged,Archived At");
    expect(row).toContain('"First (Yao 2022), p. 4: “It works.” Same setting",Second (Li 2023),My note');
    expect(convertIdeasToMarkdown([idea], nameOf)).not.toContain("## Supports");
  });

  it("exports the criteria and review date as CSV columns", () => {
    const [header, row] = convertIdeasToCSV([idea]).split("\n");
    expect(header).toContain("Success Criterion,Falsification Criterion,Next Review Date");
    expect(row).toContain("AUC above 0.9,No gain over baseline,2026-05-01");
  });
});

it("reports totals that agree with the sections written to the file", async () => {
  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:backup");
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    const link = (id: string) => ({ id, user_id: "u", topic_id: "t" });
    const health = await downloadBackup({
      user: null, notes: mockNotes, papers: [], ideas: [], tasks: [], topics: [],
      topicNotes: ["a", "b", "c", "d"].map((id) => ({ ...link(id), note_id: id })),
      topicPapers: ["e", "f"].map((id) => ({ ...link(id), paper_id: id })),
      topicIdeas: [{ ...link("g"), idea_id: "g" }],
    });
    const file = JSON.parse(await (createObjectURL.mock.calls[0]![0] as Blob).text());
    expect(health.totals).toMatchObject({ records: 2, connections: 7 });
    expect(file.notes).toHaveLength(2);
    expect(file.topicNotes.length + file.topicPapers.length + file.topicIdeas.length).toBe(7);
  } finally {
    createObjectURL.mockRestore();
    click.mockRestore();
  }
});
