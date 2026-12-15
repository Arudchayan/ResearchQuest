import { decodeMatrixDraft, encodeMatrixDraft } from "./claimMatrixDraft";

const marker = "<!-- researchquest:matrix-snapshot ";
const ending = " -->";

export function attachMatrixNoteSnapshot(
  markdown: string,
  topic: Parameters<typeof encodeMatrixDraft>[0],
  claims: Parameters<typeof encodeMatrixDraft>[1],
) {
  // Escape comment delimiters so the structured data stays out of Markdown preview.
  const json = encodeMatrixDraft(topic, claims, false).replace(/[<>]/g, (char) =>
    "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
  return markdown + "\n" + marker + json + ending + "\n";
}

export function hasMatrixNoteSnapshot(markdown: string) {
  return markdown.lastIndexOf("\n" + marker) !== -1;
}

export function readMatrixNoteSnapshot(markdown: string, topicId: string) {
  const start = markdown.lastIndexOf("\n" + marker);
  const tail = markdown.trimEnd();
  if (start < 0 || !tail.endsWith(ending)) {
    throw new Error("This note has no readable saved matrix snapshot. Nothing was added.");
  }
  const json = tail.slice(start + 1 + marker.length, -ending.length);
  return decodeMatrixDraft(json, topicId);
}
