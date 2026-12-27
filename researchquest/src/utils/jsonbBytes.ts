const encoder = new TextEncoder();

/**
 * The size of `value` as the database measures it: `jsonb` text has a space
 * after each `:` and `,` between values. Counting those inside strings too
 * only overestimates.
 */
export function jsonbBytes(value: unknown): number {
  const json = JSON.stringify(value);
  return encoder.encode(json).length + (json.match(/[:,]/g)?.length ?? 0);
}
