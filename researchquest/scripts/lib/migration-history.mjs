/**
 * Parser for supabase/MIGRATION_HISTORY_MAP.md and the repo-order / live-order
 * views derived from it. Pure functions: no database, no network.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "./scratch-pg.mjs";

export const HISTORY_MAP_PATH = path.join(REPO_ROOT, "supabase", "MIGRATION_HISTORY_MAP.md");

export const FILE_RE = /^(\d+)_([a-z0-9_]+)\.sql$/;

/** @param {string} filename */
export function fileVersion(filename) {
  const m = FILE_RE.exec(filename);
  return m ? Number(m[1]) : null;
}

/** @param {string} filename name part without the numeric prefix and `.sql` */
export function fileName(filename) {
  const m = FILE_RE.exec(filename);
  return m ? m[2] : null;
}

/**
 * @typedef {{ file: string; liveVersions: string[]; applied: boolean; note: string }} MapRow
 * @typedef {{ version: string; name: string }} LiveRow
 */

/**
 * Parse the "Repo file → live version" table and the "Live-only" table.
 *
 * @param {string} markdown
 * @returns {{ rows: MapRow[]; liveOnly: LiveRow[] }}
 */
export function parseHistoryMap(markdown) {
  const rows = [];
  const liveOnly = [];
  let section = "";
  for (const line of markdown.split("\n")) {
    if (/^##\s+Repo file/.test(line)) section = "repo";
    else if (/^##\s+Live-only/.test(line)) section = "live-only";
    else if (/^##\s/.test(line)) section = "";
    if (!line.startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (section === "repo") {
      const file = /`([^`]+\.sql)`/.exec(cells[0] ?? "")?.[1];
      if (!file) continue;
      const liveCell = cells[1] ?? "";
      const liveVersions = [...liveCell.matchAll(/`(\d+)`/g)].map((m) => m[1]);
      rows.push({
        file,
        liveVersions,
        applied: liveVersions.length > 0,
        note: liveCell.replace(/`/g, ""),
      });
    } else if (section === "live-only") {
      const version = /`(\d+)`/.exec(cells[0] ?? "")?.[1];
      const name = /`([a-z0-9_]+)`/.exec(cells[1] ?? "")?.[1];
      if (version && name) liveOnly.push({ version, name });
    }
  }
  return { rows, liveOnly };
}

/**
 * Parse a `supabase_migrations.schema_migrations` dump: the pipe table shown
 * in the map's snapshot, or `version,name` / tab separated lines.
 *
 * @param {string} text
 * @returns {LiveRow[]}
 */
export function parseLiveDump(text) {
  const out = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || /^-+[-|]*$/.test(line) || /^version\b/i.test(line)) continue;
    const parts = line.split(/\s*[|,\t]\s*|\s{2,}/).filter(Boolean);
    if (parts.length >= 2 && /^\d+$/.test(parts[0])) {
      out.push({ version: parts[0], name: parts[1] });
    }
  }
  return out;
}

/**
 * Repo order is filename order. Live order is the order of the recorded live
 * `version` stamps (numeric); files never applied live are left out, files not
 * in the map yet (new since the map was last updated) come last in repo order.
 *
 * Some live rows carry the file's own prefix instead of an apply time. They say
 * nothing about when the file ran, so the file keeps its place after the file
 * before it: sorting `1764300000` against `20260427071626` would put it ahead of
 * the base schema it needs.
 *
 * @param {string[]} files migration filenames
 * @param {MapRow[]} rows
 * @param {{ from?: number }} [opts] only replay versions >= from
 */
export function buildOrders(files, rows, opts = {}) {
  const from = opts.from ?? 0;
  const inRange = files.filter((f) => (fileVersion(f) ?? 0) >= from).sort();
  const byFile = new Map(rows.map((r) => [r.file, r]));
  const mapped = [];
  const unmapped = [];
  const superseded = [];
  let previousStamp = 0;
  for (const file of inRange) {
    const row = byFile.get(file);
    if (!row) unmapped.push(file);
    else if (!row.applied) superseded.push(file);
    else {
      const recorded = Number(row.liveVersions[0]);
      const stamp = recorded === fileVersion(file) ? previousStamp : recorded;
      mapped.push({ file, stamp });
      previousStamp = stamp;
    }
  }
  mapped.sort((a, b) => a.stamp - b.stamp || (a.file < b.file ? -1 : 1));
  return {
    repo: inRange,
    live: [...mapped.map((m) => m.file), ...unmapped],
    unmapped,
    superseded,
  };
}

export function readHistoryMap(file = HISTORY_MAP_PATH) {
  return parseHistoryMap(readFileSync(file, "utf8"));
}
