import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

import { build } from "vite";
import { expect } from "vitest";

import { engineeringTalkCiTargetCount } from "./vite-engineering-talk-ci-target-count";

export async function checkProductionCiTargetCount(): Promise<void> {
  const root = resolve(import.meta.dirname, "../../..");
  const entry = resolve(root, "scripts/ci-required-vitest-targets.txt");
  const result = await build({
    configFile: false,
    root,
    logLevel: "silent",
    plugins: [engineeringTalkCiTargetCount(root)],
    build: { write: false, lib: { entry: entry + "?counts", name: "CiTargetCount", formats: ["iife"] } },
  });
  const [bundle] = Array.isArray(result) ? result : [result];
  if (!bundle || !("output" in bundle)) throw new Error("세미나 CI 대상 수 번들이 없습니다.");
  expect(bundle.output).toHaveLength(1);
  const [chunk] = bundle.output;
  if (chunk?.type !== "chunk") throw new Error("세미나 CI 대상 수 엔트리 청크가 없습니다.");
  expect(chunk.code).not.toContain(".test.");
  const count = readFileSync(entry, "utf8").split(/\r?\n/u).filter((line) => line.trim() && !line.trim().startsWith("#")).length;
  expect(chunk.code).not.toContain(".spec.");
  const specs = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "e2e"], {
    cwd: root, encoding: "utf8",
  }).split("\n").filter(path => /\.spec\.(?:ts|mts)$/u.test(path)).length;
  expect(runInNewContext(`${chunk.code}\nCiTargetCount.default`)).toBe(count);
  expect(runInNewContext(`${chunk.code}\nCiTargetCount.playwrightSpecCount`)).toBe(specs);
}
