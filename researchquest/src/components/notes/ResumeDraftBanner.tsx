import { Button } from "../ui/button";

export function ResumeDraftBanner({ onResume }: { readonly onResume: () => void }) {
  return (
    <div className="gutter flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-bg-elevated py-2 text-small">
      <span>Your unsaved new note is kept. It has not been created.</span>
      <Button type="button" variant="outline" onClick={onResume}>Resume draft</Button>
    </div>
  );
}
