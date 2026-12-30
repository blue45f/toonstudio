import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  EXPECTED_ABI_VERSION,
  inspectWasmMemorySection,
  main,
  MAX_WASM_BYTE_LENGTH,
  PUBLIC_WASM32_PATH,
  PUBLIC_WASM64_PATH,
  REQUIRED_WASM_EXPORTS,
  resolveWasmOptBinary,
  verifyWetMixBinary,
} from "./build-wasm64-wet-mix.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("inspectWasmMemorySection: 실물 memory64(0x04)와 wasm32(0x00) 플래그 및 오류 입력을 정확히 판별한다", () => {
  const bytes64 = fs.readFileSync(PUBLIC_WASM64_PATH);
  const bytes32 = fs.readFileSync(PUBLIC_WASM32_PATH);

  const sec64 = inspectWasmMemorySection(bytes64);
  assert.equal(sec64.flags & 0x04, 0x04);
  assert.equal(sec64.isMemory64, true);
  assert.ok(sec64.minPages >= 1);

  const sec32 = inspectWasmMemorySection(bytes32);
  assert.equal(sec32.flags, 0x00);
  assert.equal(sec32.isMemory64, false);
  assert.ok(sec32.minPages >= 1);

  assert.throws(() => inspectWasmMemorySection(new Uint8Array([1, 2, 3, 4])), /매직 헤더/);
  assert.throws(
    () => inspectWasmMemorySection(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])),
    /Section 5/,
  );
});

test("resolveWasmOptBinary: 유효한 wasm-opt 바이너리를 찾는다", (t) => {
  let bin;
  try {
    bin = resolveWasmOptBinary();
  } catch (error) {
    t.skip(error instanceof Error ? error.message : "wasm-opt 없음");
    return;
  }
  assert.ok(typeof bin === "string" && bin.length > 0);
});

test("verifyWetMixBinary + main(--check): memory64/wasm32 64KiB 상한·V8 검증·불일치 거부를 확인한다", async () => {
  const reports = await main(["--check"]);
  assert.equal(reports.wasm64.isMemory64, true);
  assert.equal(reports.wasm64.memoryFlags & 0x04, 0x04);
  assert.equal(reports.wasm64.pointerBits, 64);
  assert.equal(reports.wasm64.abiVersion, EXPECTED_ABI_VERSION);
  assert.equal(reports.wasm64.exportCount, REQUIRED_WASM_EXPORTS.length);
  assert.ok(reports.wasm64.byteLength <= MAX_WASM_BYTE_LENGTH);

  assert.equal(reports.wasm32.isMemory64, false);
  assert.equal(reports.wasm32.memoryFlags, 0x00);
  assert.equal(reports.wasm32.pointerBits, 32);
  assert.equal(reports.wasm32.abiVersion, EXPECTED_ABI_VERSION);
  assert.equal(reports.wasm32.exportCount, REQUIRED_WASM_EXPORTS.length);
  assert.ok(reports.wasm32.byteLength <= MAX_WASM_BYTE_LENGTH);

  await assert.rejects(
    verifyWetMixBinary(PUBLIC_WASM64_PATH, { expectMemory64: false }),
    /wasm32 플래그 불일치/,
  );
  await assert.rejects(
    verifyWetMixBinary(PUBLIC_WASM32_PATH, { expectMemory64: true }),
    /memory64 플래그 불일치/,
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wet-mix-wasm-test-"));
  try {
    const tainted = Buffer.concat([
      fs.readFileSync(PUBLIC_WASM32_PATH),
      Buffer.from([0x00, 0x0e, 0x04, 0x74, 0x65, 0x73, 0x74]),
      Buffer.from("/Users/leak"),
    ]);
    const taintedPath = path.join(tmpDir, "tainted.wasm");
    fs.writeFileSync(taintedPath, tainted);
    await assert.rejects(
      verifyWetMixBinary(taintedPath, { expectMemory64: false }),
      /로컬 경로 마커/,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
