import { defaultSchema } from "rehype-sanitize";
import { expect, it } from "vitest";
import * as unused from "../../lib/dependencyUnused";

it("is only read for elements that sanitized notes cannot contain", () => {
  expect(defaultSchema.tagNames).not.toContain("svg");
});

it("reports passkeys as unsupported and explains why", () => {
  expect(unused.browserSupportsWebAuthn()).toBe(false);
  expect(() => unused.getCredential()).toThrow(/Passkeys are not bundled/);
});
