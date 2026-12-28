import { NOTE_TEMPLATES, type NoteTemplate } from "../../utils/noteTemplates";
import { MenuItem, MenuSub } from "../ui/Menu";

/** Ways to start a note besides a blank one. All open an unsaved draft. */
export function NewNoteItems({ onTemplate, onImport }: { onTemplate: (template: NoteTemplate) => void; onImport: () => void }) {
  return (
    <>
      <MenuSub label="New from template">
        {NOTE_TEMPLATES.map((template) => (
          <MenuItem key={template.label} onSelect={() => onTemplate(template)}>{template.label} template</MenuItem>
        ))}
      </MenuSub>
      <MenuItem onSelect={onImport}>Import Markdown file…</MenuItem>
    </>
  );
}
