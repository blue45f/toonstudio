import { suiteSource } from "./lib/ci-suite-source.mjs";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parse } from "yaml";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
test("the full creator typecheck retains the established core heap budget and all validation stages", () => {
  const workflow = suiteSource("creator-promotion-validation");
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
  const typecheckJob = parse(workflow).jobs["types-and-components"];
  expect(typecheckJob["runs-on"]).toBe("ubuntu-latest");
  expect(typecheckJob["timeout-minutes"]).toBe(150);
  expect(typecheckJob.steps.some(({ run }) => run === "pnpm run typecheck")).toBe(true);
});
