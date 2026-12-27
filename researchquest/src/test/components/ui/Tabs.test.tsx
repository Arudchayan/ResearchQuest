import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { TabList, TabPanel } from "../../../components/ui/Tabs";

const tabs = [
  { value: "apa", label: "APA" },
  { value: "mla", label: "MLA" },
  { value: "ris", label: "RIS" },
] as const;

function Formats() {
  const [value, setValue] = useState<(typeof tabs)[number]["value"]>("apa");
  return (
    <>
      <TabList group="format" label="Format" value={value} onChange={setValue} tabs={tabs} />
      <TabPanel group="format" value={value}>Citation in {value}</TabPanel>
    </>
  );
}

const tab = (name: string) => screen.getByRole("tab", { name });

describe("Tabs", () => {
  it("shows the panel of the tab that was clicked, named by it", async () => {
    render(<Formats />);
    expect(screen.getByRole("tablist", { name: "Format" })).toBeInTheDocument();
    await userEvent.click(tab("MLA"));
    expect(tab("MLA")).toHaveAttribute("aria-selected", "true");
    expect(tab("APA")).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tabpanel", { name: "MLA" })).toHaveTextContent("Citation in mla");
  });

  it("is one tab stop, moved by the arrow keys, Home and End", async () => {
    render(<Formats />);
    await userEvent.tab();
    expect(tab("APA")).toHaveFocus();
    for (const [key, name] of [["ArrowRight", "MLA"], ["End", "RIS"], ["ArrowRight", "APA"], ["ArrowLeft", "RIS"], ["Home", "APA"]] as const) {
      await userEvent.keyboard(`{${key}}`);
      expect(tab(name)).toHaveFocus();
      expect(tab(name)).toHaveAttribute("aria-selected", "true");
    }
    await userEvent.tab();
    expect(tab("MLA")).not.toHaveFocus();
  });
});
