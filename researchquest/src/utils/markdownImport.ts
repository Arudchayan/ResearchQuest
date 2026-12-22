/**
 * Reads a user-chosen Markdown file as plain text for a note draft. The file is
 * untrusted: its size is checked before it is read, it must be valid UTF-8
 * text, and nothing in it is interpreted here. Only the Markdown preview,
 * which sanitizes, ever renders it.
 */
export const MARKDOWN_IMPORT_ACCEPT = ".md,.markdown,.txt,text/markdown,text/plain";

export type MarkdownImport =
  | { readonly ok: true; readonly fileName: string; readonly title: string; readonly body: string }
  | { readonly ok: false; readonly error: string };

interface Limits {
  readonly maxBody: number;
  readonly maxTitle: number;
}

/** Control and bidirectional-override characters have no place in a title. */
const plainLine = (text: string) => text.replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, "").trim();

function readBytes(file: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

async function decodeText(file: File): Promise<string | null> {
  try {
    // A fatal decoder strips a byte-order mark and rejects non-UTF-8 bytes.
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await readBytes(file));
    return text.includes("\0") ? null : text.replace(/\r\n?/g, "\n");
  } catch {
    return null;
  }
}

export async function readMarkdownFile(file: File, { maxBody, maxTitle }: Limits): Promise<MarkdownImport> {
  const fail = (error: string): MarkdownImport => ({ ok: false, error });
  if (!/\.(md|markdown|txt)$/i.test(file.name)) return fail("Choose a Markdown (.md) or plain text file.");
  // Four bytes is the longest UTF-8 character, so anything larger cannot fit.
  if (file.size > maxBody * 4) return fail(`That file is too large to import (limit ${maxBody.toLocaleString()} characters).`);
  const body = await decodeText(file);
  if (body === null) return fail("That file is not readable UTF-8 text.");
  if (!body.trim()) return fail("That file is empty.");
  if (body.length > maxBody) return fail(`That file has more than ${maxBody.toLocaleString()} characters, the limit for one note.`);
  const heading = /^#[ \t]+(.+)$/m.exec(body)?.[1] ?? "";
  const fileName = plainLine(file.name);
  const title = plainLine(heading) || plainLine(fileName.replace(/\.(md|markdown|txt)$/i, ""));
  return { ok: true, fileName, title: title.slice(0, maxTitle), body };
}
