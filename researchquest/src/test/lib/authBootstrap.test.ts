import { describe, expect, it } from "vitest";
import { hasStoredSession, isSameAuthIdentity } from "../../lib/authBootstrap";

describe("hasStoredSession", () => {
  it("recognises the session the auth client keeps, and nothing else", () => {
    localStorage.clear();
    localStorage.setItem("rq_theme", "dark");
    expect(hasStoredSession()).toBe(false);
    localStorage.setItem("sb-project-auth-token", "{}");
    expect(hasStoredSession()).toBe(true);
    localStorage.clear();
  });
});

describe("isSameAuthIdentity", () => {
  it("treats matching id and email as the same session identity", () => {
    expect(
      isSameAuthIdentity(
        { id: "user-1", email: "a@test" },
        { id: "user-1", email: "a@test" },
      ),
    ).toBe(true);
  });

  it("treats a new id as a different identity", () => {
    expect(
      isSameAuthIdentity(
        { id: "user-1", email: "a@test" },
        { id: "user-2", email: "a@test" },
      ),
    ).toBe(false);
  });
});
