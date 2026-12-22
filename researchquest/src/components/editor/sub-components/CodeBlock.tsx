import { useRef, type ComponentPropsWithoutRef } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";

type CodeBlockProps = ComponentPropsWithoutRef<"pre"> & { readonly node?: unknown };

/** A preview code block with a button that copies exactly the code inside the fence. */
export function CodeBlock({ node: _node, ...props }: CodeBlockProps) {
  const preRef = useRef<HTMLPreElement>(null);
  const copy = async () => {
    // The parser ends every block with one newline that was never typed.
    const code = (preRef.current?.textContent ?? "").replace(/\n$/, "");
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Code copied to clipboard");
    } catch {
      toast.error("Failed to copy code");
    }
  };

  return (
    <div className="group relative">
      <pre {...props} ref={preRef} tabIndex={0} />
      <button
        type="button"
        aria-label="Copy code"
        title="Copy code"
        onClick={() => void copy()}
        className="not-prose absolute right-1 top-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-control border border-border-subtle bg-bg-surface text-text-secondary opacity-0 hover:text-text-primary focus-visible:opacity-100 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus group-hover:opacity-100 [@media(hover:none)]:opacity-100 md:min-h-8 md:min-w-8"
      >
        <Copy className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
