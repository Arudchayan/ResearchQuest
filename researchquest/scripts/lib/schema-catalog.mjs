/**
 * Everything in the app's schema that a caller could observe, one line per
 * fact, so two databases can be compared with a set difference.
 *
 * `schema-projection.mjs` is the narrower contract the web app depends on. This
 * one is for proving that two ways of building the database agree: it includes
 * constraints, indexes, function bodies, policy expressions, triggers, grants,
 * realtime publication membership, replica identity and whether a table is logged.
 *
 * Left out: column order and comments, which change no behaviour, and the
 * MAINTAIN privilege. PostgreSQL 17 hands MAINTAIN out through Supabase's default
 * privileges, older servers have never heard of it, and no API role can run the
 * commands it allows.
 */
const CLIENT_ROLES = "'anon', 'authenticated', 'service_role'";

const FACT_QUERIES = {
  table: `
    SELECT format('%s persistence=%s rls=%s force=%s replica_identity=%s%s', c.relname, c.relpersistence,
      c.relrowsecurity, c.relforcerowsecurity, c.relreplident,
      (SELECT ' ' || i.indexrelid::regclass FROM pg_index i WHERE i.indrelid = c.oid AND i.indisreplident))
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm')`,
  column: `
    SELECT format('%s.%s %s%s%s%s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod),
      CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END,
      COALESCE(' DEFAULT ' || pg_get_expr(d.adbin, d.adrelid), ''),
      CASE WHEN a.attgenerated <> '' OR a.attidentity <> '' THEN ' GENERATED ' || a.attgenerated::text || a.attidentity::text ELSE '' END)
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped`,
  constraint: `
    SELECT format('%s.%s %s%s', c.relname, k.conname, pg_get_constraintdef(k.oid), CASE WHEN k.convalidated THEN '' ELSE ' (not validated)' END)
    FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
    WHERE c.relnamespace = 'public'::regnamespace AND k.contype IN ('p', 'f', 'u', 'c', 'x')`,
  index: `
    SELECT pg_get_indexdef(i.indexrelid)
    FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid WHERE c.relnamespace = 'public'::regnamespace`,
  function: `
    SELECT pg_get_functiondef(p.oid)
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`,
  policy: `
    SELECT format('%s.%s %s %s TO %s USING (%s) WITH CHECK (%s)', tablename, policyname, permissive, cmd,
      array_to_string(roles, ','), COALESCE(qual, '-'), COALESCE(with_check, '-'))
    FROM pg_policies WHERE schemaname = 'public'`,
  trigger: `
    SELECT format('%s (%s)', pg_get_triggerdef(t.oid), t.tgenabled)
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE NOT t.tgisinternal
      AND (c.relnamespace = 'public'::regnamespace OR p.pronamespace = 'public'::regnamespace)`,
  "table grant": `
    SELECT format('%s %s %s', c.relname, COALESCE(r.rolname, 'PUBLIC'), string_agg(x.privilege_type, ',' ORDER BY x.privilege_type))
    FROM pg_class c CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) x
    LEFT JOIN pg_roles r ON r.oid = x.grantee
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm')
      AND (r.rolname IN (${CLIENT_ROLES}) OR x.grantee = 0) AND x.privilege_type <> 'MAINTAIN'
    GROUP BY c.relname, r.rolname`,
  "column grant": `
    SELECT format('%s.%s %s %s', c.relname, a.attname, COALESCE(r.rolname, 'PUBLIC'), string_agg(x.privilege_type, ',' ORDER BY x.privilege_type))
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid CROSS JOIN LATERAL aclexplode(a.attacl) x
    LEFT JOIN pg_roles r ON r.oid = x.grantee
    WHERE c.relnamespace = 'public'::regnamespace AND NOT a.attisdropped
      AND (r.rolname IN (${CLIENT_ROLES}) OR x.grantee = 0)
    GROUP BY c.relname, a.attname, r.rolname`,
  "function grant": `
    SELECT format('%s %s', p.oid::regprocedure, COALESCE(r.rolname, 'PUBLIC'))
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) x
    LEFT JOIN pg_roles r ON r.oid = x.grantee
    WHERE p.pronamespace = 'public'::regnamespace AND (r.rolname IN (${CLIENT_ROLES}) OR x.grantee = 0)
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`,
  realtime: `
    SELECT tablename::text FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public'`,
};

/**
 * @param {{ exec: (sql: string) => string }} scratch
 * @returns {string[]} sorted facts, each written as `kind: detail`
 */
export function catalogFacts(scratch) {
  const facts = [];
  for (const [kind, sql] of Object.entries(FACT_QUERIES)) {
    const rows = JSON.parse(
      scratch.exec(`SELECT COALESCE(json_agg(f), '[]') FROM (${sql}) AS q(f)`),
    );
    for (const row of rows) facts.push(`${kind}: ${row}`);
  }
  return facts.sort();
}

/** Counts per kind, for a receipt that shows the comparison was not empty. */
export function countFacts(facts) {
  const counts = Object.fromEntries(Object.keys(FACT_QUERIES).map((kind) => [kind, 0]));
  for (const fact of facts) counts[fact.slice(0, fact.indexOf(": "))] += 1;
  return counts;
}

/** @returns {{ onlyInA: string[]; onlyInB: string[] }} */
export function diffFacts(a, b) {
  const inA = new Set(a);
  const inB = new Set(b);
  return { onlyInA: a.filter((f) => !inB.has(f)), onlyInB: b.filter((f) => !inA.has(f)) };
}
