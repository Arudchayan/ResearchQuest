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
  return markdown.indexOf("\n" + marker) !== -1;
}

export function readMatrixNoteSnapshot(markdown: string, topicId: string) {
  const start = markdown.indexOf("\n" + marker);
  const payloadStart = start + 1 + marker.length;
  const close = start < 0 ? -1 : markdown.indexOf("-->", payloadStart);
  if (close < 0 || markdown[close - 1] !== " ") {
    throw new Error("This note has no readable saved matrix snapshot. Nothing was added.");
  }
  const json = markdown.slice(payloadStart, close - 1);
  return decodeMatrixDraft(json, topicId);
}
