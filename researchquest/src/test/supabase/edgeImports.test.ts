/**
 * A deployed edge function resolves its imports at deploy time, and the lockfile
 * is not part of that bundle. Only an exact version makes two deploys of the same
 * commit run the same code.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const functionsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../supabase/functions");
const REMOTE = /(?:from|import)\s*\(?\s*["']((?:https?|npm|jsr):[^"']+)["']/g;
const EXACT = /^(?:npm|jsr):(?:@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+(?:\/|$)/;

const remoteImports = readdirSync(functionsDir, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".ts"))
  .flatMap((file) =>
    [...readFileSync(path.join(functionsDir, file), "utf8").matchAll(REMOTE)].map((match) => `${file}: ${match[1]}`),
  );

describe("edge function imports", () => {
  it("name an exact version", () => {
    expect(remoteImports.length).toBeGreaterThan(0);
    expect(remoteImports.filter((line) => !EXACT.test(line.slice(line.indexOf(": ") + 2)))).toEqual([]);
  });

  it("use one version of each package", () => {
    const packages = remoteImports.map((line) => line.slice(line.indexOf(": ") + 2));
    const names = packages.map((specifier) => specifier.replace(/@\d.*$/, ""));
    expect(new Set(packages).size).toBe(new Set(names).size);
  });
});
