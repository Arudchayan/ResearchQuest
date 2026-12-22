import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RouteUnavailableBanner } from "../../components/ui/RouteUnavailable";
import { useRouteLookupStore } from "../../store/routeLookupStore";

describe("RouteUnavailableBanner", () => {
  afterEach(() => {
    useRouteLookupStore.getState().setUnavailable(null);
    window.history.replaceState(null, "", "/");
  });

  it("stays quiet until the lookup for this list has resolved as unavailable", () => {
    useRouteLookupStore.getState().setUnavailable({ resource: "notes", id: "gone" });
    render(<RouteUnavailableBanner resource="papers" hasSelection={false} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("returns to the list from a missing record", () => {
    window.history.replaceState(null, "", "/ideas/gone");
    useRouteLookupStore.getState().setUnavailable({ resource: "ideas", id: "gone" });
    render(<RouteUnavailableBanner resource="ideas" hasSelection={false} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Idea unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Back to ideas" }));
    expect(window.location.pathname).toBe("/ideas");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears once the reader opens another record", () => {
    useRouteLookupStore.getState().setUnavailable({ resource: "papers", id: "gone" });
    const view = render(<RouteUnavailableBanner resource="papers" hasSelection />);
    expect(useRouteLookupStore.getState().unavailable).toBeNull();
    view.rerender(<RouteUnavailableBanner resource="papers" hasSelection={false} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
