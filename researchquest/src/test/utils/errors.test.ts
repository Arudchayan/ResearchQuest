import { describe, expect, it } from "vitest";
import {
  classifyAuthError,
  extractFunctionErrorMessage,
  toFriendlyAuthError,
} from "../../utils/errors";

describe("toFriendlyAuthError", () => {
  it("maps invalid login credentials to the existing sign-in copy", () => {
    expect(
      toFriendlyAuthError(
        new Error("Invalid login credentials"),
        "Unable to sign in. Please try again.",
      ),
    ).toBe("Invalid email or password. Please try again.");
  });

  it("maps unconfirmed email to the existing confirm-email copy", () => {
    expect(
      toFriendlyAuthError(
        new Error("Email not confirmed"),
        "Unable to sign in. Please try again.",
      ),
    ).toBe("Please confirm your email address before signing in.");
  });

  it("does not leak raw provider messages such as missing email or phone", () => {
    expect(
      toFriendlyAuthError(
        new Error("missing email or phone"),
        "Unable to sign in. Please try again.",
      ),
    ).toBe("Unable to sign in. Please try again.");
  });

  it("falls back when the error has no usable message", () => {
    expect(toFriendlyAuthError({}, "Unable to send password reset email.")).toBe(
      "Unable to send password reset email.",
    );
  });
});

describe("extractFunctionErrorMessage", () => {
  it("returns the fallback for empty input", () => {
    expect(extractFunctionErrorMessage(null, "fallback")).toBe("fallback");
  });
});

describe("classifyAuthError", () => {
  it("separates transport outages, throttling and credential failures", () => {
    expect(classifyAuthError({ name: "AuthRetryableFetchError", message: "x", status: 0 })).toBe("offline");
    expect(classifyAuthError(new TypeError("Failed to fetch"))).toBe("offline");
    expect(classifyAuthError({ status: 429, message: "slow down" })).toBe("throttled");
    expect(classifyAuthError({ code: "over_email_send_rate_limit", message: "x" })).toBe("throttled");
    expect(classifyAuthError({ message: "Invalid login credentials" })).toBe("invalidCredentials");
    expect(classifyAuthError({ message: "Email not confirmed" })).toBe("emailNotConfirmed");
    expect(classifyAuthError({ message: "Database error" })).toBe("other");
  });

  it("uses safe copy that never names the account", () => {
    const text = toFriendlyAuthError({ status: 429, message: "rate limit for a@b.co" }, "fallback");
    expect(text).toMatch(/wait/i);
    expect(text).not.toContain("a@b.co");
    expect(toFriendlyAuthError({ message: "weird" }, "fallback")).toBe("fallback");
  });
});
