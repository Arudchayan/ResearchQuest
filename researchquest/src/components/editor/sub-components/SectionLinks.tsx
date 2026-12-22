import { useEffect, useRef, type ComponentPropsWithoutRef, type RefObject } from "react";
import { Link2 } from "lucide-react";
import { toast } from "sonner";
import type { Components } from "react-markdown";
import { EditorView } from "@codemirror/view";
import { HEADING_ID_PREFIX } from "../../../utils/headingAnchors";

type HeadingProps = ComponentPropsWithoutRef<"h2"> & { readonly node?: unknown };

function copySectionLink(noteId: string, slug: string) {
  const link = `${window.location.origin}/notes/${noteId}#${slug}`;
  navigator.clipboard.writeText(link).then(
    () => toast.success("Section link copied"),
    () => toast.error("Failed to copy section link"),
  );
}

/** Heading renderers for the preview that add a "copy link to this section" button. */
export function sectionHeadings(noteId: string): Components {
  const heading = (Tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6") =>
    function SectionHeading({ node: _node, children, ...props }: HeadingProps) {
      const slug = props.id?.slice(HEADING_ID_PREFIX.length);
      return (
        <Tag {...props} className="group">
          {children}
          {slug && (
            <button
              type="button"
              aria-label={`Copy link to section ${props["aria-label"] ?? ""}`}
              onClick={() => copySectionLink(noteId, slug)}
              className="ml-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-control align-middle text-text-tertiary opacity-0 hover:text-text-primary focus-visible:opacity-100 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus group-hover:opacity-100 [@media(hover:none)]:opacity-100 md:min-h-0 md:min-w-0"
            >
              <Link2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </Tag>
      );
    };
  return { h1: heading("h1"), h2: heading("h2"), h3: heading("h3"), h4: heading("h4"), h5: heading("h5"), h6: heading("h6") };
}

function sectionFromLocation(noteId: string): string | null {
  const { pathname, hash } = window.location;
  if (pathname !== `/notes/${noteId}` || hash.length < 2) return null;
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return null;
  }
}

/**
 * Brings source line `line` into view in the editor and the preview, whichever
 * are showing, and moves focus there. Nothing in the note changes.
 */
export function jumpToLine(preview: HTMLElement | null, view: EditorView | null, line: number) {
  let target: HTMLElement | undefined;
  preview?.querySelectorAll<HTMLElement>("[data-line]").forEach((block) => {
    if (Number(block.dataset["line"]) <= line) target = block;
  });
  target?.scrollIntoView({ block: "start" });
  if (view) {
    const at = view.state.doc.line(Math.min(line, view.state.doc.lines)).from;
    view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "start" }) });
  }
  if (view && view.dom.getClientRects().length > 0) view.focus();
  else if (target) {
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }
}

/** Scrolls the preview to the heading named by /notes/:id#section, once it has rendered. */
export function useSectionScroll(previewRef: RefObject<HTMLDivElement | null>, noteId: string, rendered: string) {
  const done = useRef<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const scroll = () => {
      const slug = sectionFromLocation(noteId);
      if (!slug || done.current === slug) return;
      frame = requestAnimationFrame(() => {
        const id = `${HEADING_ID_PREFIX}${slug}`;
        const target = Array.from(previewRef.current?.querySelectorAll("[id]") ?? []).find((element) => element.id === id);
        if (!target) return;
        done.current = slug;
        target.scrollIntoView({ block: "start" });
      });
    };
    const rescroll = () => {
      done.current = null;
      scroll();
    };
    scroll();
    window.addEventListener("hashchange", rescroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", rescroll);
    };
  }, [previewRef, noteId, rendered]);
}
