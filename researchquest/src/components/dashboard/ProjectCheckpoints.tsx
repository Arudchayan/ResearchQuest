import { lazy, Suspense, useId, useState } from "react";
import { Button } from "../ui/button";

const CheckpointRead = lazy(() => import("./ProjectCheckpointRead"));

export function ProjectCheckpoints({ owner, onProjects }: { owner: string; onProjects: () => void }) {
  return <OwnerCheckpoints key={owner} owner={owner} onProjects={onProjects} />;
}

function OwnerCheckpoints({ owner, onProjects }: { owner: string; onProjects: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [revision, setRevision] = useState(0);
  const panel = useId();
  const label = useId();
  return (
    <section className="rounded-surface border border-border-moderate bg-bg-surface p-4 space-y-3" aria-labelledby={label}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={label} className="font-semibold text-text-primary">Project checkpoints</h2>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" aria-expanded={expanded} aria-controls={panel}
            onClick={() => setExpanded((value) => !value)}>
            {expanded ? "Hide checkpoints" : "Show checkpoints"}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onProjects}>Open Topics &amp; projects</Button>
        </div>
      </div>
      <p className="text-small text-text-secondary">Check milestone progress for up to three active projects, nearest target dates first, without leaving Today.</p>
      <div id={panel} hidden={!expanded}>
        {expanded && <>
          <Button type="button" size="sm" variant="ghost" onClick={() => setRevision((value) => value + 1)}>
            Refresh checkpoints
          </Button>
          <Suspense fallback={<p role="status" className="text-small">Loading checkpoints…</p>}>
            <CheckpointRead key={revision} owner={owner} />
          </Suspense>
        </>}
      </div>
    </section>
  );
}
