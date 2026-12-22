import { useRef } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Copy, Link2, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { pathForView } from "../../lib/softNavigation";
import type { Task } from "../../types/database";

const ITEM = "flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus:bg-bg-elevated md:min-h-0";

// The id alone: a link never carries the title or description.
async function copyTaskLink(id: string) {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}${pathForView("tasks", id)}`);
    toast.success("Task link copied");
  } catch {
    toast.error("Failed to copy the task link");
  }
}

/** The less frequent card actions. */
export function TaskCardMenu({ task, onDuplicate }: { task: Task; onDuplicate: (task: Task, opener?: HTMLElement) => void }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  // A dialog opened by an item takes focus itself.
  const keepFocusRef = useRef(false);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button ref={triggerRef} type="button" variant="ghost" size="icon" className="text-text-tertiary" title="More actions" aria-label={`More actions: ${task.title}`}>
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="z-dropdown min-w-[180px] rounded-surface border border-border-subtle bg-bg-surface p-1 shadow-md"
          align="end"
          sideOffset={5}
          onCloseAutoFocus={(event) => {
            if (keepFocusRef.current) event.preventDefault();
            keepFocusRef.current = false;
          }}
        >
          <DropdownMenu.Item
            className={ITEM}
            onSelect={() => {
              keepFocusRef.current = true;
              onDuplicate(task, triggerRef.current ?? undefined);
            }}
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
            Duplicate
          </DropdownMenu.Item>
          <DropdownMenu.Item className={ITEM} onSelect={() => void copyTaskLink(task.id)}>
            <Link2 className="h-4 w-4" aria-hidden="true" />
            Copy task link
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
