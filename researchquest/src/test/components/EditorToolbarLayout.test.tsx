import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorToolbar } from "../../components/editor/sub-components/EditorToolbar";
import type { ViewMode } from "../../components/editor/hooks/useMarkdownEditor";

function Harness() {
  const [viewMode, setViewMode] = useState<ViewMode>("split");
  return (
    <EditorToolbar
      previewRef={{ current: null }}
      onJump={vi.fn()}
      applyFormatting={vi.fn()}
      handleCopyMarkdown={vi.fn()}
      handleCopyRichText={vi.fn()}
      openLinkDialog={vi.fn()}
      setCitationPickerOpen={vi.fn()}
      handleExport={vi.fn()}
      handlePrint={vi.fn()}
      handleFind={vi.fn()}
      insertCodeBlock={vi.fn()}
      isZenMode={false}
      toggleZenMode={vi.fn()}
      viewMode={viewMode}
      setViewMode={setViewMode}
    />
  );
}

describe("Editor layout radio group", () => {
  it("exposes exactly one checked radio and a roving tab stop", () => {
    render(<Harness />);
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
  });

  it("moves selection and focus with wrapping arrow keys", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    screen.getByRole("radio", { name: "Split" }).focus();

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Preview" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Preview" })).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Edit" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Edit" })).toHaveFocus();

    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "Preview" })).toBeChecked();
  });
});
