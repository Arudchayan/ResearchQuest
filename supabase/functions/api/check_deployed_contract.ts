/**
 * Compares the OpenAPI document a deployed gateway serves with the contract in
 * this checkout. The drift check in CI cannot see this: it only compares files
 * in the repository.
 *
 * Run from the repo root, on the commit that was released:
 *   deno run --no-lock --allow-net supabase/functions/api/check_deployed_contract.ts \
 *     https://<staging-ref>.supabase.co/functions/v1/api/v1/openapi.json
 *
 * The endpoint is public; no key is needed or sent. A path to a saved JSON file
 * also works (use --allow-read instead of --allow-net).
 *
 * Exit 0: contracts match. Exit 1: they differ, listed by method and path.
 * Exit 2: the check could not run. It never reports a match in that case.
 */
import { getOpenApiDocument } from "./_shared/openapi.ts";
import { diffContracts } from "./contract_diff.ts";

async function load(source: string): Promise<unknown> {
  if (!/^https?:\/\//.test(source)) {
    return JSON.parse(await Deno.readTextFile(source));
  }
  const response = await fetch(source, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`the server answered ${response.status}`);
  }
  return await response.json();
}

const source = Deno.args[0];
if (!source || Deno.args.length > 1) {
  console.error("Usage: check_deployed_contract.ts <openapi.json URL or file>");
  Deno.exit(2);
}

let differences: string[];
try {
  differences = diffContracts(
    getOpenApiDocument("https://release.invalid"),
    await load(source),
  );
} catch (error) {
  console.error(
    `Deployed contract NOT checked: ${error instanceof Error ? error.message : error}`,
  );
  Deno.exit(2);
}

if (differences.length > 0) {
  console.error(`Deployed contract differs from this release (${differences.length}):`);
  for (const line of differences) console.error(`  - ${line}`);
  Deno.exit(1);
}
console.log("Deployed contract matches this release.");
