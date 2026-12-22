import { describe, expect, it } from "vitest";
import { extractNoteTags, mergeNoteTags } from "../../utils/noteTags";

describe("extractNoteTags", () => {
  it("keeps a hyphenated tag whole and ignores code and URL fragments", () => {
    const body = [
      "Reading #real-tag today",
      "```",
      "#example",
      "```",
      "See https://example.com/page#section and [doc](https://example.com/x#frag).",
      "Inline `#inline` code",
    ].join("\n");
    expect(extractNoteTags(body)).toEqual(["real-tag"]);
  });

  it("ignores headings, escaped hashes, entities and autolinks", () => {
    expect(extractNoteTags("# Heading\n## Sub\n\\#escaped &#39; <https://a.b/c#d> #ok")).toEqual(["ok"]);
  });

  it("handles tilde fences and de-duplicates case-insensitively", () => {
    expect(extractNoteTags("~~~\n#no\n~~~\n#Yes #yes #other_1 #trail-")).toEqual(["Yes", "other_1", "trail"]);
  });

  it("returns nothing once the tag is removed", () => {
    expect(extractNoteTags("no tags here")).toEqual([]);
  });
});

describe("mergeNoteTags", () => {
  it("keeps an explicit tag that no body marker produced", () => {
    expect(mergeNoteTags(["imported"], "plain body", "plain body, edited")).toEqual(["imported"]);
  });

  it("drops a body-derived tag once its marker is removed", () => {
    expect(mergeNoteTags(["old", "imported"], "see #old", "see nothing")).toEqual(["imported"]);
  });

  it("adds newly typed tags before kept ones and ignores case-insensitive repeats", () => {
    expect(mergeNoteTags(["Imported", "kept"], "", "#new #imported")).toEqual(["new", "imported", "kept"]);
  });

  it("treats missing stored data as no tags", () => {
    expect(mergeNoteTags(undefined, undefined, "#a")).toEqual(["a"]);
    expect(mergeNoteTags(null, null, "plain")).toEqual([]);
  });
});
