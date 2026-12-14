import { describe, expect, it } from "vitest";
import { evidenceClip } from "../../utils/evidenceClip";

const paper = { title: "A [revised] study", doi: "10.1000/example" };
const draft = { excerpt: "Result: four points.\n\n![literal](https://example.invalid/image)", locator: "Page 4", version: "v1", url: "https://example.invalid/study(v1).pdf#page=4" };

describe("evidence clip", () => {
  it("keeps two original locators and snapshots their source details", () => {
    const pageClip = evidenceClip(paper, draft);
    const figureClip = evidenceClip(paper, { ...draft, locator: "Figure 2" });
    expect(pageClip).toContain("Locator: Page 4 · Version noted at capture: v1");
    expect(figureClip).toContain("Locator: Figure 2 · Version noted at capture: v1");
    expect(pageClip).toContain("(<https://example.invalid/study(v1).pdf#page=4>)");
    expect(pageClip).toContain("DOI: 10\\.1000\\/example");
    expect(pageClip).toContain("> \\!\\[literal\\]");
    expect(pageClip).toContain("A \\[revised\\] study");
  });

  it("labels a version separately from an unverified DOI link", () => {
    const doi = "https://doi.org/10.1000/example";
    const clip = evidenceClip(paper, { ...draft, url: doi });
    expect(clip).toContain("(<" + doi + ">)");
    expect(clip).toContain("Version noted at capture: v1 · Link not verified to match this version");
  });

  it.each(["data:text/plain,test", "//example.invalid", "https://alice:secret@example.invalid", "not a URL"])("does not save an unsafe or unusable source (%s)", (url) => {
    expect(evidenceClip(paper, { ...draft, url })).toBeNull();
  });

  it("does not imply an unlabelled clip is version-pinned", () => {
    expect(evidenceClip(paper, { ...draft, version: " " })).toBeNull();
    expect(evidenceClip(paper, { ...draft, locator: "" })).toBeNull();
  });
});
