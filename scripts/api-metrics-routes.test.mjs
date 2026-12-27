import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("Rust 요청 집계에 모든 HTTP와 SSE 경로 템플릿이 있다", () => {
  const inventory = JSON.parse(execFileSync(process.execPath, [
    fileURLToPath(new URL("./replay-api-contract-diff.mjs", import.meta.url)), "--inventory",
  ], { encoding: "utf8" }));
  const file = new URL("../crates/toonstudio-core-api/src/http_metrics/routes.txt", import.meta.url);
  const routes = new Set(readFileSync(file, "utf8").trim().split(/\r?\n/u));
  const missing = inventory.filter(({ route }) => route && !routes.has(route));
  assert.deepEqual(missing.map(({ route }) => route), []);
});
