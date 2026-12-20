import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthScreen } from "../../components/auth/AuthScreen";
import { mockSupabaseClient } from "../mocks/supabase";

function submit() {
  fireEvent.change(screen.getByLabelText(/^Email$/i), {
    target: { value: "scholar@university.edu" },
  });
  fireEvent.change(screen.getByLabelText(/^Password$/i), {
    target: { value: "correct horse" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Sign In$/i }));
}

describe("AuthScreen sign-in outage guidance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("offers a connection retry after a transport failure", async () => {
    mockSupabaseClient.auth.signInWithPassword
      .mockResolvedValueOnce({
        data: {},
        error: { name: "AuthRetryableFetchError", message: "Failed to fetch", status: 0 },
      })
      .mockResolvedValueOnce({ data: {}, error: null });
    render(<AuthScreen />);
    submit();
    expect(await screen.findByText(/couldn't reach the sign-in service/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry connection" }));
    await waitFor(() =>
      expect(mockSupabaseClient.auth.signInWithPassword).toHaveBeenCalledTimes(2),
    );
    expect(screen.queryByText(/couldn't reach/i)).not.toBeInTheDocument();
  });

  it("shows a wait state while the provider throttles sign-in", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockSupabaseClient.auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: { name: "AuthApiError", message: "Request rate limit reached", status: 429, code: "over_request_rate_limit" },
    });
    render(<AuthScreen />);
    submit();
    expect(await screen.findByText(/Too many sign-in attempts/i)).toBeInTheDocument();
    expect(screen.getByText("You can try again in 30s.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Sign In$/i })).toBeDisabled();
    for (let second = 0; second < 30; second += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    expect(screen.getByRole("button", { name: /^Sign In$/i })).toBeEnabled();
    expect(screen.queryByText(/You can try again in/)).not.toBeInTheDocument();
  });

  it("keeps the existing invalid-credentials message without retry or wait UI", async () => {
    mockSupabaseClient.auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: { name: "AuthApiError", message: "Invalid login credentials", status: 400 },
    });
    render(<AuthScreen />);
    submit();
    expect(
      await screen.findByText("Invalid email or password. Please try again."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry connection" })).not.toBeInTheDocument();
    expect(screen.queryByText(/try again in/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Sign In$/i })).toBeEnabled();
  });
});
