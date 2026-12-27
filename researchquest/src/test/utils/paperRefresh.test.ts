import { describe, it, expect } from "vitest";
import { buildPaperRefreshChanges } from "../../utils/paperRefresh";
import type { CrossrefPaper, Paper } from "../../types/database";

const paper: Paper = {
  id: "p1",
  user_id: "u1",
  title: "My corrected title",
  authors: ["Ada Lovelace"],
  status: "Reading",
  doi: "10.1000/x",
  abstract: "Curated abstract",
  publication_date: "2020-05-22",
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};

const provider: CrossrefPaper = {
  doi: "10.1000/x",
  title: "Provider title",
  authors: ["Ada Lovelace"],
  abstract: "Curated abstract",
  publicationDate: 2020,
  sourceUrl: "https://doi.org/10.1000/x",
  containerTitle: "Journal of Examples",
  publisher: "",
  type: "journal-article",
};

describe("buildPaperRefreshChanges", () => {
  it("lists only provider fields that differ, with replacements unselected", () => {
    const changes = buildPaperRefreshChanges(paper, provider);
    expect(changes.map((c) => c.field)).toEqual(["title", "venue", "work_type", "source_url"]);
    const byField = Object.fromEntries(changes.map((c) => [c.field, c]));
    expect(byField.title).toMatchObject({
      current: "My corrected title",
      incoming: "Provider title",
      defaultSelected: false,
    });
    expect(byField.venue).toMatchObject({ current: "", defaultSelected: true });
    expect(byField.venue!.patch).toEqual({ venue: "Journal of Examples" });
    expect(byField.work_type!.patch).toEqual({ work_type: "journal-article" });
  });

  it("never offers to blank a saved value with an empty provider field", () => {
    const fields = buildPaperRefreshChanges(
      { ...paper, publisher: "Kept Press" },
      { ...provider, publisher: "", abstract: "", authors: [] },
    ).map((c) => c.field);
    expect(fields).not.toContain("publisher");
    expect(fields).not.toContain("abstract");
    expect(fields).not.toContain("authors");
  });

  it("compares years, not full dates, and ignores an Untitled placeholder", () => {
    const same = buildPaperRefreshChanges(paper, { ...provider, title: "Untitled" }).map((c) => c.field);
    expect(same).not.toContain("publication_date");
    expect(same).not.toContain("title");
    const newer = buildPaperRefreshChanges(paper, { ...provider, publicationDate: 2021 });
    expect(newer.find((c) => c.field === "publication_date")?.patch).toEqual({
      publication_date: "2021",
    });
  });

  it("is empty when the record already matches", () => {
    expect(
      buildPaperRefreshChanges(
        { ...paper, title: provider.title, venue: provider.containerTitle, work_type: "journal-article", source_url: provider.sourceUrl },
        { ...provider, publisher: "" },
      ),
    ).toEqual([]);
  });
});

describe("refreshing a published paper from its preprint DOI", () => {
  const published: Paper = {
    id: "p", user_id: "u", title: "T", authors: [], status: "Read",
    venue: "NeurIPS 2020", work_type: "proceedings-article",
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  };
  const preprint: CrossrefPaper = {
    doi: "10.48550/arXiv.2005.11401", title: "T", authors: [], abstract: "", url: "",
    containerTitle: "arXiv", publisher: "arXiv", type: "preprint",
  };
  const ticked = (paper: Paper) =>
    buildPaperRefreshChanges(paper, preprint).filter((c) => c.defaultSelected).map((c) => c.field);

  it("offers venue, type and publisher but ticks none of them", () => {
    expect(buildPaperRefreshChanges(published, preprint).map((c) => c.field))
      .toEqual(["venue", "publisher", "work_type"]);
    expect(ticked(published)).toEqual([]);
    expect(ticked({ ...published, venue: "" })).toEqual([]);
  });

  it("still fills a record that has nothing about publication", () => {
    expect(ticked({ ...published, venue: "", work_type: "" })).toEqual(["venue", "publisher", "work_type"]);
  });
});
