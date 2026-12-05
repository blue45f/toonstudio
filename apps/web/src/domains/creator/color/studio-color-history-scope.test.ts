import { describe, expect, it } from "vitest";

import {
  readStudioColorHistoryScope,
  resetStudioColorHistoryScopeForTests,
  setStudioColorHistoryScope,
  studioRecentColorOwnerScope,
} from "./studio-color-history-scope";

describe("color history scope", () => {
  it("keeps a work's colors apart from the shared account history", () => {
    resetStudioColorHistoryScopeForTests();
    expect(studioRecentColorOwnerScope({
      workspaceScope: "user-a",
      scope: "global",
      workId: "work-1",
    })).toBe("user-a");
    expect(studioRecentColorOwnerScope({
      workspaceScope: "user-a",
      scope: "document",
      workId: "work-1",
    })).toBe("user-a:work:work-1");
    expect(studioRecentColorOwnerScope({
      workspaceScope: "user-a",
      scope: "document",
      workId: null,
    })).toBe("user-a");
    setStudioColorHistoryScope("document");
    expect(readStudioColorHistoryScope()).toBe("document");
    resetStudioColorHistoryScopeForTests();
    expect(readStudioColorHistoryScope()).toBe("global");
  });
});
