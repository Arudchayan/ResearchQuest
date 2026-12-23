export interface PaperExtraDraft {
  volume: string;
  issue: string;
  pages: string;
  links: string;
}

const LOCATORS = [
  ["volume", "Volume"],
  ["issue", "Issue"],
  ["pages", "Pages"],
] as const;

const inputClass =
  "w-full rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus";

/** Rarely edited details, kept closed so the edit form stays short. */
export function PaperExtraFields({
  value,
  onChange,
  error,
}: {
  value: PaperExtraDraft;
  onChange: (next: PaperExtraDraft) => void;
  error?: string;
}) {
  return (
    <details className="mb-4" open={error ? true : undefined}>
      <summary className="cursor-pointer text-small font-medium text-text-secondary">
        Publication details and links
      </summary>
      <div className="mt-3 space-y-3">
        <div className="grid grid-cols-3 gap-3">
          {LOCATORS.map(([field, label]) => (
            <label key={field} className="text-small text-text-secondary">
              {label}
              <input
                type="text"
                value={value[field]}
                maxLength={50}
                className={inputClass}
                onChange={(event) => onChange({ ...value, [field]: event.target.value })}
              />
            </label>
          ))}
        </div>
        <label className="block text-small text-text-secondary">
          Access links, one per line: label then address
          <textarea
            value={value.links}
            rows={3}
            placeholder="Publisher page https://…"
            aria-invalid={!!error}
            aria-describedby={error ? "paper-links-error" : undefined}
            className={inputClass}
            onChange={(event) => onChange({ ...value, links: event.target.value })}
          />
        </label>
        {error && (
          <p id="paper-links-error" role="alert" className="text-small text-destructive">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}
