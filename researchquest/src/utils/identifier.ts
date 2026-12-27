/** One reading of every way a DOI or an arXiv identifier is written or linked. */

/** A normalized DOI: `10.<registrant>/<suffix>`. */
export const DOI_PATTERN = /^10\.\d{4,}(?:\.\d+)*\/\S+$/;

const DOI = /^(?:(?:https?:\/\/)?(?:www\.|dx\.)?doi\.org\/|(?:info:)?doi[:/]\s*)?(10\.\d{4,}(?:\.\d+)*\/\S+)$/i;
/** New-style `2005.11401` and old-style `math.GT/0309136`, with an optional version. */
const ARXIV_ID = String.raw`(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(v\d+)?`;
const ARXIV_LINK = new RegExp(
  String.raw`^(?:(?:https?:\/\/)?(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf|html)\/|arxiv:\s*)?${ARXIV_ID}(?:\.pdf)?\/?(?:[?#]\S*|\s*\[[\w.-]+\])?$`,
  "i",
);
const ARXIV_DOI = new RegExp(String.raw`^10\.48550\/arxiv\.${ARXIV_ID}$`);

export interface Identifier {
  /** Lowercase, without a resolver or a `doi:` label. */
  doi: string;
  /** The abstract page of a pasted arXiv link or number, keeping its version. */
  arxivUrl?: string;
  /** "v2", when the link or number names one. */
  arxivVersion?: string;
}

/** Punctuation around a pasted identifier; a closing bracket stays when it has an opening one. */
function unwrap(text: string): string {
  const value = text.trim().replace(/^[<(["'“]+/, "");
  const count = (mark: string) => value.split(mark).length;
  const unopened = new Map(["()", "[]", "{}", "<>"].map(([open, close]) => [close!, count(close!) - count(open!)]));
  let end = value.length;
  for (; end; end--) {
    const last = value[end - 1]!;
    const extra = unopened.get(last);
    if (extra === undefined ? !/[.,;"'”]/.test(last) : extra < 1) break;
    if (extra) unopened.set(last, extra - 1);
  }
  return value.slice(0, end);
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function resolveIdentifier(input: string): Identifier | null {
  const text = unwrap(input.replace(/^\s*doi:?\s+/i, ""));
  const [, id, version = ""] = ARXIV_LINK.exec(text) ?? ARXIV_LINK.exec(input.trim()) ?? [];
  if (id) {
    // arXiv registers one DOI per work, not per version.
    return {
      doi: `10.48550/arxiv.${id.toLowerCase()}`,
      arxivUrl: `https://arxiv.org/abs/${id}${version.toLowerCase()}`,
      ...(version && { arxivVersion: version.toLowerCase() }),
    };
  }
  const linked = /doi\.org\//i.test(text);
  const [, found] = DOI.exec(decoded(linked ? text.replace(/[?#].*$/, "") : text)) ?? [];
  if (!found) return null;
  const doi = unwrap(found).toLowerCase();
  return { doi: doi.replace(ARXIV_DOI, "10.48550/arxiv.$1") };
}

/** The DOI an input names, or the input itself, trimmed and lowercase, when it names none. */
export function normalizeDoi(input: string): string {
  return resolveIdentifier(input)?.doi ?? input.trim().toLowerCase();
}

export function doisMatch(left: string, right: string): boolean {
  const a = normalizeDoi(left);
  return a.length > 0 && a === normalizeDoi(right);
}
