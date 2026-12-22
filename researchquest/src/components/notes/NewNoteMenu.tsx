import { useRef } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { FilePlus2 } from "lucide-react";
import { MARKDOWN_IMPORT_ACCEPT } from "../../utils/markdownImport";
import { NOTE_TEMPLATES, type NoteTemplate } from "../../utils/noteTemplates";
import { Button } from "../ui/button";

const ITEM_CLASS =
  "flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-secondary outline-hidden transition-colors data-highlighted:bg-bg-elevated data-highlighted:text-text-primary md:min-h-0";

interface NewNoteMenuProps {
  readonly disabled: boolean;
  readonly onTemplate: (template: NoteTemplate) => void;
  readonly onImport: (file: File) => void;
}

/** Ways to start a note besides a blank one. All open an unsaved draft. */
export function NewNoteMenu({ disabled, onTemplate, onImport }: NewNoteMenuProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <DropdownMenu.Root>
      {/* Outside the menu content, which unmounts when an item is chosen. */}
      <input
        ref={fileInput}
        type="file"
        accept={MARKDOWN_IMPORT_ACCEPT}
        className="hidden"
        data-testid="markdown-import-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared so choosing the same file again is a change.
          event.target.value = "";
          if (file) onImport(file);
        }}
      />
      <DropdownMenu.Trigger asChild>
        <Button type="button" variant="ghost" size="icon" disabled={disabled} title="New note from template or file" aria-label="New note from template or file">
          <FilePlus2 className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="z-dropdown min-w-[200px] rounded-surface border border-border-subtle bg-bg-surface p-1 shadow-md animate-in fade-in-0 zoom-in-95" align="start" sideOffset={4}>
          {NOTE_TEMPLATES.map((template) => (
            <DropdownMenu.Item key={template.label} className={ITEM_CLASS} onSelect={() => onTemplate(template)}>
              {template.label} template
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="my-1 h-px bg-border-subtle" />
          <DropdownMenu.Item className={ITEM_CLASS} onSelect={() => fileInput.current?.click()}>
            Import Markdown file…
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
