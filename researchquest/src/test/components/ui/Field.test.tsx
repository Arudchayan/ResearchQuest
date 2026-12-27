import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { Field } from "../../../components/ui/Field";
import { Input } from "../../../components/ui/input";

it("ties the label, the hint and the error to the control", () => {
  const { rerender } = render(<Field label="Year" hint="Four digits"><Input /></Field>);
  const year = screen.getByRole("textbox", { name: "Year" });
  expect(year).toHaveAccessibleDescription("Four digits");
  expect(year).toBeValid();

  rerender(<Field label="Year" hint="Four digits" error="Use four digits, like 2019."><Input /></Field>);
  expect(year).toBeInvalid();
  expect(year).toHaveAccessibleDescription(/Use four digits, like 2019\./);
});
