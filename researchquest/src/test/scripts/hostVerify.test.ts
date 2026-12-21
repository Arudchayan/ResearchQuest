import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { expectedHeaders, formatHostReport, normalizeHost, verifyHosting, verifyHosts } from "../../../scripts/lib/host-verify.mjs";

const OLD = "1".repeat(40);
const NEW = "2".repeat(40);
const LOCK = "9".repeat(64);
const servers: Server[] = [];

async function host(handler: Parameters<typeof createServer>[1]) {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const identityHost = (commit: string) =>
  host((req, res) => {
    if (req.url === "/build-identity.json") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ commit, lockfileSha256: LOCK, receiptId: "rid" + commit[0], secret: "leak" }));
    } else {
      res.statusCode = 404;
      res.end("nope");
    }
  });

afterEach(() => servers.splice(0).forEach((s) => s.close()));

describe("verifyHosts (build identity)", () => {
  it("passes when both hosts serve the expected commit", async () => {
    const report = await verifyHosts([await identityHost(NEW), await identityHost(NEW).then((h) => h + "/")], { expectCommit: NEW });
    expect(report.status).toBe("pass");
    expect(report.hosts.every((h) => h.checks[0].status === "pass")).toBe(true);
  });

  it("fails a mismatched host and shows both safe identities", async () => {
    const stale = await identityHost(OLD);
    const fresh = await identityHost(NEW);
    const report = await verifyHosts([fresh, stale], { expectCommit: NEW });
    expect(report.status).toBe("fail");
    const text = formatHostReport(report);
    expect(text).toContain(`commit ${NEW}`);
    expect(text).toContain(`commit ${OLD}`);
    expect(text).toContain(`${stale}`);
    expect(text).toMatch(/hosts-agree/);
    expect(text).not.toContain("leak");
  });

  it("fails a host that serves the SPA fallback instead of an identity", async () => {
    const spa = await host((_req, res) => {
      res.setHeader("content-type", "text/html");
      res.end("<!doctype html><div id=root></div>");
    });
    const report = await verifyHosts([spa], { expectCommit: NEW });
    expect(report.status).toBe("fail");
    expect(report.hosts[0].checks[0].detail).toMatch(/not a valid build identity/);
  });

  it("reports skipped (not passed) when no expected commit is supplied", async () => {
    const report = await verifyHosts([await identityHost(NEW)], {});
    expect(report.status).toBe("skipped");
  });

  it("rejects non-http hosts and embedded credentials", () => {
    expect(() => normalizeHost("ftp://x")).toThrow(/http/);
    expect(() => normalizeHost("https://u:p@example.com")).toThrow(/credentials/);
    expect(() => normalizeHost("not a url")).toThrow(/invalid host/);
  });
});

describe("verifyHosts (hosting boundary)", () => {
  const config = JSON.parse(readFileSync("vercel.base.json", "utf8"));
  const shell = '<!doctype html><div id="root"></div><script type="module" src="/assets/index-abc.js"></script>';
  const site = (opts: { missing?: string; spa404?: boolean } = {}) =>
    host((req, res) => {
      const url = req.url ?? "/";
      if (url === "/build-identity.json") {
        res.setHeader("content-type", "application/json");
        return void res.end(JSON.stringify({ commit: NEW, lockfileSha256: LOCK, receiptId: "r" }));
      }
      const isAsset = url.startsWith("/assets/");
      if (!isAsset && opts.spa404 && url !== "/") {
        res.statusCode = 404;
        return void res.end("Not Found");
      }
      for (const [key, value] of Object.entries(expectedHeaders(config, url).exact)) {
        if (key !== opts.missing) res.setHeader(key, value);
      }
      res.setHeader("content-security-policy", "default-src 'self'");
      res.setHeader("content-type", isAsset ? "text/javascript" : "text/html");
      res.end(isAsset ? "console.log(1)" : shell);
    });
  const deepLink = "/topics/topic-ai-agents";

  it("passes a host with correct headers, rewrite and asset caching", async () => {
    const h = await site();
    const report = await verifyHosts([h], { expectCommit: NEW, config, routes: ["/", deepLink] });
    expect(report.hosts[0].checks.map((c) => c.status)).toEqual(["pass", "pass", "pass", "pass"]);
    expect(report.status).toBe("pass");
  });

  it("fails an unexpected plain 404 naming the host and route", async () => {
    const h = await site({ spa404: true });
    const report = await verifyHosts([h], { expectCommit: NEW, config, routes: ["/", deepLink] });
    expect(report.status).toBe("fail");
    const failed = report.hosts[0].checks.find((c) => c.status === "fail")!;
    expect(failed.route).toBe(deepLink);
    expect(failed.detail).toContain(`${h}${deepLink}`);
    expect(failed.detail).toContain("HTTP 404");
  });

  it("fails a missing header with host and route", async () => {
    const h = await site({ missing: "x-frame-options" });
    const report = await verifyHosts([h], { expectCommit: NEW, config, routes: [deepLink] });
    const failed = report.hosts[0].checks.find((c) => c.status === "fail")!;
    expect(failed.detail).toContain(`${h}${deepLink}`);
    expect(failed.detail).toContain("missing x-frame-options");
  });

  it("skips asset checks when no asset is discoverable", async () => {
    const h = await host((_req, res) => {
      res.setHeader("content-type", "text/html");
      res.end('<div id="root"></div>');
    });
    const checks = await verifyHosting(h, { config, routes: ["/"] });
    expect(checks.at(-1)).toMatchObject({ name: "asset", status: "skipped" });
  });
});
