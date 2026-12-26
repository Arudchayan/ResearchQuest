// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { exportData } from "../../utils/export";
import { MAX_FILE_SIZE_BYTES } from "../../utils/security";

vi.mock("../../lib/supabase", () => ({
  supabase: { from: () => ({ select: () => ({ eq: async () => ({ data: [] }) }) }) },
}));

afterEach(() => vi.restoreAllMocks());

it("downloads exactly 5 MiB of UTF-8 JSON and rejects one additional byte", async () => {
  const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const note = {
    id: "n", user_id: "u", title: "t", markdown_body: "", tags: [],
    created_at: "", updated_at: "", linked_entity_ids: [],
  };
  const input = { userId: "u", user: null, notes: [note], papers: [], tasks: [], ideas: [], topics: [] };
  await exportData(input);
  const overhead = (createUrl.mock.calls[0][0] as Blob).size;
  const room = MAX_FILE_SIZE_BYTES - overhead;
  note.markdown_body = "🌱".repeat(Math.floor(room / 4)) + "a".repeat(room % 4);
  await exportData(input);
  expect((createUrl.mock.calls[1][0] as Blob).size).toBe(MAX_FILE_SIZE_BYTES);
  note.markdown_body += "a";
  await expect(exportData(input)).rejects.toThrow("5 MiB restore limit");
  expect(createUrl).toHaveBeenCalledTimes(2);
});
