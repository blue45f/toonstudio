import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MODULE_ONBOARDING_GUIDES } from "./module-guides";

function collectSources(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      files.push(...collectSources(path));
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\./.test(entry)) {
      files.push(path);
    }
  }
  return files;
}

describe("module onboarding entry wiring", () => {
  it("connects every catalog module to a real entry screen", () => {
    const srcRoot = join(process.cwd(), "apps/web/src");
    const sources = collectSources(srcRoot)
      .filter((path) => !path.includes("/onboarding/"))
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    for (const moduleId of Object.keys(MODULE_ONBOARDING_GUIDES)) {
      const wired =
        sources.includes(`moduleId="${moduleId}"`) ||
        sources.includes(`"${moduleId}"`);
      expect(wired, `module ${moduleId} has no entry screen`).toBe(true);
    }
    expect(sources).toContain("ModuleOnboardingFor");
  });
});
