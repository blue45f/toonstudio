import { suiteSource } from "./lib/ci-suite-source.mjs";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parse } from "yaml";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
test("the full creator typecheck retains the established core heap budget and all validation stages", () => {
  const workflow = suiteSource("creator-promotion-validation");
  const core = read("../.github/workflows/ci.yml");
  const canonical = parse(core).jobs.typecheck;
  const typecheckJob = parse(workflow).jobs["types-and-components"];
  const types = typecheckJob.steps.find(({ run }) => run === "pnpm run typecheck");
  expect(types).toBeDefined();
  expect(types.env.NODE_OPTIONS).toBe(canonical.env.NODE_OPTIONS);
  expect(types.env.NODE_OPTIONS).toBe("--max-old-space-size=12288");
  // Keep the independent domain's budget; do not accidentally match the manual Core harness.
  expect(types.env.TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES).toBe("3145728");
  expect(canonical.env.TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES).toBeUndefined();
  expect(canonical.env.TOONSTUDIO_TYPECHECK_ENGINE).toBe("tsgo");
  expect(canonical.env.TOONSTUDIO_TSGO_PINNED_STABLE).toBe("1");
  expect(workflow).not.toContain("pnpm exec tsc --noEmit");
  for (const stage of [
    "run: pnpm run typecheck",
    "pnpm exec vitest run packages/contracts/src/collaboration.test.ts",
    "pnpm exec playwright test --config config/playwright/playwright.creator-hub.config.ts",
  ]) expect(workflow).toContain(stage);
  expect(typecheckJob["runs-on"]).toBe("ubuntu-latest");
  expect(typecheckJob["timeout-minutes"]).toBe(150);
  expect(typecheckJob.steps.some(({ run }) => run === "pnpm run typecheck")).toBe(true);
});
