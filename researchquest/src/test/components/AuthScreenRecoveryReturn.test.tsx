import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AuthScreen } from "../../components/auth/AuthScreen";
import { recoveryReturnLabel } from "../../lib/recoveryReturn";

describe("recoveryReturnLabel", () => {
  it("names supported workspace destinations only", () => {
    expect(recoveryReturnLabel("/tasks")).toBe("Tasks");
    expect(recoveryReturnLabel("/papers/abc")).toBe("Papers");
    expect(recoveryReturnLabel("/")).toBeNull();
    expect(recoveryReturnLabel("/nope")).toBeNull();
    expect(recoveryReturnLabel("/tasks/a/b")).toBeNull();
  });
});

describe("AuthScreen recovery return journey", () => {
  afterEach(() => window.history.replaceState({}, "", "/"));

  it("keeps a valid study link open in this tab and says how to continue", () => {
    window.history.replaceState(
      {},
      "",
      "/tasks?source=learning-platform&title=Read",
    );
    render(<AuthScreen />);
    const link = screen.getByRole("link", { name: "Recover access" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAttribute("href", "https://lp.arudchayan.com/login/?mode=recover");
    expect(
      screen.getByText(/Recovery opens in a new tab\..*continue to Tasks\./),
    ).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe(
      "/tasks?source=learning-platform&title=Read",
    );
  });

  it("ignores unsupported destinations", () => {
    window.history.replaceState({}, "", "/evil/path");
    render(<AuthScreen />);
    expect(screen.queryByText(/Recovery opens in a new tab/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Recover access" })).toHaveAccessibleDescription(
      "Reset your password on Learning Atlas, then return here. Your email and password work on both sites.",
    );
  });
});
