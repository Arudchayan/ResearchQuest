import { cn } from "../../lib/utils";

/**
 * Length feedback for an idea text field. The field itself has no maxLength, so
 * a long paste or existing text is kept whole until the reader shortens it.
 */
export function IdeaFieldLimit({ id, value, max }: { id: string; value: string; max: number }) {
  const { length } = value.trim();
  const over = length - max;
  return (
    <p
      id={id}
      className={cn("mt-1 text-right text-caption", over > 0 ? "text-destructive" : "text-text-tertiary")}
    >
      {length}/{max}
      <span role="status">{over > 0 ? ` · ${over} over the limit. Shorten it to save.` : ""}</span>
    </p>
  );
}
