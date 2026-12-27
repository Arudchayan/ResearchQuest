import {
  enableDemoModeAndReload,
  supabaseConfigErrorMessage,
} from "../../lib/supabase";
import { demoEntryPath } from "../../lib/demoEntry";
import { Button } from "../ui/button";
import { Mark } from "../ui/Mark";

export function SupabaseConfigErrorScreen() {
  const demoPath = demoEntryPath(new URL(window.location.href));

  return (
    <main className="h-screen-dynamic overflow-y-auto bg-bg-base px-6 pb-8 pt-[12vh]">
      <div className="mx-auto max-w-md">
        <Mark className="size-10" />
        <h1 className="mt-4 font-serif text-record font-semibold">
          Supabase configuration required
        </h1>
        <p className="mt-1 text-text-secondary">
          Accounts need a Supabase project. The demo workspace does not: it keeps
          sample papers, notes and ideas on this device.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button asChild>
            <a
              href={demoPath}
              data-rq-demo-entry
              onClick={(event) => {
                event.preventDefault();
                enableDemoModeAndReload(demoPath);
              }}
            >
              Use demo workspace
            </a>
          </Button>
          <Button variant="outline" onClick={() => window.location.reload()}>
            Reload app
          </Button>
        </div>

        <h2 className="mt-8 border-t border-border-subtle pt-6 font-semibold">To connect a project</h2>
        <p className="mt-1 text-text-secondary">
          {supabaseConfigErrorMessage}. Add both values to a{" "}
          <code className="font-mono">.env</code> file at the project root or to
          the deployment settings, then reload. They are in the Supabase
          dashboard under Settings &gt; API.
        </p>
        <pre className="mt-3 overflow-x-auto rounded-control bg-bg-elevated p-3 font-mono text-caption">
{`VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key`}
        </pre>
      </div>
    </main>
  );
}
