import path from "node:path"
import type { Rollup } from "vite"

type ModuleGraph = Pick<Rollup.PluginContext, "getModuleIds" | "getModuleInfo">

/**
 * What a module imports. An icon arrives through one file that names them all;
 * following it would make every icon look used by everything.
 */
function imports(id: string, graph: ModuleGraph): readonly string[] {
  const info = graph.getModuleInfo(id)
  return (info?.importedIds ?? []).flatMap((next) => {
    if (!/\/lucide-react\.m?js$/.test(next)) return next
    const names = [...(info?.code ?? "").matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)]
      .flatMap(([, list]) => list.split(",").map((name) => name.trim().split(/\s+as\s+/)[0]))
    return Object.entries(graph.getModuleInfo(next)?.exportedBindings ?? {})
      .filter(([, exported]) => exported.some((name) => names.includes(name)))
      .map(([file]) => path.join(path.dirname(next), file))
  })
}

/** Adds to `found` every module that `id` loads without an `import()`, unless `loaded` has it. */
function staticImports(id: string, graph: ModuleGraph, loaded = new Set<string>(), found = new Set<string>()) {
  if (found.has(id) || loaded.has(id)) return found
  found.add(id)
  imports(id, graph).forEach((next) => staticImports(next, graph, loaded, found))
  return found
}

/**
 * Left alone, what the views share becomes some sixty files, which compress
 * worse and take as many requests. These two names gather it:
 *
 * - workspace: the signed-in frame and what it opens with, so Today needs little more
 * - library: what some of the other views share
 *
 * Markdown rendering stays out of both, and so does whatever brings it along.
 */
export function sharedChunks(src: string, graph: ModuleGraph) {
  const entry = staticImports(path.join(src, "main.tsx"), graph)
  const frame = staticImports(path.join(src, "Workspace.tsx"), graph, entry)
  const loaded = new Set([...entry, ...frame])
  const uses = new Map<string, number>()
  for (const view of new Set([...graph.getModuleIds()].flatMap((id) => graph.getModuleInfo(id)?.dynamicallyImportedIds ?? [])))
    for (const id of staticImports(view, graph, loaded)) uses.set(id, (uses.get(id) ?? 0) + 1)

  const today = staticImports(path.join(src, "components/dashboard/Dashboard.tsx"), graph, loaded)
  const small = (id: string) =>
    [...staticImports(id, graph, loaded)].reduce((sum, next) => sum + (graph.getModuleInfo(next)?.code?.length ?? 0), 0) < 100_000
  const ours = /\/src\/|\/node_modules\/(lucide-react|@radix-ui|@tanstack)\//
  const chunks = new Map([...frame].map((id) => [id, "workspace"]))
  for (const [id, count] of uses)
    if (count > 1 && ours.test(id) && small(id)) chunks.set(id, today.has(id) ? "workspace" : "library")
  return chunks
}
