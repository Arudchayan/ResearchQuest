import { Button } from "../ui/button";

export function ResumeDraftBanner({ onResume, className = "" }: { readonly onResume: () => void; readonly className?: string }) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-bg-elevated px-4 py-2 text-small text-text-secondary ${className}`}>
      <span>Your unsaved new note is kept. It has not been created.</span>
      <Button type="button" size="sm" variant="outline" onClick={onResume}>Resume draft</Button>
    </div>
  );
}
