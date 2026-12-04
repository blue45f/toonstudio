// Run manually after building the native example:
// pnpm exec tsx crates/studio-glb-envelope/parity.ts <path-to-inspect>
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
  validateStudioBg3dGlb,
} from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-glb-validation";

const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
function jsonPayload(text: string): Uint8Array {
  return new TextEncoder().encode(text.padEnd(Math.ceil(text.length / 4) * 4, " "));
}
const root = new TextEncoder().encode('{"asset":{"version":"2.0"}} ');
const json = { kind: JSON_CHUNK, payload: root };
const bin = { kind: BIN_CHUNK, payload: new Uint8Array(4) };
const digest = "a".repeat(64);

function build(...chunks: readonly { kind: number; payload: Uint8Array }[]): Uint8Array {
  const length = chunks.reduce((total, chunk) => total + 8 + chunk.payload.length, 12);
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, length, true);
  let offset = 12;
  for (const { kind, payload } of chunks) {
    view.setUint32(offset, payload.length, true);
    view.setUint32(offset + 4, kind, true);
    bytes.set(payload, offset + 8);
    offset += payload.length + 8;
  }
  return bytes;
}
function rewrite(bytes: Uint8Array, offset: number, word: number): Uint8Array {
  const copy = Uint8Array.from(bytes);
  new DataView(copy.buffer).setUint32(offset, word, true);
  return copy;
}
const base = build(json);
const withBinJson = {
  kind: JSON_CHUNK,
  payload: jsonPayload('{"asset":{"version":"2.0"},"buffers":[{"byteLength":4}]}'),
};
const binStart = 28 + withBinJson.payload.length;
const withBin = build(withBinJson, bin);
const cases = [
  ["JSON only", base, 256, "ok 20:48 -"],
  ["JSON + BIN", withBin, 256, `ok 20:${binStart - 8} ${binStart}:${binStart + 4}`],
  ["truncated header", base.slice(0, 19), 256, "truncated-header"],
  ["magic", rewrite(base, 0, 0), 256, "invalid-magic"],
  ["version", rewrite(base, 4, 1), 256, "unsupported-version"],
  ["length", rewrite(base, 8, base.length + 4), 256, "declared-length-mismatch"],
  ["alignment", rewrite(base, 12, 5), 256, "invalid-chunk-alignment"],
  ["bounds", rewrite(base, 12, 32), 256, "invalid-chunk-bounds"],
  ["short trailing header", rewrite(withBin.slice(0, binStart - 4), 8, binStart - 4), 256, "invalid-chunk-bounds"],
  ["JSON must come first", build(bin, json), 256, "missing-json-chunk"],
  ["repeated JSON", build(json, json), 256, "duplicate-json-chunk"],
  ["repeated BIN", build(json, bin, bin), 256, "duplicate-bin-chunk"],
  ["unknown following chunk", build(json, { ...bin, kind: 0 }), 256, "unsupported-chunk-type"],
  ["custom JSON budget", base, root.length - 1, "json-chunk-too-large"],
  ["exact custom JSON budget", base, root.length, "ok 20:48 -"],
] as const;

async function main() {
  const binary = process.argv[2];
  assert.ok(binary, "Pass the path to the built native inspect example");
  for (const [label, bytes, limit, expected] of cases) {
    const result = await validateStudioBg3dGlb(bytes, {
      declared: { byteSize: bytes.length, sha256: digest },
      cumulative: { usedBytes: 0, maximumBytes: 1024 },
      profile: "desktop",
      budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
      maxJsonBytes: limit,
      digest: async () => digest,
    });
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
