import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

describe("App.tsx KMAS deferred merge guard", () => {
  it("sets the KMAS one-shot latch only when the deferred request begins", () => {
    const appSource = readFileSync(join(process.cwd(), "apps/web/src/app/App.tsx"), "utf8");
    const runIndex = appSource.indexOf("const run = () =>");
    const latchIndex = appSource.indexOf("kmasEntryMergeStarted = true", runIndex);
    expect(runIndex).toBeGreaterThan(-1);
    expect(latchIndex).toBeGreaterThan(runIndex);
  });
});
