type Row = Record<string, unknown>;

/** Splits `a,and(b,c)` on the commas outside parentheses. */
const terms = (list: string) => list.match(/(?:[^,(]|\([^)]*\))+/g) ?? [];

function matches(row: Row, term: string): boolean {
  if (term.startsWith("and(")) return terms(term.slice(4, -1)).every((part) => matches(row, part));
  const [, column = "", operator, raw = ""] = /^(\w+)\.(\w+)\.(.*)$/.exec(term) ?? [];
  const value = raw.replace(/^"(.*)"$/, "$1");
  const actual = row[column] ?? null;
  if (operator === "is") return actual === null;
  if (actual === null) return false;
  if (operator === "eq") return actual === value;
  if (operator === "lt") return actual < value;
  if (operator === "gt") return actual > value;
  throw new Error(`Unsupported filter: ${term}`);
}

/**
 * Answers list reads from in-memory rows the way PostgREST does, including its
 * silent `max-rows` cap: a longer answer is cut, and only the count tells.
 */
export function tableReads(tables: Record<string, Row[]>, maxRows = 1_000) {
  const requests: { table: string; returned: number }[] = [];
  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    let limit = Infinity;
    let counted = false;
    const orders: { column: string; sign: number }[] = [];
    const query: Record<string, unknown> = {
      select: (_columns: string, options?: { count?: string }) => { counted = options?.count === "exact"; return query; },
      eq: (column: string, value: unknown) => { rows = rows.filter((row) => row[column] === value); return query; },
      gt: (column: string, value: string) => { rows = rows.filter((row) => (row[column] as string) > value); return query; },
      gte: () => query,
      lte: () => query,
      or: (list: string) => { rows = rows.filter((row) => terms(list).some((term) => matches(row, term))); return query; },
      order: (column: string, { ascending }: { ascending: boolean }) => { orders.push({ column, sign: ascending ? 1 : -1 }); return query; },
      limit: (size: number) => { limit = size; return query; },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (done: (value: unknown) => unknown, failed?: (error: unknown) => unknown) => {
        rows.sort((a, b) => {
          for (const { column, sign } of orders) {
            const [left, right] = [String(a[column]), String(b[column])];
            if (left !== right) return left < right ? -sign : sign;
          }
          return 0;
        });
        const data = rows.slice(0, Math.min(limit, maxRows));
        requests.push({ table, returned: data.length });
        return Promise.resolve({ data, count: counted ? rows.length : null, error: null }).then(done, failed);
      },
    };
    return query;
  };
  return { from, requests };
}
