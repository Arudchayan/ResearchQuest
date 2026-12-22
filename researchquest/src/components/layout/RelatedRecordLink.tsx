import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { pathForView } from "../../lib/softNavigation";
import { Tooltip, TooltipTrigger, TooltipContent } from "../ui/tooltip";
import type { OpenStatus } from "./useOpenRecord";

export const RELATED_RETRY_CLASS =
  "inline-flex min-h-11 shrink-0 items-center rounded-control border border-border-moderate px-3 text-caption font-medium text-text-primary transition-colors hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 md:min-h-0 md:py-1";

interface RelatedRecordLinkProps {
  readonly id: string;
  readonly type: "note" | "paper" | "idea";
  readonly title: string;
  readonly status: OpenStatus | null;
  readonly onOpen: () => void;
  readonly children: ReactNode;
}

/**
 * A real link to a related record. A plain activation reads the record first
 * and stays put if it cannot; modified and middle clicks are the browser's.
 */
export function RelatedRecordLink({ id, type, title, status, onOpen, children }: RelatedRecordLinkProps) {
  const pending = status === "pending";
  return (
    <div>
      <Tooltip>
        <TooltipTrigger asChild>
          <a
            href={pathForView(`${type}s`, id)}
            data-rq-self-navigate
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              onOpen();
            }}
            aria-label={`Navigate to ${type} ${title}`}
            aria-busy={pending}
            className="block w-full text-left p-2 rounded-md bg-bg-base hover:bg-primary-500/10 border border-border-subtle hover:border-primary-400 transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary-500"
          >
            {children}
            {pending && (
              <span className="mt-1 flex items-center gap-1 text-xs text-text-secondary">
                <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Opening…
              </span>
            )}
          </a>
        </TooltipTrigger>
        <TooltipContent>
          <p>Navigate to {type} "{title}"</p>
        </TooltipContent>
      </Tooltip>
      <span role="status" className="sr-only">{pending ? `Opening ${type} ${title}…` : ""}</span>
      {status === "unavailable" && (
        <p role="alert" className="mt-1 text-caption text-text-secondary">
          This {type} was removed or you don’t have access to it.
        </p>
      )}
      {status === "error" && (
        <div role="alert" className="mt-1 flex items-center justify-between gap-2 text-caption text-text-secondary">
          <span>Couldn’t open this {type}.</span>
          <button type="button" onClick={onOpen} className={RELATED_RETRY_CLASS}>
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
