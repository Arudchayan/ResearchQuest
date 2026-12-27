import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { KeepAlivePanes } from "../../../components/layout/KeepAlivePanes";

const panes = (view: string) => <KeepAlivePanes currentView={view} notes={<input aria-label="Draft" />} focus={<p>Timer</p>} />;

it("mounts a view on its first visit and keeps what was typed in it while it is away", () => {
  const { rerender } = render(panes("papers"));
  expect(screen.queryByLabelText("Draft")).not.toBeInTheDocument();
  rerender(panes("notes"));
  fireEvent.change(screen.getByLabelText("Draft"), { target: { value: "half a thought" } });
  rerender(panes("tasks"));
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Draft").closest("[inert]")).not.toBeNull();
  rerender(panes("notes"));
  expect(screen.getByRole("textbox")).toHaveValue("half a thought");
  expect(screen.queryByText("Timer")).not.toBeInTheDocument();
});
