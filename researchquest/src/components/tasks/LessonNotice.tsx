import { Button } from "../ui/button";

export function LessonNotice({ text, actions, className = "" }: {
  text: string;
  actions: ReadonlyArray<readonly [string, () => void]>;
  className?: string;
}) {
  return (
    <div role="status" className={`flex flex-wrap items-center gap-2 rounded-control border border-border-moderate bg-bg-elevated px-3 py-2 text-small text-text-secondary ${className}`}>
      <p className="min-w-0 flex-1">{text}</p>
      {actions.map(([label, onClick], index) => (
        <Button key={label} type="button" size="sm" variant={index ? "outline" : "default"} onClick={onClick}>{label}</Button>
      ))}
    </div>
  );
}
