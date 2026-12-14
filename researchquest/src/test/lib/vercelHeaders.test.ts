import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { makeVercelConfig } from "../../../vercel";

const vercel = makeVercelConfig({ VITE_SUPABASE_URL: "https://rq-fixture.supabase.co" });

const apache = readFileSync("public/.htaccess", "utf8");
const baseline = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};
const revalidate = "public, max-age=0, must-revalidate";
const immutable = "public, max-age=31536000, immutable";

function vercelHeaders(path: string): [string, string][] {
  return vercel.headers
    .filter(({ source }) => new RegExp(`^${source}$`).test(path))
    .flatMap(({ headers }) => headers.map(({ key, value }) => [key, value]));
}

function apacheHeaders(path: string): [string, string][] {
  return apache.split("\n").filter((line) => /^\s*Header\b/.test(line)).flatMap((line) => {
    const rule = /^\s*Header always set ([\w-]+) "([^"]+)"(?: "expr=%\{REQUEST_URI\} (=~|!~) m#([^#]+)#")?$/.exec(line);
    if (!rule) throw new Error(`Unexpected Apache header directive: ${line}`);
    const [, key, value, operator, pattern] = rule;
    if (pattern && new RegExp(pattern).test(path) !== (operator === "=~")) return [];
    return [[key, value]];
  });
}

describe("static host response-header contract", () => {
  it("keeps all required site-wide headers and at least one year of HSTS", () => {
    const headers = Object.fromEntries(vercel.headers.find(({ source }) => source === "/(.*)")!
      .headers.map(({ key, value }) => [key, value]));
    const { "Strict-Transport-Security": hsts, ...required } = baseline;
    const { "Strict-Transport-Security": actual, "Content-Security-Policy": csp, ...rest } = headers;
    expect(csp).toContain("frame-ancestors 'none'");
    expect(rest).toEqual(required);
    expect(actual).toMatch(/^max-age=\d+; includeSubDomains; preload$/);
    expect(Number(actual.match(/max-age=(\d+)/)?.[1])).toBeGreaterThanOrEqual(
      Number(hsts.match(/max-age=(\d+)/)?.[1]),
    );
  });

  it.each([
    ["/", true, revalidate],
    ["/index.html", true, revalidate],
    ["/auth/callback", true, revalidate],
    ["/reset-password", true, revalidate],
    ["/papers/example/", true, revalidate],
    ["/assets/index-example.js", false, immutable],
    ["/assets/font.woff2", false, immutable],
    ["/assets/extensionless", false, immutable],
    ["/icon-192.png", false, revalidate],
    ["/og-image.png", false, revalidate],
    ["/manifest.json", false, revalidate],
    ["/404.html", false, revalidate],
  ])("keeps CORP and caching correctly scoped at %s on both hosts", (path, shell, cache) => {
    const response = vercelHeaders(path);
    const apacheResponse = apacheHeaders(path);
    expect(response.filter(([key]) => key === "Content-Security-Policy")).toEqual([
      ["Content-Security-Policy", expect.stringContaining("frame-ancestors 'none'")],
    ]);
    expect(apacheResponse.filter(([key]) => key === "Content-Security-Policy")).toEqual([
      ["Content-Security-Policy", "frame-ancestors 'none'"],
    ]);
    const withoutCsp = (headers: [string, string][]) => headers.filter(([key]) => key !== "Content-Security-Policy");
    const expected = {
      ...baseline,
      "Cache-Control": cache,
      ...(shell ? { "Cross-Origin-Resource-Policy": "same-origin" } : {}),
    };
    expect(withoutCsp(response)).toHaveLength(Object.keys(expected).length);
    expect(Object.fromEntries(withoutCsp(response))).toEqual(expected);
    expect(withoutCsp(apacheResponse).sort()).toEqual(withoutCsp(response).sort());
  });
});
