/**
 * Propose a repo-to-live migration ledger diff from a read-only dump of
 * `supabase_migrations.schema_migrations` (#1069).
 *
 * Pure function over text: it never connects to a database and never writes
 * anything, so it cannot alter migration history. A human pastes the proposed
 * rows into supabase/MIGRATION_HISTORY_MAP.md after reviewing the flags.
 */
import { fileName } from "./migration-history.mjs";

/**
 * @param {{
 *   files: string[];
 *   rows: import("./migration-history.mjs").MapRow[];
 *   liveOnly: import("./migration-history.mjs").LiveRow[];
 *   live: import("./migration-history.mjs").LiveRow[];
 * }} input
 */
export function proposeLedger({ files, rows, liveOnly, live }) {
  const byFile = new Map(rows.map((r) => [r.file, r]));
  const knownVersions = new Map();
  for (const r of rows) for (const v of r.liveVersions) knownVersions.set(v, r.file);
  const liveOnlyVersions = new Set(liveOnly.map((l) => l.version));
  const filesByName = new Map();
  for (const f of files) {
    const n = fileName(f);
    if (!n) continue;
    filesByName.set(n, [...(filesByName.get(n) ?? []), f]);
  }

  /** @type {{ kind: string; message: string }[]} */
  const flags = [];
  /** @type {Map<string, string[]>} file -> new live versions */
  const proposed = new Map();
  const liveOnlyProposed = [];
  const seenVersions = new Set();

  for (const row of live) {
    if (seenVersions.has(row.version)) continue;
    seenVersions.add(row.version);
    const mappedFile = knownVersions.get(row.version);
    if (mappedFile) {
      if (fileName(mappedFile) !== row.name) {
        flags.push({
          kind: "name-mismatch",
          message: `live ${row.version} is named \`${row.name}\` but the map points it at \`${mappedFile}\``,
        });
      }
      continue;
    }
    if (liveOnlyVersions.has(row.version)) continue;
    const candidates = filesByName.get(row.name) ?? [];
    if (candidates.length === 0) {
      flags.push({
        kind: "missing",
        message: `live ${row.version} \`${row.name}\` has no repo file; add it under "Live-only (no repo file)" if intentional`,
      });
      liveOnlyProposed.push(row);
    } else if (candidates.length > 1) {
      flags.push({
        kind: "ambiguous",
        message: `live ${row.version} \`${row.name}\` matches ${candidates.length} repo files (${candidates.join(", ")}); map it by hand`,
      });
    } else {
      const [file] = candidates;
      const existing = byFile.get(file);
      if (existing?.applied) {
        flags.push({
          kind: "duplicate-apply",
          message: `\`${file}\` is already mapped to ${existing.liveVersions.join(", ")}; live ${row.version} is a second apply (record it as "recorded twice" only after review)`,
        });
      } else {
        proposed.set(file, [...(proposed.get(file) ?? []), row.version]);
      }
    }
  }

  for (const [file, versions] of proposed) {
    if (versions.length > 1) {
      flags.push({
        kind: "duplicate-apply",
        message: `\`${file}\` was recorded ${versions.length} times (${versions.join(", ")})`,
      });
    }
  }

  const liveVersionSet = new Set(live.map((l) => l.version));
  for (const r of rows) {
    for (const v of r.liveVersions) {
      if (!liveVersionSet.has(v)) {
        flags.push({
          kind: "stale-row",
          message: `map row \`${r.file}\` -> ${v} is not in the live dump`,
        });
      }
    }
  }
  for (const f of files) {
    if (!byFile.has(f) && !proposed.has(f)) {
      flags.push({
        kind: "unmapped-file",
        message: `\`${f}\` is not in the map and not in the live dump (not applied yet, or applied under a different name)`,
      });
    }
  }

  const proposedRows = [...proposed.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([file, versions]) => `| \`${file}\` | ${versions.map((v) => `\`${v}\``).join(", ")} | — |`);
  const liveOnlyRows = liveOnlyProposed.map((r) => `| \`${r.version}\` | \`${r.name}\` |`);
  // Files not applied yet are expected between a merge and the next apply, so
  // they are listed but do not fail the command; everything else does.
  const blocking = flags.filter((f) => f.kind !== "unmapped-file");
  return { proposedRows, liveOnlyRows, flags, ok: blocking.length === 0 };
}

export function formatLedgerProposal(p) {
  const out = [];
  if (p.proposedRows.length) {
    out.push("Proposed rows for \"Repo file -> live version\":", ...p.proposedRows, "");
  }
  if (p.liveOnlyRows.length) {
    out.push("Proposed rows for \"Live-only (no repo file)\":", ...p.liveOnlyRows, "");
  }
  if (p.flags.length) {
    out.push("Flags (resolve before editing the map):");
    for (const f of p.flags) out.push(`  [${f.kind}] ${f.message}`);
  } else if (!p.proposedRows.length && !p.liveOnlyRows.length) {
    out.push("Ledger matches the live dump: nothing to add.");
  }
  return out.join("\n");
}
