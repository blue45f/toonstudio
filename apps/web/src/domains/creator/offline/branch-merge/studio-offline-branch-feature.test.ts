import { describe, expect, it } from "vitest";

import { studioYjsOfflineBranchEnabled } from "./studio-offline-branch-feature";

describe("studio Yjs offline branch feature flag", () => {
  it.each([
    ["1", true],
    ["true", true],
    ["0", false],
    ["false", false],
    [undefined, false],
  ] as const)("maps %s to %s", (value, expected) => {
    expect(studioYjsOfflineBranchEnabled(value)).toBe(expected);
  });
});
