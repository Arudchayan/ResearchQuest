import { useEffect, useRef } from "react";
import {
  PAPER_WORK_TYPES,
  PAPER_WORK_TYPE_LABELS,
} from "../../../utils/paperWorkType";
import { Button } from "../../ui/button";
import { Input, Select, Textarea } from "../../ui/input";
import { Label } from "../../ui/label";

export interface ManualEntryErrors {
  title?: string;
  url?: string;
  doi?: string;
  year?: string;
  submit?: string;
}

export const MANUAL_TITLE_MAX_LENGTH = 255;
export const MANUAL_AUTHORS_MAX_LENGTH = 255;
export const MANUAL_DOI_MAX_LENGTH = 500;
export const MANUAL_URL_MAX_LENGTH = 500;
export const MANUAL_VENUE_MAX_LENGTH = 500;
export const MANUAL_ABSTRACT_MAX_LENGTH = 5000;

/** Says how much room is left, once that starts to matter. */
const Remaining = ({ id, length, max }: { id: string; length: number; max: number }) => (
  <p id={id} aria-live="polite" className="mt-1 text-caption text-text-secondary empty:hidden">
    {length > max * 0.9 ? `${length} of ${max} characters` : null}
  </p>
);

interface ManualEntryTabProps {
  manualTitle: string;
  setManualTitle: (val: string) => void;
  manualAuthors: string;
  setManualAuthors: (val: string) => void;
  manualDoi: string;
  setManualDoi: (val: string) => void;
  manualUrl: string;
  setManualUrl: (val: string) => void;
  manualYear: string;
  setManualYear: (val: string) => void;
  manualVenue: string;
  setManualVenue: (val: string) => void;
  manualType: string;
  setManualType: (val: string) => void;
  manualAbstract: string;
  setManualAbstract: (val: string) => void;
  onAdd: () => Promise<void>;
  loading: boolean;
  errors: ManualEntryErrors;
  clearFieldError: (field: keyof ManualEntryErrors) => void;
}

interface ManualBibliographicFieldsProps {
  year: string;
  setYear: (val: string) => void;
  venue: string;
  setVenue: (val: string) => void;
  type: string;
  setType: (val: string) => void;
  abstract: string;
  setAbstract: (val: string) => void;
  yearError?: string;
  yearRef: React.RefObject<HTMLInputElement | null>;
  clearFieldError: (field: keyof ManualEntryErrors) => void;
}

function ManualBibliographicFields({
  year,
  setYear,
  venue,
  setVenue,
  type,
  setType,
  abstract,
  setAbstract,
  yearError,
  yearRef,
  clearFieldError,
}: ManualBibliographicFieldsProps) {
  return (
    <>
      <div>
        <Label htmlFor="manual-type">Type</Label>
        <Select
          id="manual-type"
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="mt-1 w-full"
        >
          <option value="">Not specified</option>
          {PAPER_WORK_TYPES.map((workType) => (
            <option key={workType} value={workType}>
              {PAPER_WORK_TYPE_LABELS[workType]}
            </option>
          ))}
        </Select>
      </div>

      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <div>
          <Label htmlFor="manual-year">Publication year</Label>
          <Input
            id="manual-year"
            ref={yearRef}
            inputMode="numeric"
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              clearFieldError("year");
            }}
            maxLength={4}
            aria-invalid={!!yearError}
            aria-describedby={yearError ? "manual-year-error" : undefined}
            placeholder="2019"
            className="mt-1"
          />
          {yearError && (
            <p id="manual-year-error" role="alert" className="mt-1 text-small text-destructive">
              {yearError}
            </p>
          )}
        </div>
        <div>
          <Label htmlFor="manual-venue">Venue</Label>
          <Input
            id="manual-venue"
            value={venue}
            onChange={(e) => setVenue(e.target.value)}
            maxLength={MANUAL_VENUE_MAX_LENGTH}
            placeholder="Journal, proceedings or other venue"
            className="mt-1"
          />
        </div>
      </div>

      <div>
        <Label htmlFor="manual-abstract">Abstract</Label>
        <Textarea
          id="manual-abstract"
          value={abstract}
          onChange={(e) => setAbstract(e.target.value)}
          rows={6}
          maxLength={MANUAL_ABSTRACT_MAX_LENGTH}
          aria-describedby="manual-abstract-count"
          placeholder="Paste or type the abstract. Paragraph breaks are kept."
          className="mt-1 resize-y"
        />
        <Remaining id="manual-abstract-count" length={abstract.length} max={MANUAL_ABSTRACT_MAX_LENGTH} />
      </div>
    </>
  );
}

export function ManualEntryTab({
  manualTitle,
  setManualTitle,
  manualAuthors,
  setManualAuthors,
  manualDoi,
  setManualDoi,
  manualUrl,
  setManualUrl,
  manualYear,
  setManualYear,
  manualVenue,
  setManualVenue,
  manualType,
  setManualType,
  manualAbstract,
  setManualAbstract,
  onAdd,
  loading,
  errors,
  clearFieldError,
}: ManualEntryTabProps) {
  const titleRef = useRef<HTMLInputElement>(null);
  const doiRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);

  // Focus the first invalid field so keyboard/screen-reader users land on it.
  useEffect(() => {
    if (errors.title) {
      titleRef.current?.focus();
    } else if (errors.doi) {
      doiRef.current?.focus();
    } else if (errors.url) {
      urlRef.current?.focus();
    } else if (errors.year) {
      yearRef.current?.focus();
    }
  }, [errors]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void onAdd();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <Label htmlFor="manual-title">Title <span aria-hidden="true">*</span></Label>
        <Input
          id="manual-title"
          ref={titleRef}
          value={manualTitle}
          onChange={(e) => {
            setManualTitle(e.target.value);
            clearFieldError("title");
          }}
          required
          maxLength={MANUAL_TITLE_MAX_LENGTH}
          aria-invalid={!!errors.title}
          aria-describedby={`manual-title-count${errors.title ? " manual-title-error" : ""}`}
          placeholder="As it appears on the paper"
          className="mt-1"
        />
        <Remaining id="manual-title-count" length={manualTitle.length} max={MANUAL_TITLE_MAX_LENGTH} />
        {errors.title && (
          <p id="manual-title-error" role="alert" className="mt-1 text-small text-destructive">
            {errors.title}
          </p>
        )}
      </div>

      <div>
        <Label htmlFor="manual-authors">Authors</Label>
        <Input
          id="manual-authors"
          value={manualAuthors}
          onChange={(e) => {
            setManualAuthors(e.target.value);
            clearFieldError("submit");
          }}
          maxLength={MANUAL_AUTHORS_MAX_LENGTH}
          aria-describedby="manual-authors-count manual-authors-hint"
          placeholder="Doe, John; Smith, Jane"
          className="mt-1"
        />
        <p id="manual-authors-hint" className="mt-1 text-caption text-text-secondary">
          Separate authors with semicolons. Write “Family, Given” for a multiword
          surname and {"{braces}"} around an organization.
        </p>
        <Remaining id="manual-authors-count" length={manualAuthors.length} max={MANUAL_AUTHORS_MAX_LENGTH} />
      </div>

      <div>
        <Label htmlFor="manual-doi">DOI</Label>
        <Input
          id="manual-doi"
          ref={doiRef}
          value={manualDoi}
          onChange={(e) => {
            setManualDoi(e.target.value);
            clearFieldError("doi");
          }}
          maxLength={MANUAL_DOI_MAX_LENGTH}
          aria-invalid={!!errors.doi}
          aria-describedby={`manual-doi-count${errors.doi ? " manual-doi-error" : ""}`}
          placeholder="10.1038/nature12373"
          className="mt-1"
        />
        <Remaining id="manual-doi-count" length={manualDoi.length} max={MANUAL_DOI_MAX_LENGTH} />
        {errors.doi && (
          <p id="manual-doi-error" role="alert" className="mt-1 text-small text-destructive">
            {errors.doi}
          </p>
        )}
      </div>

      <div>
        <Label htmlFor="manual-url">URL</Label>
        <Input
          id="manual-url"
          ref={urlRef}
          inputMode="url"
          value={manualUrl}
          onChange={(e) => {
            setManualUrl(e.target.value);
            clearFieldError("url");
          }}
          maxLength={MANUAL_URL_MAX_LENGTH}
          aria-invalid={!!errors.url}
          aria-describedby={`manual-url-count${errors.url ? " manual-url-error" : ""}`}
          placeholder="https://example.com/paper"
          className="mt-1"
        />
        <Remaining id="manual-url-count" length={manualUrl.length} max={MANUAL_URL_MAX_LENGTH} />
        {errors.url && (
          <p id="manual-url-error" role="alert" className="mt-1 text-small text-destructive">
            {errors.url}
          </p>
        )}
      </div>

      <ManualBibliographicFields
        year={manualYear}
        setYear={setManualYear}
        venue={manualVenue}
        setVenue={setManualVenue}
        type={manualType}
        setType={setManualType}
        abstract={manualAbstract}
        setAbstract={setManualAbstract}
        yearError={errors.year}
        yearRef={yearRef}
        clearFieldError={clearFieldError}
      />

      {errors.submit && (
        <p role="alert" className="rounded-control bg-destructive-bg p-3 text-small text-destructive">{errors.submit}</p>
      )}

      <div className="flex justify-end">
        <Button type="submit" disabled={loading}>{loading ? "Adding…" : "Add paper"}</Button>
      </div>
    </form>
  );
}
