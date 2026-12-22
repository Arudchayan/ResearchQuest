import { expect, it } from "vitest";
import { StorageApiError, StorageClient } from "../../lib/storageUnavailable";

it("explains why Supabase Storage is unavailable", () => {
  expect(() => new StorageClient().from()).toThrow(/Storage is not bundled/);
  expect(new StorageApiError("x")).toBeInstanceOf(Error);
});
