#!/usr/bin/env node
/**
 * `crates/studio-wasm64-fast-kernels` Rust 크레이트를 실제 Rust nightly `wasm64-unknown-unknown`
 * (`-Z build-std=core,alloc`, Section 5 Memory `flags & 0x04 === 0x04`) 및
 * `wasm32-unknown-unknown` 폴백 (`flags === 0x00`)으로 재현 가능하게 컴파일·최적화·검증한다.
 *
 * 사용법:
 *   node scripts/build-wasm64-fast-kernels.mjs          # 빌드 + 최적화 + 검증 + 배포 경로 복사
 *   node scripts/build-wasm64-fast-kernels.mjs --check  # 준비된 두 .wasm 바이너리 검증
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SCRIPT_DIR, "..");
export const CRATE_DIR = join(REPO_ROOT, "crates", "studio-wasm64-fast-kernels");
export const CRATE_MANIFEST = join(CRATE_DIR, "Cargo.toml");

export const PUBLIC_WASM64_PATH = join(
  REPO_ROOT,
  "apps",
  "web",
  "public",
  "wasm",
  "studio-wasm64-fast-kernels-memory64.wasm",
);
export const PUBLIC_WASM32_PATH = join(
  REPO_ROOT,
  "apps",
  "web",
  "public",
  "wasm",
  "studio-wasm64-fast-kernels.wasm",
);

export const EXPECTED_ABI_VERSION = 1;
export const EXPECTED_CAPABILITIES_MASK = 0x0f;
export const EXPECTED_EXT_CAPABILITIES_MASK = 0x07;
export const EXPECTED_WAVE2_CAPABILITIES_MASK = 0x0f;

export const REQUIRED_WASM_EXPORTS = Object.freeze([
  "memory",
  "wasm_fast_kernels_abi_version",
  "wasm_fast_kernels_capabilities",
  "wasm_fast_kernels_ext_capabilities",
  "wasm_fast_kernels_wave2_capabilities",
  "wasm_pointer_width_bits",
  "wasm_alloc",
  "wasm_free",
  "wasm_meijster_edt2d_sq_f32",
  "wasm_sdf_gap_close_flood_fill_u8",
  "wasm_pack_bc1_tile_rgba_to_64bit",
  "wasm_oil_bristle_stamp_accumulate_rgba",
  "wasm_atrous_denoise_step_rgba",
  "wasm_hairline_dark_ridge_binarize_u8",
  "wasm_subink_antibleed_dilate_u8",
  "toonstudio_xpbd_cloth_distance_step",
  "toonstudio_wet_paper_capillary_step",
  "toonstudio_photo_sketch_extract_lines",
  "toonstudio_foley_biquad_friction_block",
  "wasm_alloc_slab",
  "wasm_reset_arena",
  "wasm_slab_arena_used_bytes",
  "toonstudio_batch_trs_obb_3d",
  "toonstudio_spatial_hash_hit_test_2d",
  "wasm_crc32_ieee_u8",
  "wasm_png_unfilter_scanlines_u8",
  "wasm_ycbcr_ssim_windowed_f32",
  "wasm_tile_ssd_inpaint_match_rgba",
  "wasm_polyline_intersect_erase_spans_f32",
  "wasm_kuwahara_ink_smooth_rgba",
  "wasm_rgba_to_cmyk_gcr_u8",
  "wasm_halftone_rot_screen_u8",
  "wasm_fast_km16_mix_batch_f64",
  "wasm_inkwash_session_create",
  "wasm_inkwash_session_destroy",
  "wasm_inkwash_session_live_count",
  "wasm_inkwash_session_allocated_bytes",
  "wasm_inkwash_session_resize",
  "wasm_inkwash_session_field_ptr",
  "wasm_inkwash_session_deposit_stamp",
  "wasm_inkwash_session_step_zero_velocity",
  "wasm_inkwash_session_fix",
  "wasm_inkwash_session_read_cell",
  "wasm_inkwash_session_digest",
  "wasm_inkwash_session_read_dirty_rgba",
  "wasm_glow_bloom_alpha_blur_lut_rgba",
  "wasm_apply_tactile_relief_rgba_inplace",
]);

const MAX_WASM_BYTE_LENGTH = 224 * 1024;

const FORBIDDEN_PATH_MARKERS = Object.freeze(["/Users/", "/home/", "\\Users\\"]);

function readVarUint32(bytes, offset) {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < bytes.length) {
    const byte = bytes[pos];
    pos += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, nextOffset: pos };
    }
    shift += 7;
    if (shift > 35) {
      throw new Error("LEB128 varuint32 오버플로");
    }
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
    if ((byte & 0x80) === 0) {
      return { value: result, nextOffset: pos };
    }
    shift += 7n;
    if (shift > 70n) {
      throw new Error("LEB128 varuint64 오버플로");
    }
  }
  throw new Error("LEB128 varuint64가 예기치 않게 끝났습니다");
}

/**
 * WebAssembly Section 5(Memory) 바이트를 직접 파싱해 `flags`, `isMemory64`, `minPages`, `maxPages`를 반환한다.
 */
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
    if (payloadEnd > bytes.byteLength) {
      throw new Error(`잘린 WebAssembly 섹션(id=${sectionId})`);
    }
    if (sectionId === 5) {
      const { value: count, nextOffset: entryStart } = readVarUint32(bytes, payloadStart);
      if (count < 1) {
        throw new Error("Memory 섹션에 정의된 메모리가 없습니다");
      }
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

function buildToolchainEnv(extraRustFlags) {
  const home = homedir();
  const preferredDirs = [
    join(home, ".cargo", "bin"),
    "/Users/hjunkim/.cargo/bin",
    "/Users/hjunkim/.nvm/versions/node/v24.22.1/bin",
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
  const currentPath = (process.env.PATH ?? "").split(":").filter(Boolean);
  for (const dir of [...preferredDirs].reverse()) {
    if (existsSync(dir)) {
      const idx = currentPath.indexOf(dir);
      if (idx !== -1) {
        currentPath.splice(idx, 1);
      }
      currentPath.unshift(dir);
    }
  }

  const cargoHome = process.env.CARGO_HOME ?? join(home, ".cargo");
  const rustupHome = process.env.RUSTUP_HOME ?? join(home, ".rustup");
  const rustflagsParts = [
    extraRustFlags,
    `--remap-path-prefix=${REPO_ROOT}=/toonstudio`,
    `--remap-path-prefix=${cargoHome}=/cargo`,
    `--remap-path-prefix=${rustupHome}=/rustup`,
    `--remap-path-prefix=${home}=/home-redacted`,
  ].filter(Boolean);

  return {
    ...process.env,
    PATH: currentPath.join(":"),
    RUSTFLAGS: rustflagsParts.join(" "),
  };
}

function resolveWasmOptBinary() {
  if (process.env.WASM_OPT && existsSync(process.env.WASM_OPT)) {
    return process.env.WASM_OPT;
  }
  const emsdkCandidate = "/Users/hjunkim/emsdk/upstream/bin/wasm-opt";
  if (existsSync(emsdkCandidate)) {
    return emsdkCandidate;
  }
  return "wasm-opt";
}

function runCargoBuild({ toolchain, target, buildStd, extraRustFlags }) {
  const env = buildToolchainEnv(extraRustFlags);
  const args = [];
  if (toolchain) {
    args.push(`+${toolchain}`);
  }
  args.push("build", "--locked", "--manifest-path", CRATE_MANIFEST,
    "--target-dir", join(CRATE_DIR, "target"), "--release", "--target", target);
  if (buildStd) {
    args.push("-Z", "build-std=core,alloc");
  }
  const result = spawnSync("cargo", args, {
    cwd: REPO_ROOT,
    env,
    stdio: "inherit",
  });
  if (result.error) {
    throw new Error(`cargo 실행 실패: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`cargo ${target} 빌드 실패 (exit ${result.status ?? -1})`);
  }
  const outPath = join(CRATE_DIR, "target", target, "release", "studio_wasm64_fast_kernels.wasm");
  if (!existsSync(outPath)) {
    throw new Error(`컴파일된 .wasm 산출물을 찾을 수 없습니다: ${outPath}`);
  }
  return outPath;
}

function runWasmOpt({ input, output, enableMemory64 }) {
  const wasmOpt = resolveWasmOptBinary();
  const args = [
    "-Oz",
    "--strip-debug",
    "--strip-producers",
    "--enable-simd",
    "--enable-bulk-memory",
    "--enable-nontrapping-float-to-int",
    "--enable-sign-ext",
  ];
  if (enableMemory64) {
    args.push("--enable-memory64");
  }
  args.push(input, "-o", output);
  const result = spawnSync(wasmOpt, args, {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
  if (result.error) {
    throw new Error(`wasm-opt 실행 실패 (${wasmOpt}): ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`wasm-opt 최적화 실패 (exit ${result.status ?? -1})`);
  }
}

function verifyAllocatorReuse(exportsObj, memory64) {
  const zero = memory64 ? 0n : 0;
  const length = (bytes) => (memory64 ? BigInt(bytes) : bytes);
  const alloc = (bytes) => {
    const addr = exportsObj.wasm_alloc(length(bytes));
    if (addr === zero || Number(addr) % 16 !== 0) {
      throw new Error("WASM 할당 주소가 비었거나 16바이트 정렬되지 않았습니다.");
    }
    return addr;
  };
  const free = (addr, bytes) => exportsObj.wasm_free(addr, length(bytes));

  // 작은 앞 노드를 건너뛰고 중간 노드를 분할한 뒤, 정확한 크기로 다시 사용한다.
  const first = alloc(64);
  const middle = alloc(128);
  const third = alloc(1024);
  const last = alloc(64);
  const pagesBefore = exportsObj.memory.buffer.byteLength;
  free(first, 64);
  free(third, 1024);
  const split = alloc(512);
  if (split !== third) {
    throw new Error("WASM 할당기가 검증된 중간 프리리스트 노드를 분할·재사용하지 않았습니다.");
  }
  free(split, 512);
  const exact = alloc(1024);
  if (exact !== third) {
    throw new Error("WASM 할당기가 중간 프리리스트 노드를 정확한 크기로 재사용하지 않았습니다.");
  }
  free(exact, 1024);

  // 양쪽 인접 노드를 병합해 단일 해제 공간보다 큰 요청을 메모리 확장 없이 처리한다.
  free(middle, 128);
  const larger = alloc(1152);
  if (larger !== first || exportsObj.memory.buffer.byteLength !== pagesBefore) {
    throw new Error("WASM 할당기가 양쪽 인접 프리리스트 노드를 병합하지 않았습니다.");
  }
  free(larger, 1152);
  free(last, 64);
}

function verifyPoolAndSpatialFastKernels(exportsObj, memory64) {
  const ptrArg = (addrNum) => (memory64 ? BigInt(addrNum) : addrNum);
  const slabA = Number(exportsObj.wasm_alloc_slab(256, 16));
  const slabB = Number(exportsObj.wasm_alloc_slab(128, 16));
  if (slabA <= 0 || slabB <= slabA || Number(exportsObj.wasm_slab_arena_used_bytes()) < 384) {
    throw new Error("fast-kernels wasm_alloc_slab 아레나 할당 검증 실패");
  }
  exportsObj.wasm_reset_arena();
  if (Number(exportsObj.wasm_slab_arena_used_bytes()) !== 0) {
    throw new Error("fast-kernels wasm_reset_arena 초기화 실패");
  }

  const trsPtr = Number(exportsObj.wasm_alloc_slab(2 * 10 * 4, 16));
  const hePtr = Number(exportsObj.wasm_alloc_slab(2 * 3 * 4, 16));
  const matsPtr = Number(exportsObj.wasm_alloc_slab(2 * 16 * 4, 16));
  const flagsPtr = Number(exportsObj.wasm_alloc_slab(2 * 4, 16));
  const s45 = Math.SQRT1_2;
  new Float32Array(exportsObj.memory.buffer, trsPtr, 20).set([
    0, 2, 0, 0, s45, 0, s45, 1, 1, 1,
    0.25, 2, 0, 0, 0, 0, 1, 1, 1, 1,
  ]);
  new Float32Array(exportsObj.memory.buffer, hePtr, 6).set([0.4, 0.9, 0.3, 0.4, 0.9, 0.3]);
  const overlaps = Number(
    exportsObj.toonstudio_batch_trs_obb_3d(
      ptrArg(trsPtr),
      ptrArg(hePtr),
      2,
      1,
      ptrArg(matsPtr),
      ptrArg(flagsPtr),
    ),
  );
  if (overlaps !== 1) {
    throw new Error(`toonstudio_batch_trs_obb_3d 겹침 수 불일치: expected=1, actual=${overlaps}`);
  }

  const ptsPtr = Number(exportsObj.wasm_alloc_slab(6 * 4, 4));
  const outIdxPtr = Number(exportsObj.wasm_alloc_slab(4 * 4, 4));
  new Float32Array(exportsObj.memory.buffer, ptsPtr, 6).set([0, 0, 10, 5, 20, 0]);
  const hits = Number(
    exportsObj.toonstudio_spatial_hash_hit_test_2d(
      ptrArg(ptsPtr),
      3,
      10,
      5,
      1.5,
      4.0,
      ptrArg(outIdxPtr),
      4,
    ),
  );
  if (hits < 1 || new Uint32Array(exportsObj.memory.buffer, outIdxPtr, 1)[0] !== 1) {
    throw new Error(`toonstudio_spatial_hash_hit_test_2d 검증 실패: hits=${hits}`);
  }
  exportsObj.wasm_reset_arena();
}

function verifyCodecAndQaFastKernels(exportsObj, expectMemory64) {
  const ptrArg = (ptrNum) => (expectMemory64 ? BigInt(ptrNum) : ptrNum >>> 0);
  exportsObj.wasm_reset_arena();

  const crcInput = new TextEncoder().encode("123456789");
  const crcPtr = Number(exportsObj.wasm_alloc_slab(crcInput.length, 4));
  new Uint8Array(exportsObj.memory.buffer, crcPtr, crcInput.length).set(crcInput);
  const crc = Number(exportsObj.wasm_crc32_ieee_u8(ptrArg(crcPtr), crcInput.length, 0)) >>> 0;
  if (crc !== 0xcbf43926) {
    throw new Error(`wasm_crc32_ieee_u8 검증 실패: expected=0xcbf43926, actual=0x${crc.toString(16)}`);
  }

  const scanlines = new Uint8Array([4, 250, 10, 240, 20, 4, 200, 100, 50, 10]);
  const scanPtr = Number(exportsObj.wasm_alloc_slab(scanlines.length, 4));
  const outPngPtr = Number(exportsObj.wasm_alloc_slab(8, 4));
  new Uint8Array(exportsObj.memory.buffer, scanPtr, scanlines.length).set(scanlines);
  const pngWritten = Number(
    exportsObj.wasm_png_unfilter_scanlines_u8(ptrArg(scanPtr), ptrArg(outPngPtr), 4, 2, 1),
  );
  const pngDecoded = new Uint8Array(exportsObj.memory.buffer, outPngPtr, 8);
  if (pngWritten !== 8 || pngDecoded[0] !== 250 || pngDecoded[1] !== 4 || pngDecoded[4] !== 194) {
    throw new Error(
      `wasm_png_unfilter_scanlines_u8 검증 실패: written=${pngWritten}, decoded=${Array.from(pngDecoded).join(",")}`,
    );
  }

  const pxCount = 64;
  const rgbaPtrA = Number(exportsObj.wasm_alloc_slab(pxCount * 4, 4));
  const rgbaPtrB = Number(exportsObj.wasm_alloc_slab(pxCount * 4, 4));
  const metricsPtr = Number(exportsObj.wasm_alloc_slab(3 * 4, 4));
  const viewA = new Uint8Array(exportsObj.memory.buffer, rgbaPtrA, pxCount * 4);
  const viewB = new Uint8Array(exportsObj.memory.buffer, rgbaPtrB, pxCount * 4);
  for (let i = 0; i < pxCount; i += 1) {
    const v = ((i * 29 + (i >> 3) * 17) & 0xff);
    viewA[i * 4] = v;
    viewA[i * 4 + 1] = (v * 3) & 0xff;
    viewA[i * 4 + 2] = 255 - v;
    viewA[i * 4 + 3] = 255;
    viewB[i * 4] = 255 - v;
    viewB[i * 4 + 1] = 255 - viewA[i * 4 + 1];
    viewB[i * 4 + 2] = v;
    viewB[i * 4 + 3] = 255;
  }
  const sameWins = Number(
    exportsObj.wasm_ycbcr_ssim_windowed_f32(ptrArg(rgbaPtrA), ptrArg(rgbaPtrA), 8, 8, ptrArg(metricsPtr)),
  );
  const sameMetrics = new Float32Array(exportsObj.memory.buffer, metricsPtr, 3);
  if (sameWins < 1 || Math.abs(sameMetrics[0] - 1.0) > 1e-5 || sameMetrics[2] !== 0) {
    throw new Error(`wasm_ycbcr_ssim_windowed_f32 동일 프레임 검증 실패: wins=${sameWins}, metrics=${Array.from(sameMetrics)}`);
  }
  const invWins = Number(
    exportsObj.wasm_ycbcr_ssim_windowed_f32(ptrArg(rgbaPtrA), ptrArg(rgbaPtrB), 8, 8, ptrArg(metricsPtr)),
  );
  const invMetrics = new Float32Array(exportsObj.memory.buffer, metricsPtr, 3);
  if (invWins < 1 || invMetrics[0] >= 0.1 || invMetrics[1] <= 10) {
    throw new Error(`wasm_ycbcr_ssim_windowed_f32 반전 프레임 검증 실패: wins=${invWins}, metrics=${Array.from(invMetrics)}`);
  }

  const iw = 16;
  const ih = 16;
  const inpaintRgbaPtr = Number(exportsObj.wasm_alloc_slab(iw * ih * 4, 4));
  const inpaintMaskPtr = Number(exportsObj.wasm_alloc_slab(iw * ih, 4));
  const outXyPtr = Number(exportsObj.wasm_alloc_slab(2 * 4, 4));
  const inRgba = new Uint8Array(exportsObj.memory.buffer, inpaintRgbaPtr, iw * ih * 4);
  const inMask = new Uint8Array(exportsObj.memory.buffer, inpaintMaskPtr, iw * ih);
  inMask.fill(0);
  for (let y = 0; y < ih; y += 1) {
    for (let x = 0; x < iw; x += 1) {
      const off = (y * iw + x) * 4;
      const base = x % 2 === 0 ? 30 : 210;
      inRgba[off] = base;
      inRgba[off + 1] = base;
      inRgba[off + 2] = base;
      inRgba[off + 3] = 255;
    }
  }
  const stamp = (cx, cy) => {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const off = ((cy + dy) * iw + (cx + dx)) * 4;
        inRgba[off] = 40 + (dy + 2) * 45;
        inRgba[off + 1] = 80;
        inRgba[off + 2] = 190;
      }
    }
  };
  stamp(4, 4);
  stamp(12, 4);
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const idx = (4 + dy) * iw + (4 + dx);
      inMask[idx] = 255;
      inRgba[idx * 4] = 255;
    }
  }
  const matchHit = Number(
    exportsObj.wasm_tile_ssd_inpaint_match_rgba(
      ptrArg(inpaintRgbaPtr),
      ptrArg(inpaintMaskPtr),
      iw,
      ih,
      4,
      4,
      2,
      12,
      ptrArg(outXyPtr),
    ),
  );
  const matchXy = new Int32Array(exportsObj.memory.buffer, outXyPtr, 2);
  if (matchHit !== 1 || matchXy[0] !== 12 || matchXy[1] !== 4) {
    throw new Error(`wasm_tile_ssd_inpaint_match_rgba 검증 실패: hit=${matchHit}, xy=${matchXy[0]},${matchXy[1]}`);
  }
  exportsObj.wasm_reset_arena();
}

function verifySupergapDrawingKernels(exportsObj, expectMemory64) {
  const ptrArg = (ptrNum) => (expectMemory64 ? BigInt(ptrNum) : ptrNum >>> 0);
  exportsObj.wasm_reset_arena();

  // 1. wasm_polyline_intersect_erase_spans_f32
  const ptsPtr = Number(exportsObj.wasm_alloc_slab(8 * 4, 4));
  const metaPtr = Number(exportsObj.wasm_alloc_slab(8 * 4, 4));
  const erPtr = Number(exportsObj.wasm_alloc_slab(2 * 4, 4));
  const paramsPtr = Number(exportsObj.wasm_alloc_slab(6 * 4, 4));
  const spansPtr = Number(exportsObj.wasm_alloc_slab(16 * 4, 4));
  const ixPtr = Number(exportsObj.wasm_alloc_slab(20 * 4, 4));
  const statsPtr = Number(exportsObj.wasm_alloc_slab(8 * 4, 4));
  new Float32Array(exportsObj.memory.buffer, ptsPtr, 8).set([0, 50, 100, 50, 50, 0, 50, 100]);
  new Uint32Array(exportsObj.memory.buffer, metaPtr, 8).set([0, 2, 6, 0, 2, 2, 6, 0]);
  new Float32Array(exportsObj.memory.buffer, erPtr, 2).set([80, 50]);
  new Float32Array(exportsObj.memory.buffer, paramsPtr, 6).set([4, 1e-6, 1e-3, 0.5, 0, 0]);
  const keptSpans = Number(
    exportsObj.wasm_polyline_intersect_erase_spans_f32(
      ptrArg(ptsPtr), ptrArg(metaPtr), 2, 4, ptrArg(erPtr), 1, ptrArg(0),
      ptrArg(paramsPtr), ptrArg(spansPtr), 4, ptrArg(ixPtr), 2, ptrArg(statsPtr),
    ),
  );
  const outSpans = new Float32Array(exportsObj.memory.buffer, spansPtr, 8);
  const outStats = new Uint32Array(exportsObj.memory.buffer, statsPtr, 8);
  if (keptSpans !== 2 || outStats[1] !== 1 || outStats[2] !== 1 || Math.abs(outSpans[2] - 50) > 1e-3) {
    throw new Error(`wasm_polyline_intersect_erase_spans_f32 검증 실패: kept=${keptSpans}, stats=${Array.from(outStats).join(",")}`);
  }

  // 2. wasm_kuwahara_ink_smooth_rgba
  const kSrcPtr = Number(exportsObj.wasm_alloc_slab(64 * 4, 4));
  const kDstPtr = Number(exportsObj.wasm_alloc_slab(64 * 4, 4));
  const kSrc = new Uint8Array(exportsObj.memory.buffer, kSrcPtr, 64 * 4);
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const o = (y * 8 + x) * 4;
      const v = x < 4 ? 30 : 220;
      kSrc[o] = v; kSrc[o + 1] = v; kSrc[o + 2] = v; kSrc[o + 3] = 255;
    }
  }
  const kPx = Number(exportsObj.wasm_kuwahara_ink_smooth_rgba(ptrArg(kSrcPtr), ptrArg(kDstPtr), 8, 8, 2));
  const kDst = new Uint8Array(exportsObj.memory.buffer, kDstPtr, 64 * 4);
  if (kPx !== 64 || kDst[(4 * 8 + 3) * 4] !== 30 || kDst[(4 * 8 + 4) * 4] !== 220) {
    throw new Error(`wasm_kuwahara_ink_smooth_rgba 검증 실패: px=${kPx}`);
  }

  // 3. wasm_rgba_to_cmyk_gcr_u8
  // 나눗셈을 역수 곱셈으로 바꾸면 반올림 경계의 CMYK 바이트가 달라진다.
  const cSrc = [255, 255, 255, 255, 0, 0, 0, 255, 68, 136, 132, 255, 144, 56, 240, 255, 200, 180, 56, 255];
  const cExpected = [0, 0, 0, 0, 0, 0, 0, 255, 128, 0, 7, 119, 102, 196, 0, 15, 0, 25, 184, 55];
  const cSrcPtr = Number(exportsObj.wasm_alloc_slab(cSrc.length, 4));
  const cDstPtr = Number(exportsObj.wasm_alloc_slab(cSrc.length, 4));
  new Uint8Array(exportsObj.memory.buffer, cSrcPtr, cSrc.length).set(cSrc);
  const cPx = Number(exportsObj.wasm_rgba_to_cmyk_gcr_u8(ptrArg(cSrcPtr), ptrArg(cDstPtr), cSrc.length / 4, 400));
  const cDst = new Uint8Array(exportsObj.memory.buffer, cDstPtr, cSrc.length);
  if (cPx !== cSrc.length / 4 || cExpected.some((value, index) => value !== cDst[index])) {
    throw new Error(`wasm_rgba_to_cmyk_gcr_u8 검증 실패: px=${cPx}, dst=${Array.from(cDst).join(",")}`);
  }

  // 4. wasm_halftone_rot_screen_u8
  const hDstPtr = Number(exportsObj.wasm_alloc_slab(64 * 4, 4));
  const hPx = Number(exportsObj.wasm_halftone_rot_screen_u8(ptrArg(kSrcPtr), ptrArg(hDstPtr), 8, 8, 4, 15, 100, 0x08));
  if (hPx !== 64) {
    throw new Error(`wasm_halftone_rot_screen_u8 검증 실패: px=${hPx}`);
  }
  exportsObj.wasm_reset_arena();
}

export async function verifyFastKernelBinary(wasmPath, { expectMemory64 }) {
  if (!existsSync(wasmPath)) {
    throw new Error(`.wasm 바이너리가 존재하지 않습니다: ${wasmPath}`);
  }
  const bytes = readFileSync(wasmPath);
  const memoryInfo = inspectWasmMemorySection(bytes);

  if (expectMemory64) {
    if ((memoryInfo.flags & 0x04) !== 0x04) {
      throw new Error(
        `memory64 플래그 불일치: expected (flags & 0x04) === 0x04, actual flags=0x${memoryInfo.flags.toString(16).padStart(2, "0")}`,
      );
    }
  } else if (memoryInfo.flags !== 0x00) {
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

  const { instance } = await WebAssembly.instantiate(bytes, {});
  const exportsObj = instance.exports;
  for (const name of REQUIRED_WASM_EXPORTS) {
    if (!(name in exportsObj)) {
      throw new Error(`필수 Wasm export 누락(${wasmPath}): ${name}`);
    }
  }

  const abiVersion = Number(exportsObj.wasm_fast_kernels_abi_version());
  const capabilities = Number(exportsObj.wasm_fast_kernels_capabilities());
  const extCapabilities = Number(exportsObj.wasm_fast_kernels_ext_capabilities());
  const wave2Capabilities = Number(exportsObj.wasm_fast_kernels_wave2_capabilities());
  const pointerBits = Number(exportsObj.wasm_pointer_width_bits());
  const expectedBits = expectMemory64 ? 64 : 32;

  if (abiVersion !== EXPECTED_ABI_VERSION) {
    throw new Error(`ABI 버전 불일치: expected=${EXPECTED_ABI_VERSION}, actual=${abiVersion}`);
  }
  if (capabilities !== EXPECTED_CAPABILITIES_MASK) {
    throw new Error(
      `기능 비트마스크 불일치: expected=0x${EXPECTED_CAPABILITIES_MASK.toString(16)}, actual=0x${capabilities.toString(16)}`,
    );
  }
  if (extCapabilities !== EXPECTED_EXT_CAPABILITIES_MASK) {
    throw new Error(
      `확장 기능 비트마스크 불일치: expected=0x${EXPECTED_EXT_CAPABILITIES_MASK.toString(16)}, actual=0x${extCapabilities.toString(16)}`,
    );
  }
  if (wave2Capabilities !== EXPECTED_WAVE2_CAPABILITIES_MASK) {
    throw new Error(
      `Wave-2 기능 비트마스크 불일치: expected=0x${EXPECTED_WAVE2_CAPABILITIES_MASK.toString(16)}, actual=0x${wave2Capabilities.toString(16)}`,
    );
  }
  if (pointerBits !== expectedBits) {
    throw new Error(`포인터 비트폭 불일치: expected=${expectedBits}, actual=${pointerBits}`);
  }

  if (bytes.byteLength > MAX_WASM_BYTE_LENGTH) {
    throw new Error(
      `WASM 바이너리 크기 상한(${MAX_WASM_BYTE_LENGTH} B) 초과: ${bytes.byteLength} B (${wasmPath})`,
    );
  }

  verifyAllocatorReuse(exportsObj, expectMemory64);
  verifyPoolAndSpatialFastKernels(exportsObj, expectMemory64);
  verifyCodecAndQaFastKernels(exportsObj, expectMemory64);
  verifySupergapDrawingKernels(exportsObj, expectMemory64);

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return {
    path: relative(REPO_ROOT, wasmPath),
    byteLength: bytes.byteLength,
    kib: Number((bytes.byteLength / 1024).toFixed(2)),
    memoryFlags: memoryInfo.flags,
    isMemory64: memoryInfo.isMemory64,
    pointerBits,
    abiVersion,
    capabilities,
    extCapabilities,
    wave2Capabilities,
    sha256,
    exportCount: Object.keys(exportsObj).length,
  };
}

async function buildAndVerifyAll() {
  const scratchDir = mkdtempSync(join(tmpdir(), "toonstudio-fast-kernels-wasm-"));
  try {
    // 1. Real WASM64 (memory64, flags & 0x04 === 0x04) via Rust nightly + build-std=core,alloc
    const rawWasm64 = runCargoBuild({
      toolchain: "nightly",
      target: "wasm64-unknown-unknown",
      buildStd: true,
      extraRustFlags: "-C opt-level=s -C target-feature=+simd128,+bulk-memory",
    });
    const optWasm64 = join(scratchDir, "studio-wasm64-fast-kernels-memory64.wasm");
    runWasmOpt({ input: rawWasm64, output: optWasm64, enableMemory64: true });
    const report64 = await verifyFastKernelBinary(optWasm64, { expectMemory64: true });

    // 2. WASM32 fallback (flags === 0x00)
    const rawWasm32 = runCargoBuild({
      toolchain: "nightly",
      target: "wasm32-unknown-unknown",
      buildStd: true,
      extraRustFlags: "-C opt-level=s -C target-feature=+simd128,+bulk-memory",
    });
    const optWasm32 = join(scratchDir, "studio-wasm64-fast-kernels.wasm");
    runWasmOpt({ input: rawWasm32, output: optWasm32, enableMemory64: false });
    const report32 = await verifyFastKernelBinary(optWasm32, { expectMemory64: false });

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
        wasm64: await verifyFastKernelBinary(PUBLIC_WASM64_PATH, { expectMemory64: true }),
        wasm32: await verifyFastKernelBinary(PUBLIC_WASM32_PATH, { expectMemory64: false }),
      }
    : await buildAndVerifyAll();

  for (const [label, r] of Object.entries(reports)) {
    const flagHex = `0x${r.memoryFlags.toString(16).padStart(2, "0")}`;
    console.log(
      `[wasm64-fast-kernels:${label}] OK · ${r.path} · ${r.byteLength.toLocaleString("en-US")} B (${r.kib} KiB) · flags=${flagHex} · ptr=${r.pointerBits}bit · ABI v${r.abiVersion} · caps=0x${r.capabilities.toString(16)} · ext=0x${r.extCapabilities.toString(16)} · wave2=0x${r.wave2Capabilities.toString(16)} · exports=${r.exportCount} · sha256=${r.sha256.slice(0, 16)}…`,
    );
  }
  return reports;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[wasm64-fast-kernels] 실패: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
