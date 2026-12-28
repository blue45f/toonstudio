#!/usr/bin/env node
/**
 * `crates/studio-wasm64-workflow-kernels` 순수 `#![no_std]+alloc` Rust 크레이트를
 * 실제 Rust nightly `wasm64-unknown-unknown` (`-Z build-std=core,alloc`, Section 5 `flags & 0x04 === 0x04`)과
 * `wasm32-unknown-unknown` (`flags === 0x00`)으로 컴파일·`wasm-opt` 최적화·V8 스모크 검증한다.
 *
 * 사용법:
 *   node scripts/build-wasm64-workflow-kernels.mjs          # 빌드 + 최적화 + V8 검증 + 배포 경로 복사
 *   node scripts/build-wasm64-workflow-kernels.mjs --check  # 준비된 두 .wasm 바이너리 검증 + V8 실행
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SCRIPT_DIR, "..");
export const CRATE_DIR = join(REPO_ROOT, "crates", "studio-wasm64-workflow-kernels");
export const CRATE_MANIFEST = join(CRATE_DIR, "Cargo.toml");

export const PUBLIC_WASM64_PATH = join(
  REPO_ROOT,
  "apps",
  "web",
  "public",
  "wasm",
  "studio-wasm64-workflow-kernels-memory64.wasm",
);
export const PUBLIC_WASM32_PATH = join(
  REPO_ROOT,
  "apps",
  "web",
  "public",
  "wasm",
  "studio-wasm64-workflow-kernels.wasm",
);

export const EXPECTED_ABI_VERSION = 1;
export const MAX_WASM_BYTE_LENGTH = 128 * 1024;
const FORBIDDEN_PATH_MARKERS = Object.freeze(["/Users/", "/home/", "\\Users\\"]);

export const REQUIRED_WASM_EXPORTS = Object.freeze([
  "memory",
  "wasm_workflow_kernels_abi_version",
  "wasm_pointer_width_bits",
  "wasm_alloc",
  "wasm_free",
  "wasm_alloc_slab",
  "wasm_reset_slab_arena",
  "wasm_slab_arena_used_bytes",
  "wasm_workflow_label_auto_color_regions",
  "wasm_workflow_panel_ink_projection",
  "wasm_workflow_aabb_overlap_sweep",
  "wasm_workflow_eval_catmull_rom_batch",
  "wasm_workflow_crc32_ieee_slice",
  "wasm_workflow_filter_1euro_catmull_rom",
  "wasm_workflow_encode_hlc_stroke_leb128",
  "wasm_workflow_decode_hlc_stroke_leb128",
  "wasm_workflow_physics_particle_step_batch",
]);

function readVarUint32(bytes, offset) {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < bytes.length) {
    const byte = bytes[pos];
    pos += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value: result >>> 0, nextOffset: pos };
    shift += 7;
    if (shift > 35) throw new Error("LEB128 varuint32 오버플로");
  }
  throw new Error("LEB128 varuint32가 예기치 않게 끝났습니다");
}

function readVarUint64(bytes, offset) {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < bytes.length) {
    const byte = bytes[pos];
    pos += 1;
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value: result, nextOffset: pos };
    shift += 7n;
    if (shift > 70n) throw new Error("LEB128 varuint64 오버플로");
  }
  throw new Error("LEB128 varuint64가 예기치 않게 끝났습니다");
}

/** WebAssembly Section 5(Memory) 바이트를 파싱해 `flags`, `isMemory64`, `minPages`, `maxPages`를 반환한다. */
export function inspectWasmMemorySection(bytes) {
  if (bytes.byteLength < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new Error("유효한 WebAssembly 매직 헤더(\\0asm)가 아닙니다");
  }
  let pos = 8;
  while (pos < bytes.byteLength) {
    const sectionId = bytes[pos];
    pos += 1;
    const { value: sectionSize, nextOffset: payloadStart } = readVarUint32(bytes, pos);
    const payloadEnd = payloadStart + sectionSize;
    if (payloadEnd > bytes.byteLength) throw new Error(`잘린 WebAssembly 섹션(id=${sectionId})`);
    if (sectionId === 5) {
      const { value: count, nextOffset: entryStart } = readVarUint32(bytes, payloadStart);
      if (count < 1) throw new Error("Memory 섹션에 정의된 메모리가 없습니다");
      const flags = bytes[entryStart];
      const isMemory64 = (flags & 0x04) === 0x04;
      const hasMax = (flags & 0x01) === 0x01;
      const minDecoded = isMemory64
        ? readVarUint64(bytes, entryStart + 1)
        : readVarUint32(bytes, entryStart + 1);
      const minPages = Number(minDecoded.value);
      let maxPages = null;
      if (hasMax) {
        const maxDecoded = isMemory64
          ? readVarUint64(bytes, minDecoded.nextOffset)
          : readVarUint32(bytes, minDecoded.nextOffset);
        maxPages = Number(maxDecoded.value);
      }
      return { count, flags, isMemory64, hasMax, minPages, maxPages };
    }
    pos = payloadEnd;
  }
  throw new Error("WebAssembly Section 5(Memory)를 찾을 수 없습니다");
}

export function resolveWasmOptBinary() {
  const candidates = [
    process.env.WASM_OPT,
    join(homedir(), "emsdk", "upstream", "bin", "wasm-opt"),
    "/opt/homebrew/bin/wasm-opt",
    "/usr/local/bin/wasm-opt",
    "wasm-opt",
  ].filter(Boolean);

  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ["--version"], { stdio: "pipe" });
    if (!probe.error && probe.status === 0) return candidate;
  }
  throw new Error("wasm-opt 실행 파일을 찾을 수 없습니다 (WASM_OPT 또는 emsdk 확인 필요)");
}

function buildToolchainEnv(extraRustFlags) {
  const home = homedir();
  const cargoHome = process.env.CARGO_HOME ?? join(home, ".cargo");
  const preferredDirs = [
    join(cargoHome, "bin"),
    join(home, ".cargo", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
  const currentPath = (process.env.PATH ?? "").split(":").filter(Boolean);
  for (const dir of [...preferredDirs].reverse()) {
    if (existsSync(dir)) {
      const idx = currentPath.indexOf(dir);
      if (idx !== -1) currentPath.splice(idx, 1);
      currentPath.unshift(dir);
    }
  }
  const rustupHome = process.env.RUSTUP_HOME ?? join(home, ".rustup");
  const rustflags = [
    extraRustFlags,
    `--remap-path-prefix=${REPO_ROOT}=/toonstudio`,
    `--remap-path-prefix=${cargoHome}=/cargo`,
    `--remap-path-prefix=${rustupHome}=/rustup`,
    `--remap-path-prefix=${home}=/home-redacted`,
  ].filter(Boolean).join(" ");

  return {
    ...process.env,
    PATH: currentPath.join(":"),
    RUSTFLAGS: rustflags,
  };
}

function runCargoBuild({ target, extraRustFlags }) {
  const env = buildToolchainEnv(extraRustFlags);
  const targetDir = process.env.CARGO_TARGET_DIR
    ? resolve(process.env.CARGO_TARGET_DIR)
    : join(CRATE_DIR, "target");
  const args = [
    "+nightly",
    "build",
    "--locked",
    "--manifest-path",
    CRATE_MANIFEST,
    "--target-dir",
    targetDir,
    "--release",
    "--target",
    target,
    "-Z",
    "build-std=core,alloc",
  ];
  const result = spawnSync("cargo", args, { cwd: REPO_ROOT, env, stdio: "inherit" });
  if (result.error) throw new Error(`cargo 실행 실패: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`cargo ${target} 빌드 실패 (exit ${result.status ?? -1})`);
  const outPath = join(targetDir, target, "release", "studio_wasm64_workflow_kernels.wasm");
  if (!existsSync(outPath)) throw new Error(`컴파일된 .wasm 산출물을 찾을 수 없습니다: ${outPath}`);
  return outPath;
}

function runWasmOpt({ input, output, enableMemory64 }) {
  const wasmOpt = resolveWasmOptBinary();
  const args = [
    "-Oz",
    "--strip-debug",
    "--strip-producers",
    "--enable-bulk-memory",
    "--enable-nontrapping-float-to-int",
    "--enable-sign-ext",
    "--enable-simd",
  ];
  if (enableMemory64) args.push("--enable-memory64");
  args.push(input, "-o", output);
  const result = spawnSync(wasmOpt, args, { cwd: REPO_ROOT, stdio: "inherit" });
  if (result.error) throw new Error(`wasm-opt 실행 실패 (${wasmOpt}): ${result.error.message}`);
  if (result.status !== 0) throw new Error(`wasm-opt 최적화 실패 (exit ${result.status ?? -1})`);
}

function createPtrHelper(exportsObj, expectMemory64) {
  const u = (n) => (expectMemory64 ? BigInt(n) : n >>> 0);
  const alloc = (bytes, align = 16) => {
    const ptr = exportsObj.wasm_alloc(u(bytes), u(align));
    if (expectMemory64) {
      assert.equal(typeof ptr, "bigint", "wasm64 wasm_alloc 반환값은 bigint 여야 합니다");
      assert.ok(ptr > 0n, "wasm64 wasm_alloc 할당 실패");
    } else {
      assert.equal(typeof ptr, "number", "wasm32 wasm_alloc 반환값은 number 여야 합니다");
      assert.ok((ptr >>> 0) > 0, "wasm32 wasm_alloc 할당 실패");
    }
    assert.equal(Number(ptr) % Math.max(16, align), 0, "wasm_alloc 정렬 계약 위반");
    return ptr;
  };
  const free = (ptr, bytes, align = 16) => {
    exportsObj.wasm_free(ptr, u(bytes), u(align));
  };
  return { u, alloc, free, off: (ptr) => Number(ptr) };
}

function verifyAllocatorCoalescing(exportsObj, h) {
  const first = h.alloc(64, 16);
  const middle = h.alloc(128, 16);
  const third = h.alloc(1024, 16);
  const last = h.alloc(64, 16);
  const bytesBefore = exportsObj.memory.buffer.byteLength;

  h.free(first, 64, 16);
  h.free(third, 1024, 16);
  const split = h.alloc(512, 16);
  assert.equal(split, third, "중간 프리리스트 노드 분할 재사용 실패");
  h.free(split, 512, 16);
  h.free(middle, 128, 16);

  const coalesced = h.alloc(1152, 16);
  assert.equal(coalesced, first, "인접 프리리스트 노드 병합 실패");
  assert.equal(exportsObj.memory.buffer.byteLength, bytesBefore, "병합 재사용 중 불필요한 메모리 성장 발생");
  h.free(coalesced, 1152, 16);
  h.free(last, 64, 16);
}

function verifyWorkflowKernelsSmoke(exportsObj, expectMemory64) {
  const h = createPtrHelper(exportsObj, expectMemory64);
  verifyAllocatorCoalescing(exportsObj, h);

  // 1. wasm_workflow_label_auto_color_regions (5x2: WWBWW / WWBWW)
  const rgbaBytes = 5 * 2 * 4;
  const labelsBytes = 5 * 2 * 4;
  const summariesBytes = 10 * 9 * 4;
  const rgbaPtr = h.alloc(rgbaBytes, 16);
  const labelsPtr = h.alloc(labelsBytes, 16);
  const summariesPtr = h.alloc(summariesBytes, 16);
  const boundaryCountPtr = h.alloc(16, 16);
  try {
    const rgba = new Uint8Array(exportsObj.memory.buffer, h.off(rgbaPtr), rgbaBytes);
    rgba.fill(255);
    for (const y of [0, 1]) {
      const o = (y * 5 + 2) * 4;
      rgba[o] = 0; rgba[o + 1] = 0; rgba[o + 2] = 0;
    }
    const compCount = Number(exportsObj.wasm_workflow_label_auto_color_regions(
      rgbaPtr, 5, 2, 24, 0, 4, 10, labelsPtr, summariesPtr, boundaryCountPtr,
    ));
    assert.equal(compCount, 2, "연결 요소 개수가 2여야 합니다");
    const labels = Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(labelsPtr), 10));
    assert.deepEqual(labels, [1, 1, 0xffff_ffff, 2, 2, 1, 1, 0xffff_ffff, 2, 2]);
    const boundaryCount = new Uint32Array(exportsObj.memory.buffer, h.off(boundaryCountPtr), 1)[0];
    assert.equal(boundaryCount, 2);
    const summaries = Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(summariesPtr), 18));
    assert.deepEqual(summaries, [4, 0, 0, 1, 1, 0, 0, 1, 0, 4, 3, 0, 4, 1, 3, 0, 1, 0]);
  } finally {
    h.free(rgbaPtr, rgbaBytes, 16);
    h.free(labelsPtr, labelsBytes, 16);
    h.free(summariesPtr, summariesBytes, 16);
    h.free(boundaryCountPtr, 16, 16);
  }

  // 2. wasm_workflow_panel_ink_projection (4x4, step=2 -> 2x2)
  const pRgbaPtr = h.alloc(4 * 4 * 4, 16);
  const maskPtr = h.alloc(16, 16);
  const rowPtr = h.alloc(16, 16);
  const colPtr = h.alloc(16, 16);
  try {
    const pRgba = new Uint8Array(exportsObj.memory.buffer, h.off(pRgbaPtr), 64);
    pRgba.fill(255);
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 2; x += 1) {
        const o = (y * 4 + x) * 4;
        pRgba[o] = 0; pRgba[o + 1] = 0; pRgba[o + 2] = 0;
      }
    }
    const totalInk = Number(exportsObj.wasm_workflow_panel_ink_projection(
      pRgbaPtr, 4, 4, 2, 1, 255, 255, 255, 28, maskPtr, rowPtr, colPtr,
    ));
    assert.equal(totalInk, 1);
    assert.deepEqual(Array.from(new Uint8Array(exportsObj.memory.buffer, h.off(maskPtr), 4)), [1, 0, 0, 0]);
    assert.deepEqual(Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(rowPtr), 2)), [1, 0]);
    assert.deepEqual(Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(colPtr), 2)), [1, 0]);
  } finally {
    h.free(pRgbaPtr, 64, 16);
    h.free(maskPtr, 16, 16);
    h.free(rowPtr, 16, 16);
    h.free(colPtr, 16, 16);
  }

  // 3. wasm_workflow_aabb_overlap_sweep
  const rectsPtr = h.alloc(32, 16);
  const protPtr = h.alloc(16, 16);
  const cntPtr = h.alloc(16, 16);
  const areaPtr = h.alloc(16, 16);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(rectsPtr), 8).set([10, 10, 20, 20, 100, 100, 10, 10]);
    new Float32Array(exportsObj.memory.buffer, h.off(protPtr), 4).set([20, 20, 30, 30]);
    const totalOverlaps = Number(exportsObj.wasm_workflow_aabb_overlap_sweep(
      rectsPtr, 2, protPtr, 1, 0.0, 0, cntPtr, areaPtr,
    ));
    assert.equal(totalOverlaps, 1);
    assert.deepEqual(Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(cntPtr), 2)), [1, 0]);
    const areas = new Float32Array(exportsObj.memory.buffer, h.off(areaPtr), 2);
    assert.ok(Math.abs(areas[0] - 100) < 1e-4 && areas[1] === 0);
  } finally {
    h.free(rectsPtr, 32, 16);
    h.free(protPtr, 16, 16);
    h.free(cntPtr, 16, 16);
    h.free(areaPtr, 16, 16);
  }

  // 4. wasm_workflow_eval_catmull_rom_batch
  const segPtr = h.alloc(32, 16);
  const outXyPtr = h.alloc(40, 16);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(segPtr), 8).set([0, 0, 10, 20, 30, 40, 50, 20]);
    const writtenPts = Number(exportsObj.wasm_workflow_eval_catmull_rom_batch(segPtr, 1, 4, 1, outXyPtr));
    assert.equal(writtenPts, 5);
    const pts = new Float32Array(exportsObj.memory.buffer, h.off(outXyPtr), 10);
    assert.ok(Math.abs(pts[0] - 10) < 1e-5 && Math.abs(pts[1] - 20) < 1e-5);
    assert.ok(Math.abs(pts[8] - 30) < 1e-5 && Math.abs(pts[9] - 40) < 1e-5);
    const overflowRc = Number(exportsObj.wasm_workflow_eval_catmull_rom_batch(segPtr, 1, 0xffff_ffff, 1, outXyPtr));
    assert.equal(overflowRc, -5);
  } finally {
    h.free(segPtr, 32, 16);
    h.free(outXyPtr, 40, 16);
  }

  // 5. wasm_workflow_crc32_ieee_slice
  const crcBytes = new TextEncoder().encode("123456789");
  const crcPtr = h.alloc(16, 16);
  try {
    new Uint8Array(exportsObj.memory.buffer, h.off(crcPtr), crcBytes.length).set(crcBytes);
    const fullCrc = Number(exportsObj.wasm_workflow_crc32_ieee_slice(crcPtr, h.u(crcBytes.length), 0)) >>> 0;
    assert.equal(fullCrc, 0xcbf4_3926);
    const p1 = Number(exportsObj.wasm_workflow_crc32_ieee_slice(crcPtr, h.u(4), 0)) >>> 0;
    const p2 = Number(exportsObj.wasm_workflow_crc32_ieee_slice(
      expectMemory64 ? crcPtr + 4n : (crcPtr + 4) >>> 0,
      h.u(5),
      p1,
    )) >>> 0;
    assert.equal(p2, 0xcbf4_3926);
  } finally {
    h.free(crcPtr, 16, 16);
  }

  // 6. wasm_workflow_filter_1euro_catmull_rom & HLC ZigZag-LEB128 roundtrip
  const sampleCount = 8;
  const inXytpBytes = sampleCount * 4 * 8;
  const outXytpCap = sampleCount * 8;
  const outXytpBytes = outXytpCap * 4 * 8;
  const encCap = 512;
  const decXytpBytes = outXytpBytes;
  const metaBytes = 3 * 8;
  const inXytpPtr = h.alloc(inXytpBytes, 16);
  const outXytpPtr = h.alloc(outXytpBytes, 16);
  const encPtr = h.alloc(encCap, 16);
  const decXytpPtr = h.alloc(decXytpBytes, 16);
  const metaPtr = h.alloc(metaBytes, 16);
  try {
    const raw = new Float64Array(exportsObj.memory.buffer, h.off(inXytpPtr), sampleCount * 4);
    for (let i = 0; i < sampleCount; i += 1) {
      raw[i * 4] = i * 12.5;
      raw[i * 4 + 1] = 24.0 + (i % 2 === 0 ? 1.25 : -1.25);
      raw[i * 4 + 2] = i * 4.16;
      raw[i * 4 + 3] = 0.6;
    }
    const nullParam = expectMemory64 ? 0n : 0;
    const subPts = Number(exportsObj.wasm_workflow_filter_1euro_catmull_rom(
      inXytpPtr, sampleCount, nullParam, outXytpPtr, outXytpCap,
    ));
    assert.ok(subPts >= sampleCount, "1-Euro+Catmull-Rom 출력 점 개수는 입력 이상이어야 합니다");
    const hlcPacked = (1765000000000n << 16n) | 5n;
    const encLen = Number(exportsObj.wasm_workflow_encode_hlc_stroke_leb128(
      hlcPacked, 77, 1, outXytpPtr, subPts, encPtr, encCap,
    ));
    assert.ok(encLen > 28, "HLC ZigZag-LEB128 인코딩 바이트 길이가 유효해야 합니다");
    const decPts = Number(exportsObj.wasm_workflow_decode_hlc_stroke_leb128(
      encPtr, encLen, decXytpPtr, outXytpCap, metaPtr,
    ));
    assert.equal(decPts, subPts, "디코딩 점 개수가 일치해야 합니다");
    const meta = new BigUint64Array(exportsObj.memory.buffer, h.off(metaPtr), 3);
    assert.equal(meta[0], hlcPacked);
    assert.equal(meta[1], 77n);
    assert.equal(meta[2], 1n);
  } finally {
    h.free(inXytpPtr, inXytpBytes, 16);
    h.free(outXytpPtr, outXytpBytes, 16);
    h.free(encPtr, encCap, 16);
    h.free(decXytpPtr, decXytpBytes, 16);
    h.free(metaPtr, metaBytes, 16);
  }
}

export async function verifyWorkflowKernelsBinary(wasmPath, { expectMemory64 }) {
  if (!existsSync(wasmPath)) {
    throw new Error(`.wasm 바이너리가 존재하지 않습니다: ${wasmPath}`);
  }
  const bytes = readFileSync(wasmPath);
  const memoryInfo = inspectWasmMemorySection(bytes);

  if (expectMemory64) {
    if ((memoryInfo.flags & 0x04) !== 0x04 || !memoryInfo.isMemory64) {
      throw new Error(
        `memory64 플래그 불일치: expected (flags & 0x04) === 0x04, actual flags=0x${memoryInfo.flags.toString(16).padStart(2, "0")}`,
      );
    }
  } else if (memoryInfo.flags !== 0x00 || memoryInfo.isMemory64) {
    throw new Error(
      `wasm32 플래그 불일치: expected flags === 0x00, actual flags=0x${memoryInfo.flags.toString(16).padStart(2, "0")}`,
    );
  }

  const latin1 = bytes.toString("latin1");
  for (const marker of FORBIDDEN_PATH_MARKERS) {
    if (latin1.includes(marker)) {
      throw new Error(`.wasm 바이너리 내부에 로컬 경로 마커(${marker})가 남아 있습니다: ${wasmPath}`);
    }
  }

  if (bytes.byteLength > MAX_WASM_BYTE_LENGTH) {
    throw new Error(`WASM 크기 상한(${MAX_WASM_BYTE_LENGTH} B) 초과: ${bytes.byteLength} B (${wasmPath})`);
  }

  assert.ok(WebAssembly.validate(bytes), `Node V8 WebAssembly.validate() 실패: ${wasmPath}`);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const exportsObj = instance.exports;
  for (const name of REQUIRED_WASM_EXPORTS) {
    if (!(name in exportsObj)) throw new Error(`필수 Wasm export 누락(${wasmPath}): ${name}`);
  }

  const abiVersion = Number(exportsObj.wasm_workflow_kernels_abi_version());
  const pointerBits = Number(exportsObj.wasm_pointer_width_bits());
  assert.equal(abiVersion, EXPECTED_ABI_VERSION);
  assert.equal(pointerBits, expectMemory64 ? 64 : 32);

  verifyWorkflowKernelsSmoke(exportsObj, expectMemory64);

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return {
    path: relative(REPO_ROOT, wasmPath),
    byteLength: bytes.byteLength,
    kib: Number((bytes.byteLength / 1024).toFixed(2)),
    memoryFlags: memoryInfo.flags,
    isMemory64: memoryInfo.isMemory64,
    pointerBits,
    abiVersion,
    sha256,
    exportCount: Object.keys(exportsObj).length,
  };
}

async function buildAndVerifyAll() {
  const scratchDir = mkdtempSync(join(tmpdir(), "toonstudio-workflow-kernels-wasm-"));
  try {
    const rawWasm64 = runCargoBuild({
      target: "wasm64-unknown-unknown",
      extraRustFlags: "-C opt-level=z -C target-feature=+simd128,+bulk-memory",
    });
    const optWasm64 = join(scratchDir, "studio-wasm64-workflow-kernels-memory64.wasm");
    runWasmOpt({ input: rawWasm64, output: optWasm64, enableMemory64: true });
    const report64 = await verifyWorkflowKernelsBinary(optWasm64, { expectMemory64: true });

    const rawWasm32 = runCargoBuild({
      target: "wasm32-unknown-unknown",
      extraRustFlags: "-C opt-level=z -C target-feature=+simd128,+bulk-memory",
    });
    const optWasm32 = join(scratchDir, "studio-wasm64-workflow-kernels.wasm");
    runWasmOpt({ input: rawWasm32, output: optWasm32, enableMemory64: false });
    const report32 = await verifyWorkflowKernelsBinary(optWasm32, { expectMemory64: false });

    mkdirSync(dirname(PUBLIC_WASM64_PATH), { recursive: true });
    copyFileSync(optWasm64, PUBLIC_WASM64_PATH);
    copyFileSync(optWasm32, PUBLIC_WASM32_PATH);

    return {
      wasm64: { ...report64, path: relative(REPO_ROOT, PUBLIC_WASM64_PATH) },
      wasm32: { ...report32, path: relative(REPO_ROOT, PUBLIC_WASM32_PATH) },
    };
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
}

export async function main(argv = process.argv.slice(2)) {
  const isCheckOnly = argv.includes("--check");
  const reports = isCheckOnly
    ? {
        wasm64: await verifyWorkflowKernelsBinary(PUBLIC_WASM64_PATH, { expectMemory64: true }),
        wasm32: await verifyWorkflowKernelsBinary(PUBLIC_WASM32_PATH, { expectMemory64: false }),
      }
    : await buildAndVerifyAll();

  for (const [label, r] of Object.entries(reports)) {
    const flagHex = `0x${r.memoryFlags.toString(16).padStart(2, "0")}`;
    console.log(
      `[wasm64-workflow-kernels:${label}] OK · ${r.path} · ${r.byteLength.toLocaleString("en-US")} B (${r.kib} KiB) · flags=${flagHex} · ptr=${r.pointerBits}bit · ABI v${r.abiVersion} · exports=${r.exportCount} · sha256=${r.sha256.slice(0, 16)}…`,
    );
  }
  return reports;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[wasm64-workflow-kernels] 실패: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
