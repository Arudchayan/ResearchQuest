import { contentSecurityPolicy } from "../../../scripts/content-security-policy";
import { makeVercelConfig } from "../../../vercel";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { VALID_VIEWS } from "../../lib/router";

const canonical = "https://research-quest-wine.vercel.app/";
const projectRoot = resolve(__dirname, "../../..");

describe("index.html production meta", () => {
  const html = readFileSync(resolve(__dirname, "../../../index.html"), "utf8");
  const head = html.slice(
    html.indexOf("<head>"),
    html.indexOf("</head>"),
  );

  it("loads the first-run bootstrap from a same-origin file and permits no inline scripts or eval", () => {
    const policy = head.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/i)?.[1];
    expect(policy?.split(";").map((directive) => directive.trim()).find((directive) => directive.startsWith("script-src "))).toBe("script-src 'self'");
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    expect(scripts).toHaveLength(2);
    for (const [, attrs, body] of scripts) {
      expect(attrs).toMatch(/\bsrc="\/(?!\/)/);
      expect(body.trim()).toBe("");
    }
    expect(html.indexOf('src="/demo-entry.js"')).toBeLessThan(html.indexOf('src="/src/main.tsx"'));
    expect(readFileSync(resolve(projectRoot, "public/demo-entry.js"), "utf8")).toContain("data-rq-demo-entry");
  });

  it("limits both the served CSP and build fallback to the configured backend and Crossref", () => {
    const url = "https://rq-fixture.supabase.co";
    const originDirective = "connect-src 'self' https://api.crossref.org https://rq-fixture.supabase.co wss://rq-fixture.supabase.co";
    const hosted = makeVercelConfig({ VITE_SUPABASE_URL: url }).headers
      .flatMap(rule => rule.headers).find(header => header.key === "Content-Security-Policy")?.value;
    const fallback = contentSecurityPolicy(url);
    expect(hosted?.split("; ")).toContain(originDirective);
    expect(fallback.split("; ")).toContain(originDirective);
    expect(hosted).toContain("frame-ancestors 'none';");
    expect(fallback).not.toContain("frame-ancestors");
    expect(hosted).not.toMatch(/(?:^| )https?:[ ;]|(?:^| )wss?:[ ;]|unsafe-eval|\*/);
    for (const directive of ["base-uri 'self'", "form-action 'self'", "object-src 'none'"]) {
      expect(hosted).toContain(directive);
    }
    expect(() => contentSecurityPolicy("https://rq-fixture.supabase.co/path")).toThrow();
    expect(() => makeVercelConfig({ VERCEL_ENV: "production" })).toThrow("VITE_SUPABASE_URL");
  });

  it("uses a serious production title without gamification marketing", () => {
    expect(head).toContain("<title>ResearchQuest — Research workspace</title>");
    expect(head).not.toMatch(/gamif/i);
  });

  it("ships an honest thin description covering the alpha workspace", () => {
    expect(head).toMatch(
      /<meta name="description" content="[^"]*papers[^"]*notes[^"]*ideas[^"]*tasks[^"]*focus[^"]*" \/>/i,
    );
    expect(head).toMatch(/alpha/i);
  });

  it("uses one public landing URL for Open Graph, the canonical tag and sitemap", () => {
    expect(head).toContain('property="og:type" content="website"');
    expect(head).toContain(
      'property="og:title" content="ResearchQuest — Research workspace"',
    );
    expect(head).toContain('property="og:description"');
    expect(head).toContain(`property="og:url" content="${canonical}"`);
    expect(head.match(/rel="canonical" href="[^"]+"/g)).toEqual([
      `rel="canonical" href="${canonical}"`,
    ]);
    expect(head).not.toContain("https://rq.arudchayan.com/");

    const sitemap = readFileSync(resolve(projectRoot, "public/sitemap.xml"), "utf8");
    expect(sitemap).toContain('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
    expect(sitemap.match(/<loc>[^<]+<\/loc>/g)).toEqual([
      `<loc>${canonical}</loc>`,
    ]);
  });

  it("declares and ships the same accessible PNG for both preview formats", () => {
    const imageUrl = new URL("og-image.png", canonical).href;
    expect(head).toContain(`property="og:image" content="${imageUrl}"`);
    expect(head).toContain('property="og:image:type" content="image/png"');
    expect(head).toContain('property="og:image:width" content="1200"');
    expect(head).toContain('property="og:image:height" content="630"');
    expect(head).toMatch(/property="og:image:alt" content="[^"]+"/);
    expect(head).toContain('name="twitter:card" content="summary_large_image"');
    expect(head).toContain(`name="twitter:image" content="${imageUrl}"`);
    expect(head).toMatch(/name="twitter:image:alt" content="[^"]+"/);

    const png = readFileSync(resolve(projectRoot, "public/og-image.png"));
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(png.subarray(12, 16).toString("ascii")).toBe("IHDR");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(png.length).toBeLessThan(300_000);
  });

  it("points crawlers at the public sitemap and excludes workspace paths", () => {
    const robots = readFileSync(resolve(projectRoot, "public/robots.txt"), "utf8");
    expect(robots).toContain("User-agent: *\nAllow: /\n");
    expect(robots).toContain(`Sitemap: ${canonical}sitemap.xml`);
    expect(robots.match(/^Disallow: .+$/gm)?.sort()).toEqual(
      VALID_VIEWS.map((view) => `Disallow: /${view}`).sort(),
    );
  });
});
