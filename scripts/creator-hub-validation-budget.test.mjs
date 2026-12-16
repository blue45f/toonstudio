import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
test("the full creator typecheck retains the established core heap budget and all validation stages", () => {
  const workflow = read("../.github/workflows/creator-promotion-validation.yml");
  const core = read("../.github/workflows/ci.yml");
  const heap = (text) => text.match(/NODE_OPTIONS: --max-old-space-size=(\d+)/u)?.[1];
  expect(heap(workflow)).toBe(heap(core));
  expect(heap(workflow)).toBe("12288");
  const shardBytes = (text) => text.match(/TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES: '(\d+)'/u)?.[1];
  expect(shardBytes(workflow)).toBe(shardBytes(core));
  expect(workflow).not.toContain("pnpm exec tsc --noEmit");
  for (const stage of [
    "run: pnpm run typecheck",
    "pnpm exec vitest run packages/contracts/src/collaboration.test.ts",
    "pnpm exec playwright test --config config/playwright/playwright.creator-hub.config.ts",
  ]) expect(workflow).toContain(stage);
  const typecheckJob = workflow.split("  types-and-components:")[1]?.split("    steps:")[0];
  expect(typecheckJob).toContain("runs-on: ubuntu-latest");
  expect(typecheckJob).toMatch(/^ {4}timeout-minutes: 150$/mu);
});
