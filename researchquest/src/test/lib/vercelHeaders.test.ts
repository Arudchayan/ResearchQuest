import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Rule = {
  source: string;
  headers: { key: string; value: string }[];
};

const { headers: vercel } = JSON.parse(
  readFileSync("vercel.json", "utf8"),
) as { headers: Rule[] };
const apacheConfig = readFileSync(
  "public/.htaccess",
  "utf8",
);
const apache = [...apacheConfig.matchAll(
  /^\s*Header always set ([\w-]+) "([^"]+)"(?: "expr=%\{REQUEST_URI\} =~ m#\^(.*)\$#")?$/gm,
)].map(([, key, value, source]) => ({
  source: source ?? "/(.*)",
  headers: [{ key, value }],
}));

const globalSource = "/(.*)";
const assetSource = "/assets/(.*)";
const shellSamples = ["/", "/index.html", "/notes", "/notes/a0b1", "/papers/", "/not-a-known-route"];
const publicSamples = ["/icon-192.png", "/icon-512.png", "/icons/social.png", "/robots.txt", "/favicon.ico"];
const cache = "Cache-Control";
const corp = "Cross-Origin-Resource-Policy";
const revalidate = "public, max-age=0, must-revalidate";
const immutable = "public, max-age=31536000, immutable";

function headersAt(rules: Rule[], path: string) {
  return Object.fromEntries(
    rules.filter(({ source }) => new RegExp(`^${source}$`).test(path))
      .flatMap(({ headers }) => headers.map(({ key, value }) => [key.toLowerCase(), value])),
  );
}

function entries(rules: Rule[]) {
  return rules.flatMap(({ source, headers }) =>
    headers.map(({ key, value }) => [source, key, value]),
  ).sort();
}

describe("deployment header contract", () => {
  it("requires the global security headers and at least one year of HSTS", () => {
    const globals = Object.fromEntries(
      vercel.find(({ source }) => source === globalSource)?.headers
        .map(({ key, value }) => [key, value]) ?? [],
    );
    expect(globals).toMatchObject({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
      "Cross-Origin-Opener-Policy": "same-origin",
      [cache]: revalidate,
    });
    const hsts = globals["Strict-Transport-Security"] ?? "";
    expect(Number(/^max-age=(\d+)(?:;|$)/.exec(hsts)?.[1])).toBeGreaterThanOrEqual(31_536_000);
    expect(hsts).toContain("includeSubDomains");
    expect(hsts).toContain("preload");
    expect(globals[corp]).toBeUndefined();
  });

  it("makes only hashed assets immutable and keeps the public shell fresh", () => {
    expect(vercel.filter(({ headers }) =>
      headers.some(({ key }) => key.toLowerCase() === cache.toLowerCase()),
    ).map(({ source }) => source)).toEqual([globalSource, assetSource]);

    for (const rules of [vercel, apache]) {
      expect(headersAt(rules, "/assets/index-P6r6.js")[cache.toLowerCase()]).toBe(immutable);
      for (const path of [...shellSamples, ...publicSamples, "/assets-old/index.js"]) {
        expect(headersAt(rules, path)[cache.toLowerCase()]).toBe(revalidate);
      }
    }
  });

  it("scopes CORP to the app shell without restricting static assets or share images", () => {
    for (const rules of [vercel, apache]) {
      for (const path of shellSamples) {
        expect(headersAt(rules, path)[corp.toLowerCase()]).toBe("same-origin");
      }
      for (const path of [...publicSamples, "/assets/index-P6r6.js"]) {
        expect(headersAt(rules, path)[corp.toLowerCase()]).toBeUndefined();
      }
    }
  });

  it("does not let a later or differently cased rule override global protections", () => {
    const globals = headersAt(vercel.filter(({ source }) => source === globalSource), "/");
    delete globals[cache.toLowerCase()];
    for (const rules of [vercel, apache]) {
      for (const path of [
        ...shellSamples, ...publicSamples, "/assets/index-P6r6.js", "/manifest.webmanifest",
      ]) {
        expect(headersAt(rules, path)).toMatchObject(globals);
      }
    }
  });

  it("mirrors every Vercel header and path rule on Apache", () => {
    // Refuse to silently omit Header directives our narrow Apache parser cannot model.
    expect(apache).toHaveLength([...apacheConfig.matchAll(/^\s*Header\b/gim)].length);
    expect(entries(apache)).toEqual(entries(vercel));
  });
});
