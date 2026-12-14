import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("static first-run gate (index.html)", () => {
  const html = readFileSync(
    resolve(__dirname, "../../../index.html"),
    "utf8",
  );

  it("ships an immediately clickable Use demo workspace control before React", () => {
    expect(html).toContain('id="rq-static-gate"');
    expect(html).toContain("Use demo workspace");
    expect(html).toContain('data-rq-demo-entry');
    expect(html).toContain('href="/topics/topic-ai-agents"');
    expect(html).toContain(
      "Four sample topics. Papers, notes, and Focus Studio to explore.",
    );
    expect(html).toContain("Scholar Access");
  });

  it("runs the external demo bootstrap before the module bundle", () => {
    const boot = html.match(/<script\s+src="(\/demo-entry\.js)"\s*><\/script>/);
    const moduleIdx = html.indexOf('type="module"');
    expect(boot?.index).toBeDefined();
    expect(moduleIdx).toBeGreaterThan(boot!.index!);
    const script = readFileSync(resolve(__dirname, "../../../public/demo-entry.js"), "utf8");
    expect(script).toContain('var KEY = "rq_demo_mode"');
    expect(script).toContain('localStorage.setItem(KEY, "1")');
    expect(script).toContain("[data-rq-demo-entry]");
  });
});
