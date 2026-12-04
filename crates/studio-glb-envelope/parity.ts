// Run manually after building the native example:
// pnpm exec tsx crates/studio-glb-envelope/parity.ts <path-to-inspect>
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import { cases, validateFixture } from "./parity-fixtures";

async function main() {
  const binary = process.argv[2];
  assert.ok(binary, "Pass the path to the built native inspect example");
  for (const [label, bytes, limit, expected] of cases) {
    const result = await validateFixture(bytes, limit);
    const native = spawnSync(binary, [String(limit)], { input: bytes, encoding: "utf8" });
    assert.ifError(native.error);
    assert.equal(native.status, 0, native.stderr);
    assert.equal(native.stdout.trim(), expected, label);
    if (!expected.startsWith("ok ")) {
      assert.equal(result.ok ? "ok" : result.code, expected, label);
    } else {
      assert.equal(result.ok, true, `${label}: ${!result.ok && result.code}`);
      if (result.ok) {
        const [, jsonRange, binRange] = expected.split(" ");
        const rangeLength = (range: string) => {
          if (range === "-") return 0;
          const [start, end] = range.split(":").map(Number);
          return end - start;
        };
        assert.equal(result.metrics.jsonByteSize, rangeLength(jsonRange), label);
        assert.equal(result.metrics.binByteSize, rangeLength(binRange), label);
      }
    }
  }
  console.log(`GLB envelope parity: ${cases.length}/${cases.length}`);
}
void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
