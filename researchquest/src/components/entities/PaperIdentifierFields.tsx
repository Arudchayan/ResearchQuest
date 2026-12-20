import type { PaperIdentifierErrors } from "../../utils/paperIdentifierEdit";

const INPUT_CLASS =
  "w-full px-4 py-2 bg-bg-base border border-border-subtle rounded-md text-body text-text-primary focus:outline-hidden focus:ring-2 focus:ring-primary-500";

interface PaperIdentifierFieldsProps {
  doi: string;
  url: string;
  errors: PaperIdentifierErrors;
  onDoiChange: (value: string) => void;
  onUrlChange: (value: string) => void;
}

/** DOI and source URL inputs shown while a saved paper is being edited. */
export function PaperIdentifierFields({
  doi,
  url,
  errors,
  onDoiChange,
  onUrlChange,
}: PaperIdentifierFieldsProps) {
  return (
    <div className="mb-4 grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <label htmlFor="paper-edit-doi" className="block text-sm font-medium text-text-secondary">
          DOI
        </label>
        <input
          id="paper-edit-doi"
          type="text"
          value={doi}
          onChange={(e) => onDoiChange(e.target.value)}
          maxLength={500}
          aria-invalid={!!errors.doi}
          aria-describedby={errors.doi ? "paper-edit-doi-error" : undefined}
          className={INPUT_CLASS}
          placeholder="10.1038/nature12373"
        />
        {errors.doi && (
          <p id="paper-edit-doi-error" role="alert" className="text-sm text-destructive">
            {errors.doi}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <label htmlFor="paper-edit-url" className="block text-sm font-medium text-text-secondary">
          Source URL
        </label>
        <input
          id="paper-edit-url"
          type="text"
          inputMode="url"
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          maxLength={500}
          aria-invalid={!!errors.url}
          aria-describedby={errors.url ? "paper-edit-url-error" : undefined}
          className={INPUT_CLASS}
          placeholder="https://example.com/paper"
        />
        {errors.url && (
          <p id="paper-edit-url-error" role="alert" className="text-sm text-destructive">
            {errors.url}
          </p>
        )}
      </div>
    </div>
  );
}
