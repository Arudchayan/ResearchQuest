/** Collapse a Postgres format_type() string to the family the app cares about. */
export function typeFamily(type) {
  const t = String(type).toLowerCase();
  if (t.endsWith("[]")) return `${typeFamily(t.slice(0, -2))}[]`;
  if (t.startsWith("character") || t === "text" || t === "citext") return "text";
  if (t.startsWith("timestamp")) return "timestamptz";
  if (t === "integer" || t === "smallint" || t === "bigint") return "integer";
  return t;
}
