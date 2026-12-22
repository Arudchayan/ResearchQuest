/**
 * Semantic comparison of two OpenAPI documents, reported by method and path.
 *
 * Ignored: server URLs, `info`, prose (summary, description, examples), JSON
 * key order, the order of set-like arrays, and component schemas no operation
 * uses. References are resolved first, so a schema change shows up on every
 * operation it affects.
 */
type Json = Record<string, unknown>;

const HTTP_METHODS = new Set(["delete", "get", "patch", "post", "put"]);
const PROSE = new Set(["summary", "description", "example", "examples"]);
const SET_LIKE = new Set(["required", "enum", "type"]);

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolve(document: Json, reference: string): unknown {
  return reference.replace(/^#\//, "").split("/").reduce<unknown>(
    (node, part) => isRecord(node) ? node[part] : undefined,
    document,
  );
}

function normalize(
  document: Json,
  value: unknown,
  key = "",
  seen: string[] = [],
): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) => normalize(document, item, "", seen));
    if (key === "parameters") {
      const name = (item: unknown) =>
        isRecord(item) ? `${item.in} ${item.name}` : "";
      return Object.fromEntries(items.map((item) => [name(item), item]));
    }
    return SET_LIKE.has(key) ? items.map(String).sort() : items;
  }
  if (!isRecord(value)) return value;
  if (typeof value.$ref === "string") {
    if (seen.includes(value.$ref)) return { recursive: value.$ref };
    const target = resolve(document, value.$ref);
    return target === undefined
      ? { unresolved: value.$ref }
      : normalize(document, target, key, [...seen, value.$ref]);
  }
  // Inside `properties` the keys are field names, so "description" is a field.
  const names = key === "properties";
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name]) => names || !PROSE.has(name))
      .map(([name, entry]) => [
        name,
        normalize(document, entry, names ? "" : name, seen),
      ]),
  );
}

function operations(document: unknown, label: string): Map<string, unknown> {
  if (!isRecord(document) || !isRecord(document.paths)) {
    throw new Error(`${label} is not an OpenAPI document (no paths)`);
  }
  const found = new Map<string, unknown>();
  for (const [path, item] of Object.entries(document.paths)) {
    if (!isRecord(item)) continue;
    for (const [method, operation] of Object.entries(item)) {
      if (!HTTP_METHODS.has(method)) continue;
      found.set(
        `${method.toUpperCase()} ${path}`,
        normalize(document, operation),
      );
    }
  }
  return found;
}

/** Locations where two normalized values differ. Values are never included. */
function changedLocations(a: unknown, b: unknown, at = ""): string[] {
  if (isRecord(a) && isRecord(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()
      .flatMap((key) =>
        changedLocations(a[key], b[key], at ? `${at} > ${key}` : key)
      );
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return a.flatMap((item, index) =>
      changedLocations(item, b[index], `${at}[${index}]`)
    );
  }
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [at];
}

/** One line per operation that differs; empty when the contracts match. */
export function diffContracts(release: unknown, deployed: unknown): string[] {
  const expected = operations(release, "The release contract");
  const actual = operations(deployed, "The deployed response");
  const lines: string[] = [];
  for (const key of [...new Set([...expected.keys(), ...actual.keys()])].sort()) {
    if (!actual.has(key)) lines.push(`missing from deployment: ${key}`);
    else if (!expected.has(key)) lines.push(`not in release: ${key}`);
    else {
      const changes = changedLocations(expected.get(key), actual.get(key));
      if (changes.length > 0) {
        const more = changes.length > 5 ? ` (+${changes.length - 5} more)` : "";
        lines.push(`changed: ${key} at ${changes.slice(0, 5).join("; ")}${more}`);
      }
    }
  }
  return lines;
}
