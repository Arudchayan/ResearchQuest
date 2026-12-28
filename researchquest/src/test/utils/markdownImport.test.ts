// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readMarkdownFile } from "../../utils/markdownImport";

const limits = { maxBody: 100, maxTitle: 20 };
const file = (content: BlobPart, name = "notes.md") => new File([content], name, { type: "text/markdown" });

describe("readMarkdownFile", () => {
  it("keeps Unicode Markdown as written, with LF line endings and no byte-order mark", async () => {
    const source = "\uFEFF# Über café 🧪\r\n\r\n- one\r\n\r\n```js\r\nconst a = '<b>';\r\n```\r\n";
    await expect(readMarkdownFile(file(source), limits)).resolves.toEqual({
      ok: true,
      fileName: "notes.md",
      title: "Über café 🧪",
      body: "# Über café 🧪\n\n- one\n\n```js\nconst a = '<b>';\n```\n",
    });
  });

  it("titles from the file name when there is no top heading, within the title limit", async () => {
    const result = await readMarkdownFile(file("plain text", "a very long \u202Efile name here.markdown"), limits);
    expect(result).toMatchObject({ ok: true, title: "a very long file nam" });
  });

  it.each([
    ["an unsupported type", file("x", "page.html"), /Markdown \(\.md\)/],
    ["a file too large to read", file("x".repeat(401)), /too large/],
    ["more characters than a note holds", file("x".repeat(101)), /more than 100 characters/],
    ["invalid UTF-8", file(new Uint8Array([0xff, 0xfe, 0x41])), /UTF-8/],
    ["binary content", file("a\0b"), /UTF-8/],
    ["an empty file", file("  \n"), /empty/],
  ])("rejects %s", async (_name, input, message) => {
    const result = await readMarkdownFile(input, limits);
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(message) });
  });
});
