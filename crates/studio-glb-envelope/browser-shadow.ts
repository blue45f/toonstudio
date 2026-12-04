// Browser-only lab module. Nothing in the product imports this entry point.
import { cases, validateFixture } from "./parity-fixtures";

type ShadowExports = Record<
  | "studio_glb_shadow_abi_version"
  | "studio_glb_shadow_capacity"
  | "studio_glb_shadow_begin"
  | "studio_glb_shadow_push"
  | "studio_glb_shadow_finish"
  | "studio_glb_shadow_range",
  (...args: number[]) => number
>;

const PARSER_CODES = [
  "ok", "truncated-header", "invalid-magic", "unsupported-version",
  "declared-length-mismatch", "invalid-chunk-alignment", "invalid-chunk-bounds",
  "missing-json-chunk", "duplicate-json-chunk", "duplicate-bin-chunk",
  "json-chunk-too-large", "unsupported-chunk-type",
] as const;
const CAPACITY = 16 * 1024;

function equal<T>(actual: T, expected: T, reason: string): void {
  if (actual !== expected) throw new Error(`${reason}: expected ${expected}, got ${actual}`);
}

export async function runBrowserShadow(wasm: Uint8Array<ArrayBuffer>) {
  const module = await WebAssembly.compile(wasm);
  equal(WebAssembly.Module.imports(module).length, 0, "unexpected WASM imports");
  const instance = await WebAssembly.instantiate(module);
  const abi = instance.exports as unknown as ShadowExports;
  equal(abi.studio_glb_shadow_abi_version(), 1, "ABI version");
  equal(abi.studio_glb_shadow_capacity(), CAPACITY, "capacity");
  const begin = abi.studio_glb_shadow_begin;
  const push = abi.studio_glb_shadow_push;
  const finish = abi.studio_glb_shadow_finish;
  const range = abi.studio_glb_shadow_range;

  function inspect(bytes: Uint8Array, limit: number) {
    equal(begin(bytes.length), 0, "begin");
    for (let i = 0; i < bytes.length; i += 4) {
      const word = bytes[i] | ((bytes[i + 1] ?? 0) << 8)
        | ((bytes[i + 2] ?? 0) << 16) | ((bytes[i + 3] ?? 0) << 24);
      equal(push(word), 0, "push");
    }
    return finish(limit);
  }

  const elapsed: number[] = [];
  for (const [label, bytes, limit, expected] of cases) {
    const reference = await validateFixture(bytes, limit);
    const start = performance.now();
    const result = inspect(bytes, limit);
    elapsed.push(performance.now() - start);
    if (reference.ok) {
      equal(result, 0, label);
      const binRange = range(2) < 0 ? "-" : `${range(2)}:${range(3)}`;
      equal(`ok ${range(0)}:${range(1)} ${binRange}`, expected, label);
      equal(range(1) - range(0), reference.metrics.jsonByteSize, label);
      equal(binRange === "-" ? 0 : range(3) - range(2), reference.metrics.binByteSize, label);
    } else {
      equal(PARSER_CODES[result], reference.code, label);
      for (let i = 0; i < 4; i++) equal(range(i), -1, "stale range");
    }
  }

  equal(begin(CAPACITY + 1), -1, "oversize transfer");
  equal(push(0), -1, "oversize transfer stays closed");
  equal(begin(8), 0, "new partial transfer");
  equal(push(0), 0, "first word");
  equal(finish(16), -1, "underfilled transfer refused");
  equal(range(0), -1, "range absent after protocol failure");
  equal(begin(4), 0, "restart");
  equal(push(0), 0, "complete transfer");
  equal(push(0), -1, "extra word refused");
  equal(finish(16), -1, "extra word invalidated transfer");
  equal(begin(0), 0, "zero-size transfer");
  equal(finish(0), -1, "invalid JSON limit");
  const maxStart = performance.now();
  equal(inspect(new Uint8Array(CAPACITY), 256), 2, "exact capacity is parsed");
  return { matched: cases.length, maxTransferMs: performance.now() - maxStart, maxFixtureMs: Math.max(...elapsed) };
}
