import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareFunctionSettings,
  fetchDeployed,
  formatFunctionReport,
  parseFunctionContract,
} from "../../../scripts/lib/function-settings.mjs";

const contract = parseFunctionContract(readFileSync("../supabase/config.toml", "utf8"));
const current = [
  { slug: "api", verify_jwt: false, version: 12 },
  { slug: "fetch-paper", verify_jwt: true, version: 4 },
  { slug: "deep-research", verify_jwt: true, version: 3 },
  { slug: "create-admin-user", verify_jwt: true, version: 9 },
  { slug: "delete-account", verify_jwt: true, version: 2 },
];

describe("function settings receipt", () => {
  it("reads the checked-in contract", () => {
    expect(contract.api.verifyJwt).toBe(false);
    expect(contract["create-admin-user"].verifyJwt).toBe(true);
    expect(Object.keys(contract)).toHaveLength(5);
  });

  it("passes when deployed modes match", () => {
    expect(compareFunctionSettings(contract, current).status).toBe("pass");
  });

  it("names the function with current vs expected mode for old settings, without credentials", () => {
    const old = current.map((f) => (f.slug === "create-admin-user" ? { ...f, verify_jwt: false, secret: "sb_secret_x" } : f));
    const report = compareFunctionSettings(contract, { functions: old });
    expect(report.status).toBe("fail");
    const text = formatFunctionReport(report);
    expect(text).toContain("[fail] create-admin-user: current verify_jwt=false, expected verify_jwt=true");
    expect(text).not.toContain("sb_secret_x");
    expect(report.functions.filter((r) => r.status === "fail")).toHaveLength(1);
  });

  it("fails missing and undeclared functions", () => {
    const report = compareFunctionSettings(contract, [...current.filter((f) => f.slug !== "api"), { slug: "rogue", verify_jwt: false }]);
    expect(report.functions.find((r) => r.slug === "api")).toMatchObject({ status: "fail", actual: "not deployed" });
    expect(report.functions.find((r) => r.slug === "rogue")).toMatchObject({ status: "fail", note: "undeclared function" });
  });

  it("rejects malformed deployed data", () => {
    expect(() => compareFunctionSettings(contract, { nope: 1 })).toThrow(/array/);
  });

  it("fetches with GET only and keeps the token out of results", async () => {
    const seen: { method?: string; auth?: string } = {};
    const server = createServer((req, res) => {
      seen.method = req.method;
      seen.auth = req.headers.authorization;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(current));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/functions`;
      const json = await fetchDeployed(url, { token: "tok" });
      expect(seen).toEqual({ method: "GET", auth: "Bearer tok" });
      expect(JSON.stringify(compareFunctionSettings(contract, json))).not.toContain("tok");
      await expect(fetchDeployed("http://example.com/x")).rejects.toThrow(/https/);
    } finally {
      server.close();
    }
  });

  it("CLI exits 1 on old settings and 0 on matching ones", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "rq-fn-"));
    try {
      const good = path.join(dir, "good.json");
      const bad = path.join(dir, "bad.json");
      writeFileSync(good, JSON.stringify(current));
      writeFileSync(bad, JSON.stringify(current.map((f) => (f.slug === "fetch-paper" ? { ...f, verify_jwt: false } : f))));
      execFileSync("node", ["scripts/check-function-settings.mjs", "--actual", good]);
      const r = spawnSync("node", ["scripts/check-function-settings.mjs", "--actual", bad], { encoding: "utf8" });
      expect(r.status).toBe(1);
      expect(r.stdout).toContain("fetch-paper");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
