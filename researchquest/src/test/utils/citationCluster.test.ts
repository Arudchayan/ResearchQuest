import { describe, expect, it } from "vitest";
import { clusterLinks, formatCitationCluster, planClusterEdit } from "../../utils/citationCluster";
import type { Paper } from "../../types/database";

const paper = (id: string, author: string, date: string, url?: string) => ({
  id, title: id, authors: [author], publication_date: date, source_url: url,
}) as Paper;
const a = { ...paper("a", "Smith, John", "2023", "https://example.com/a"), authors: ["Smith, John", "Doe, Jane"], doi: "10.1000/a" };
const b = paper("b", "Turing, Alan", "1950", "https://example.com/b");

describe("citation clusters", () => {
  it("formats one parenthetical group, each source linked, in selection order", () => {
    expect(formatCitationCluster([b, a, b])).toBe("([Turing, 1950](https://example.com/b); [Smith et al., 2023](https://doi.org/10.1000/a))");
  });
  it("uses plain labels for missing or unsafe links", () => {
    expect(formatCitationCluster([paper("c", "", "", "javascript:alert(1)"), paper("d", "Miller, Jane", "")])).toBe("(Anonymous, n.d.; Miller, n.d.)");
    expect(formatCitationCluster([])).toBe("");
  });
  it("preserves existing associations and appends each confirmed ID once", () => {
    expect(clusterLinks(["idea-keep", "b"], [b, a, a])).toEqual(["idea-keep", "b", "a"]);
    expect(clusterLinks(["existing", "existing"], [a])).toEqual(["existing", "existing", "a"]);
  });
  it("keeps selected text by default, replacing only on explicit choice", () => {
    expect(planClusterEdit("claim here", 0, 5, "(A; B)", false, 100)).toEqual({ from: 5, to: 5, insert: " (A; B)" });
    expect(planClusterEdit("claim here", 0, 5, "(A; B)", true, 100)).toEqual({ from: 0, to: 5, insert: "(A; B)" });
  });
  it("keeps markdown block prefixes intact", () => {
    expect(planClusterEdit("## Heading", 0, 0, "(A; B)", false, 100)).toEqual({ from: 0, to: 0, insert: "(A; B)\n" });
    expect(planClusterEdit("- Item", 0, 0, "(A; B)", false, 100)).toEqual({ from: 0, to: 0, insert: "(A; B)\n" });
  });
  it("fails closed for invalid ranges, blank clusters and excessive length", () => {
    expect(planClusterEdit("abc", -1, 0, "(A)", false, 100)).toBeNull();
    expect(planClusterEdit("abc", 0, 4, "(A)", true, 100)).toBeNull();
    expect(planClusterEdit("abc", 1, 1, "", false, 100)).toBeNull();
    expect(planClusterEdit("abc", 1, 1, "(A)", false, 5)).toBeNull();
  });
});
