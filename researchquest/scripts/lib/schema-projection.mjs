/**
 * Machine-readable projection of a scratch schema (public.*): the part of the
 * database the app and release owners depend on. Deterministic and sorted so
 * two projections can be compared with `diffProjections` or JSON equality.
 *
 *  - tables: columns (type, nullability, has default), RLS flag
 *  - functions: identity signature + return type + security mode
 *  - policies: name, command, roles (expressions are intentionally excluded:
 *    the contract is "which policies exist", the policy receipt (#1071)
 *    inspects expressions)
 */
const COLUMNS_SQL = `
SELECT c.relname AS table, a.attname AS column,
       format_type(a.atttypid, a.atttypmod) AS type,
       a.attnotnull AS not_null,
       a.atthasdef AS has_default
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
  AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY c.relname, a.attname`;

const TABLES_SQL = `
SELECT c.relname AS table, c.relrowsecurity AS rls
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
ORDER BY c.relname`;

const FUNCTIONS_SQL = `
SELECT p.proname AS name,
       pg_get_function_identity_arguments(p.oid) AS args,
       pg_get_function_result(p.oid) AS returns,
       p.prosecdef AS security_definer
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind IN ('f','p')
  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
ORDER BY p.proname, pg_get_function_identity_arguments(p.oid)`;

const POLICIES_SQL = `
SELECT tablename AS table, policyname AS name, cmd, permissive,
       array_to_string(roles, ',') AS roles
FROM pg_policies WHERE schemaname = 'public'
ORDER BY tablename, policyname`;

/** Run a query as a JSON array via the scratch connection. */
function rows(scratch, sql) {
  const out = scratch
    .exec(`SELECT replace(COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb)::text, E'\\n', ' ') FROM (${sql}) t`)
    .trim();
  return JSON.parse(out);
}

/**
 * @param {{ exec: (sql: string) => string }} scratch
 */
export function projectSchema(scratch) {
  const tables = {};
  for (const t of rows(scratch, TABLES_SQL)) {
    tables[t.table] = { rls: t.rls, columns: {} };
  }
  for (const c of rows(scratch, COLUMNS_SQL)) {
    tables[c.table].columns[c.column] = {
      type: c.type,
      notNull: c.not_null,
      hasDefault: c.has_default,
    };
  }
  return {
    tables,
    functions: rows(scratch, FUNCTIONS_SQL).map((f) => ({
      name: f.name,
      args: f.args,
      returns: f.returns,
      securityDefiner: f.security_definer,
    })),
    policies: rows(scratch, POLICIES_SQL).map((p) => ({
      table: p.table,
      name: p.name,
      cmd: p.cmd,
      permissive: p.permissive,
      roles: p.roles,
    })),
  };
}

/** Stable one-line-per-fact rendering used for diffs. */
export function projectionFacts(projection) {
  const facts = [];
  for (const [table, def] of Object.entries(projection.tables)) {
    facts.push(`table ${table} rls=${def.rls}`);
    for (const [col, c] of Object.entries(def.columns)) {
      facts.push(
        `column ${table}.${col} ${c.type}${c.notNull ? " NOT NULL" : ""}${c.hasDefault ? " DEFAULT" : ""}`,
      );
    }
  }
  for (const f of projection.functions) {
    facts.push(
      `function ${f.name}(${f.args}) returns ${f.returns}${f.securityDefiner ? " SECURITY DEFINER" : ""}`,
    );
  }
  for (const p of projection.policies) {
    facts.push(`policy ${p.table}.${p.name} ${p.cmd} ${p.permissive} [${p.roles}]`);
  }
  return facts.sort();
}

/**
 * @returns {{ onlyInA: string[]; onlyInB: string[] }}
 */
export function diffProjections(a, b) {
  const fa = new Set(projectionFacts(a));
  const fb = new Set(projectionFacts(b));
  return {
    onlyInA: [...fa].filter((f) => !fb.has(f)),
    onlyInB: [...fb].filter((f) => !fa.has(f)),
  };
}
