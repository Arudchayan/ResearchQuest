// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import { useRecordCount } from "../../hooks/useRecordCount";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import { useShellStore } from "../../store/shellStore";

it("gives a number only when it is one", () => {
  const shell = useShellStore.getState();
  const { result } = renderHook(() => useRecordCount("papers", 1200));
  expect(result.current).toBeNull();
  act(() => shell.beginDataSync("papers"));
  expect(result.current).toBeNull();
  act(() => shell.markDataSynced("papers"));
  expect(result.current).toBe("1,200");
  act(() => useLibraryPagingStore.getState().setPage("papers", { loadOlder: async () => {}, loading: false, done: false, error: null }));
  expect(result.current).toBe("1,200+");
  act(() => shell.setDataSyncError("papers", "Could not load papers"));
  expect(result.current).toBeNull();
});
