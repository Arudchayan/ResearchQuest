import { resolveIdentifier } from "../utils/identifier";

export const PAPER_SHARE_PATH = "/add-paper";

export type PaperShareDraft = {
  /** A DOI, or an arXiv address the DOI lookup also takes. */
  doi?: string;
  title?: string;
  url?: string;
  error?: string;
};

function safeSharedUrl(link: string): URL | null {
  if (link.length > 2048 || !/^https?:\/\//i.test(link) || /\s/.test(link)) return null;
  if (Array.from(link).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null;
  try {
    const url = new URL(link);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

export function parsePaperShare(search: string): PaperShareDraft {
  const invalid = { error: "Could not use the shared link. Share an HTTP or HTTPS link, or enter the paper manually." };
  if (search.length > 16_384) return invalid;
  const params = new URLSearchParams(search);
  const title = params.get("title")?.trim() ?? "";
  const body = params.get("text")?.trim() ?? "";
  const explicit = params.get("url")?.trim() ?? "";
  if (title.length > 500 || body.length > 4096) return invalid;

  // Android may put the link in text or title rather than the URL field.
  const linkPattern = /(?:^|\s)((?:[a-z][a-z\d+.-]*:\/\/|javascript:|data:|file:)\S+)/i;
  const embedded = linkPattern.exec(body)?.[1] ?? linkPattern.exec(title)?.[1];
  const link = explicit || embedded;
  if (!link) {
    const shared = resolveIdentifier(body);
    if (shared && shared.doi.length <= 512) return { doi: shared.arxivUrl ?? shared.doi };
    return title ? { title } : invalid;
  }
  const url = safeSharedUrl(link);
  if (!url) return invalid;
  // The lookup takes an arXiv address too, and keeps it as the source link.
  const shared = resolveIdentifier(url.href);
  if (shared && shared.doi.length <= 512) return { doi: shared.arxivUrl ?? shared.doi };
  return { url: url.href, title: title === link ? undefined : title };
}

// Only in this document: remove the share parameters before auth renders,
// keep them across in-page sign-in, then hand them off to the form once.
let pending: PaperShareDraft | undefined;

export function capturePaperShare(): void {
  if (window.location.pathname !== PAPER_SHARE_PATH) return;
  pending = parsePaperShare(window.location.search);
  window.history.replaceState(window.history.state, "", "/papers");
}

export function takePaperShare(): PaperShareDraft | undefined {
  const draft = pending;
  pending = undefined;
  return draft;
}

// A one-shot request for the Add Paper composer, kept until the Papers view takes it.
const ADD_PAPER_EVENT = "rq:add-paper";
let composerRequested = false;

export function requestAddPaper(): void {
  composerRequested = true;
  window.dispatchEvent(new Event(ADD_PAPER_EVENT));
}

export function subscribeAddPaper(open: () => void): () => void {
  const take = () => {
    if (!composerRequested) return;
    composerRequested = false;
    open();
  };
  take();
  window.addEventListener(ADD_PAPER_EVENT, take);
  return () => window.removeEventListener(ADD_PAPER_EVENT, take);
}
