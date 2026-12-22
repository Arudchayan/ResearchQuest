/** New-style `2005.11401` and old-style `math.GT/0309136` identifiers, with an optional version. */
const ARXIV_URL =
  /^(?:https?:\/\/)?(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(v\d+)?(?:\.pdf)?\/?(?:[?#]\S*)?$/i;

export interface ArxivLink {
  /** The work's registered DOI; arXiv assigns one per work, not per version. */
  doi: string;
  /** Canonical abstract page, keeping the linked version. */
  url: string;
  version?: string;
}

export function parseArxivUrl(input: string): ArxivLink | null {
  const [, id, version] = ARXIV_URL.exec(input.trim()) ?? [];
  if (!id) return null;
  return {
    doi: `10.48550/arXiv.${id}`,
    url: `https://arxiv.org/abs/${id}${version ?? ""}`,
    version: version?.toLowerCase(),
  };
}
