import { render, screen, fireEvent } from "@testing-library/react";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import { describe, expect, it, vi } from "vitest";
import { sectionHeadings } from "../../components/editor/sub-components/SectionLinks";
import { headingSlug, rehypeHeadingAnchors } from "../../utils/headingAnchors";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const source = "# Results\n\n## Méthode & *Data*\n\n## Results\n\n## Results\n\n## Results-1\n\n### ???\n";

function renderPreview() {
  return render(
    <ReactMarkdown rehypePlugins={[rehypeSanitize, rehypeHeadingAnchors]} components={sectionHeadings("note-9")}>
      {source}
    </ReactMarkdown>,
  );
}

describe("section anchors (#1140)", () => {
  it("slugs Unicode text and never returns an empty slug", () => {
    expect(headingSlug("Méthode & Data")).toBe("méthode-data");
    expect(headingSlug("???")).toBe("section");
  });

  it("gives every occurrence of a repeated label its own deterministic id", () => {
    const { container, unmount } = renderPreview();
    const ids = () => Array.from(container.querySelectorAll("h1,h2,h3")).map((heading) => heading.id);
    const first = ids();
    expect(first).toEqual([
      "user-content-results",
      "user-content-méthode-data",
      "user-content-results-1",
      "user-content-results-2",
      "user-content-results-1-1",
      "user-content-section",
    ]);
    unmount();
    const again = renderPreview();
    expect(Array.from(again.container.querySelectorAll("h1,h2,h3")).map((heading) => heading.id)).toEqual(first);
  });

  it("copies a link to the chosen occurrence and keeps the heading's own name", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    renderPreview();
    expect(screen.getAllByRole("heading", { name: "Results" })).toHaveLength(3);
    fireEvent.click(screen.getAllByRole("button", { name: "Copy link to section Results" })[1]!);
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/notes/note-9#results-1`);
  });
});
