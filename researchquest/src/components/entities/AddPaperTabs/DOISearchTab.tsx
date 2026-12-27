import type { CrossrefPaper } from "../../../types/database";
import { displayAuthors } from "../../../utils/authorName";
import { PaperNotices } from "../../papers/PaperNotices";
import { Button } from "../../ui/button";
import { Label } from "../../ui/label";
import { ClearableInput } from "./ClearableInput";

function formatAuthorsLine(authors: string[]) {
  if (authors.length <= 6) return displayAuthors(authors);
  return `${displayAuthors(authors.slice(0, 6))}, et al.`;
}

interface DOISearchTabProps {
  doiInput: string;
  setDoiInput: (val: string) => void;
  onSearch: (doi: string) => Promise<void>;
  onAdd: () => Promise<void>;
  loading: boolean;
  isAdding: boolean;
  doiResult: CrossrefPaper | null;
  isValidUrl: (url: string) => boolean;
  /** The version in the arXiv link that was looked up, such as "v2". */
  arxivVersion?: string | undefined;
}

export function DOISearchTab({ doiInput, setDoiInput, onSearch, onAdd, loading, isAdding, doiResult, arxivVersion }: DOISearchTabProps) {
  return (
    <div className="space-y-6">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (doiInput.trim()) void onSearch(doiInput);
        }}
      >
        <Label htmlFor="view-doi-input">DOI or arXiv link</Label>
        <div className="mt-1 flex gap-2">
          <ClearableInput
            id="view-doi-input"
            value={doiInput}
            onChange={setDoiInput}
            placeholder="10.1038/nature12373 or arxiv.org/abs/1706.03762"
          />
          <Button type="submit" disabled={loading || !doiInput.trim()}>Look up</Button>
        </div>
      </form>

      {doiResult && (
        <article>
          <h3 className="font-serif text-record font-semibold">{doiResult.title}</h3>
          <p className="mt-1 text-text-secondary">{formatAuthorsLine(doiResult.authors)}</p>
          <div role="status" className="mt-3 empty:hidden">
            <PaperNotices notices={doiResult.notices} />
          </div>
          {arxivVersion && (
            <p className="mt-2 text-small text-text-secondary">
              You linked version {arxivVersion}. These details are for the work as a whole and
              may differ in that version; the saved link keeps {arxivVersion}.
            </p>
          )}
          <p className="mt-3 reading line-clamp-6">
            {doiResult.abstract || <span className="font-sans text-small text-text-secondary">This record has no abstract.</span>}
          </p>
          <div className="mt-4 flex justify-end">
            <Button type="button" onClick={() => void onAdd()} disabled={loading || isAdding}>
              {isAdding ? "Adding…" : "Add to library"}
            </Button>
          </div>
        </article>
      )}
    </div>
  );
}
