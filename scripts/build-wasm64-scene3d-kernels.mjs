#!/usr/bin/env node
/**
 * `crates/studio-wasm64-scene3d-kernels` 순수 안전 `#![no_std]+alloc` Rust 크레이트를
 * 실제 Rust nightly `wasm64-unknown-unknown` (`-Z build-std=core,alloc`, Section 5 `flags & 0x04 === 0x04`)과
 * `wasm32-unknown-unknown` (`-Z build-std=core,alloc`, `panic=immediate-abort`, `flags === 0x00`)으로 오프라인 컴파일·선택적 `wasm-opt`·V8 스모크 검증한다.
 *
 * 사용법:
 *   node scripts/build-wasm64-scene3d-kernels.mjs          # 빌드 + 선택적 최적화 + V8 검증 + 배포 경로 복사
 *   node scripts/build-wasm64-scene3d-kernels.mjs --check  # 준비된 두 .wasm 바이너리 검증 + V8 실행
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
export const WORKSPACE_MANIFEST = join(REPO_ROOT, "crates", "Cargo.toml");
export const CRATE_DIR = join(REPO_ROOT, "crates", "studio-wasm64-scene3d-kernels");
export const CRATE_MANIFEST = join(CRATE_DIR, "Cargo.toml");
export const NIGHTLY_TOOLCHAIN = "nightly-aarch64-apple-darwin";

export const PUBLIC_WASM64_PATH = join(REPO_ROOT, "apps", "web", "public", "wasm", "studio-wasm64-scene3d-kernels-memory64.wasm");
export const PUBLIC_WASM32_PATH = join(REPO_ROOT, "apps", "web", "public", "wasm", "studio-wasm64-scene3d-kernels.wasm");

export const EXPECTED_ABI_VERSION = 1;
export const EXPECTED_CAPABILITIES_MASK = 0x1f;
export const EXPECTED_EXT_CAPABILITIES_MASK = 0x1f;
export const MAX_WASM_BYTE_LENGTH = 192 * 1024;
const FORBIDDEN_PATH_MARKERS = Object.freeze(["/Users/", "/home/", "/private/", "\\Users\\"]);

export const REQUIRED_WASM_EXPORTS = Object.freeze([
  "memory",
  "wasm_scene3d_kernels_abi_version",
  "wasm_scene3d_kernels_capabilities",
  "wasm_scene3d_kernels_ext_capabilities",
  "wasm_pointer_width_bits",
  "wasm_alloc",
  "wasm_free",
  "wasm_alloc_slab",
  "wasm_reset_slab_arena",
  "wasm_slab_arena_used_bytes",
  "wasm_scene3d_skp_dedup_oriented_triangles",
  "wasm_scene3d_sculpt_deform_symmetric_f32",
  "wasm_scene3d_recompute_area_weighted_normals_f32",
  "wasm_scene3d_weld_quantized_vertices_f32",
  "wasm_scene3d_decode_three_rgba_depth_and_luma",
  "wasm_scene3d_extract_gbuffer_live_ink_u8",
  "wasm_scene3d_render_cel_and_screentone_rgba",
  "wasm_scene3d_cull_frustum_cutaway_and_pack_indirect",
  "wasm_scene3d_build_flat_bvh_3d",
  "wasm_scene3d_raycast_flat_bvh_3d",
  "wasm_scene3d_build_and_raycast_flat_bvh_3d",
  "wasm_scene3d_settle_vrm_springbone_chains_f32",
  "wasm_scene3d_accumulate_sparse_morph_targets_simd",
  "wasm_scene3d_plan_vram_residency_actions",
  "wasm_scene3d_stitch_halo_tile_rgba",
  "wasm_scene3d_extract_lt_depth_edge_channels",
  "wasm_scene3d_extract_lt_normal_edges",
  "wasm_scene3d_build_lt_outline_proximity",
  "wasm_scene3d_stroke_lt_line_response",
  "wasm_scene3d_normalize_webgpu_rgba_readback",
  "wasm_scene3d_analyze_skp_mesh_topology",
  "wasm_scene3d_merge_skp_indexed_primitives",
  "wasm_scene3d_build_sculpt_csr_adjacency",
  "wasm_scene3d_hybrid_sculpt_deform_f32",
  "wasm_scene3d_solve_batch_two_bone_ik_f32",
  "wasm_scene3d_distribute_quat_twist_and_gaze_f32",
  "studio_scene3d_lt_fused_line_responses",
  "wasm_scene3d_lift3d_build_depth_and_symmetry",
  "wasm_scene3d_build_pathtrace_sah_bvh",
  "wasm_scene3d_lift3d_resample_box_grid",
  "wasm_scene3d_lift3d_refine_mask_and_quads",
  "wasm_scene3d_assemble_six_pass_lt_layers",
  "wasm_scene3d_conform_vrm_garment_to_body_f32",
  "wasm_scene3d_resolve_vrm_garment_skin_pushout_f32",
  "wasm_scene3d_build_vrm_undermesh_trim_mask_u8",
  "wasm_scene3d_xpbd_solve_distance_constraints_f32",
  "wasm_scene3d_xpbd_solve_sampled_capsules_f32",
  "wasm_scene3d_xpbd_project_body_capsule_contacts_f32",
  "wasm_scene3d_xpbd_solve_self_collision_f32",
  "wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32",
  "wasm_scene3d_xpbd_step_substep_f32",
  "wasm_scene3d_xpbd_build_self_collision_pairs_f32",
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
  if (
    bytes.byteLength < 8
    || bytes[0] !== 0x00
    || bytes[1] !== 0x61
    || bytes[2] !== 0x73
    || bytes[3] !== 0x6d
  ) {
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

/** `wasm-opt`가 설치돼 있으면 경로를 반환하고, 없으면 `null`을 반환해 LLVM `wasm-release` 산출물을 유지한다. */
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
  return null;
}

function buildToolchainEnv(extraRustFlags) {
  const home = homedir();
  const cargoHome = process.env.CARGO_HOME ?? join(home, ".cargo");
  const preferredDirs = [join(cargoHome, "bin"), join(home, ".cargo", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];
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

function runCargoBuild({ toolchain, target, buildStd, extraRustFlags }) {
  const env = buildToolchainEnv(extraRustFlags);
  const targetDir = process.env.CARGO_TARGET_DIR ? resolve(process.env.CARGO_TARGET_DIR) : join(CRATE_DIR, "target");
  const args = [];
  if (toolchain) args.push(`+${toolchain}`);
  args.push("build", "--offline", "--manifest-path", WORKSPACE_MANIFEST, "--target-dir", targetDir, "--profile", "wasm-release", "--target", target, "-p", "studio-wasm64-scene3d-kernels");
  if (buildStd) args.push("-Z", "build-std=core,alloc");

  const result = spawnSync("cargo", args, { cwd: REPO_ROOT, env, stdio: "inherit" });
  if (result.error) throw new Error(`cargo 실행 실패: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`cargo ${target} 빌드 실패 (exit ${result.status ?? -1})`);
  const outPath = join(targetDir, target, "wasm-release", "studio_wasm64_scene3d_kernels.wasm");
  if (!existsSync(outPath)) throw new Error(`컴파일된 .wasm 산출물을 찾을 수 없습니다: ${outPath}`);
  return outPath;
}

function maybeRunWasmOpt({ input, output, enableMemory64 }) {
  const wasmOpt = resolveWasmOptBinary();
  if (!wasmOpt) {
    copyFileSync(input, output);
    return { optimizedByWasmOpt: false };
  }
  const args = ["-Oz", "--converge", "--strip-debug", "--strip-producers", "--enable-bulk-memory", "--enable-nontrapping-float-to-int", "--enable-sign-ext", "--enable-simd"];
  if (enableMemory64) args.push("--enable-memory64");
  args.push(input, "-o", output);
  const result = spawnSync(wasmOpt, args, { cwd: REPO_ROOT, stdio: "inherit" });
  if (result.error) throw new Error(`wasm-opt 실행 실패 (${wasmOpt}): ${result.error.message}`);
  if (result.status !== 0) throw new Error(`wasm-opt 최적화 실패 (exit ${result.status ?? -1})`);
  return { optimizedByWasmOpt: true };
}

function createPtrHelper(exportsObj, expectMemory64) {
  const u = (n) => (expectMemory64 ? BigInt(n) : n >>> 0);
  const nullPtr = expectMemory64 ? 0n : 0;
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
  return { u, nullPtr, alloc, free, off: (ptr) => Number(ptr) };
}

function verifyScene3dKernelsSmoke(exportsObj, expectMemory64) {
  const h = createPtrHelper(exportsObj, expectMemory64);

  // 0. 슬랩 아레나 alloc / used / reset 확인
  exportsObj.wasm_reset_slab_arena();
  assert.equal(Number(exportsObj.wasm_slab_arena_used_bytes()), 0);
  const slabPtr = exportsObj.wasm_alloc_slab(512, 32);
  assert.ok(Number(slabPtr) > 0 && Number(slabPtr) % 32 === 0);
  assert.ok(Number(exportsObj.wasm_slab_arena_used_bytes()) >= 512);
  assert.ok(Number(exportsObj.wasm_reset_slab_arena()) >= 1);
  assert.equal(Number(exportsObj.wasm_slab_arena_used_bytes()), 0);

  // 1. SKP 동일 방향 삼각형 중복 제거 + 대칭 조형 + 법선 + 용접
  const posPtr = h.alloc(6 * 3 * 4), nrmPtr = h.alloc(6 * 3 * 4), uvPtr = h.alloc(6 * 2 * 4);
  const idxPtr = h.alloc(9 * 4), outIdxPtr = h.alloc(9 * 4), metaPtr = h.alloc(16);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(posPtr), 18).set([
      0, 0, 0, 1, 0, 0, 0, 1, 0,
      -0, 0, -0, 1, -0, 0, 0, 1, -0,
    ]);
    new Float32Array(exportsObj.memory.buffer, h.off(nrmPtr), 18).set([
      0, 0, 1, 0, 0, 1, 0, 0, 1,
      0, 0, 1, 0, 0, 1, 0, 0, 1,
    ]);
    new Float32Array(exportsObj.memory.buffer, h.off(uvPtr), 12).set([
      0, 0, 1, 0, 0, 1,
      0, 0, 1, 0, 0, 1,
    ]);
    new Uint32Array(exportsObj.memory.buffer, h.off(idxPtr), 9).set([0, 1, 2, 4, 5, 3, 0, 2, 1]);
    const kept = Number(exportsObj.wasm_scene3d_skp_dedup_oriented_triangles(
      posPtr, nrmPtr, uvPtr, 6, idxPtr, 9, 0, outIdxPtr, metaPtr,
    ));
    assert.equal(kept, 6, "중복 1개 제거 후 앞면+뒷면 6개 인덱스 유지");
    const meta = Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(metaPtr), 3));
    assert.deepEqual(meta, [6, 1, 0]);
  } finally {
    h.free(posPtr, 6 * 3 * 4); h.free(nrmPtr, 6 * 3 * 4); h.free(uvPtr, 6 * 2 * 4);
    h.free(idxPtr, 9 * 4); h.free(outIdxPtr, 9 * 4); h.free(metaPtr, 16);
  }

  // 2. Three RGBA Depth + Luma 단일 패스 디코드
  const dRgbaPtr = h.alloc(16);
  const cRgbaPtr = h.alloc(16);
  const outDPtr = h.alloc(16);
  const outLPtr = h.alloc(16);
  try {
    new Uint8Array(exportsObj.memory.buffer, h.off(dRgbaPtr), 16).set([
      128, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 64, 0, 0, 0,
    ]);
    new Uint8Array(exportsObj.memory.buffer, h.off(cRgbaPtr), 16).set([
      255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255,
    ]);
    const px = Number(exportsObj.wasm_scene3d_decode_three_rgba_depth_and_luma(
      2, 2, dRgbaPtr, cRgbaPtr, 1, outDPtr, outLPtr,
    ));
    assert.equal(px, 4);
    const decoded = new Float32Array(exportsObj.memory.buffer, h.off(outDPtr), 4);
    assert.ok(Math.abs(decoded[0] - 1.0) < 1e-5 && Math.abs(decoded[2] - 0.5) < 1e-5);
  } finally {
    h.free(dRgbaPtr, 16);
    h.free(cRgbaPtr, 16);
    h.free(outDPtr, 16);
    h.free(outLPtr, 16);
  }

  // 3. BVH 구축 + 레이캐스트 스모크
  const aabbPtr = h.alloc(4 * 6 * 4), rayPtr = h.alloc(8 * 4), nbPtr = h.alloc(7 * 6 * 4);
  const nmPtr = h.alloc(7 * 2 * 4), piPtr = h.alloc(4 * 4), hitPtr = h.alloc(4 * 4), ncPtr = h.alloc(16);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(aabbPtr), 24).set([
      0, 0, 0, 1, 1, 1,
      4, 0, 0, 5, 1, 1,
      8, 0, 0, 9, 1, 1,
      12, 0, 0, 13, 1, 1,
    ]);
    new Float32Array(exportsObj.memory.buffer, h.off(rayPtr), 8).set([
      4.5, 0.5, -5.0, 0, 0, 1, 0, 50,
    ]);
    const hits = Number(exportsObj.wasm_scene3d_build_and_raycast_flat_bvh_3d(
      aabbPtr, 4, rayPtr, nbPtr, nmPtr, piPtr, hitPtr, 4, ncPtr,
    ));
    assert.ok(hits >= 1);
    const hitList = Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(hitPtr), hits));
    assert.ok(hitList.includes(1));
  } finally {
    h.free(aabbPtr, 4 * 6 * 4); h.free(rayPtr, 8 * 4); h.free(nbPtr, 7 * 6 * 4);
    h.free(nmPtr, 7 * 2 * 4); h.free(piPtr, 4 * 4); h.free(hitPtr, 4 * 4); h.free(ncPtr, 16);
  }

  // 4. VRM 희소 모프 타깃 SIMD128 누적 스모크
  const basePtr = h.alloc(6 * 4);
  const deltaPtr = h.alloc(12 * 4);
  const wPtr = h.alloc(16);
  const outMorphPtr = h.alloc(6 * 4);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(basePtr), 6).set([1, 2, 3, 4, 5, 6]);
    new Float32Array(exportsObj.memory.buffer, h.off(deltaPtr), 12).set([
      2, 2, 2, 2, 2, 2,
      9, 9, 9, 9, 9, 9,
    ]);
    new Float32Array(exportsObj.memory.buffer, h.off(wPtr), 2).set([0.5, 0.0]);
    const active = Number(exportsObj.wasm_scene3d_accumulate_sparse_morph_targets_simd(
      basePtr, 6, deltaPtr, wPtr, 2, 1e-5, outMorphPtr,
    ));
    assert.equal(active, 1);
    const morphed = Array.from(new Float32Array(exportsObj.memory.buffer, h.off(outMorphPtr), 6));
    assert.deepEqual(morphed, [2, 3, 4, 5, 6, 7]);
  } finally {
    h.free(basePtr, 6 * 4);
    h.free(deltaPtr, 12 * 4);
    h.free(wPtr, 16);
    h.free(outMorphPtr, 6 * 4);
  }

  // 5. VRAM 레지던시 플래너 스모크
  const tbPtr = h.alloc(16), dmPtr = h.alloc(16), vfPtr = h.alloc(16), ltPtr = h.alloc(16);
  const pfPtr = h.alloc(16), actPtr = h.alloc(16), savPtr = h.alloc(16), totPtr = h.alloc(32);
  try {
    new Uint32Array(exportsObj.memory.buffer, h.off(tbPtr), 2).set([4_000_000, 4_000_000]);
    new Float32Array(exportsObj.memory.buffer, h.off(dmPtr), 2).set([2.0, 30.0]);
    new Uint8Array(exportsObj.memory.buffer, h.off(vfPtr), 2).set([1, 0]);
    new Uint32Array(exportsObj.memory.buffer, h.off(ltPtr), 2).set([100, 10]);
    new Uint8Array(exportsObj.memory.buffer, h.off(pfPtr), 2).set([1, 0]);
    const downgraded = Number(exportsObj.wasm_scene3d_plan_vram_residency_actions(
      tbPtr, dmPtr, vfPtr, ltPtr, pfPtr, 2, 100, 5_000_000n, actPtr, savPtr, totPtr,
    ));
    assert.equal(downgraded, 1);
    assert.deepEqual(Array.from(new Uint8Array(exportsObj.memory.buffer, h.off(actPtr), 2)), [0, 3]);
    const totals = new BigUint64Array(exportsObj.memory.buffer, h.off(totPtr), 3);
    assert.equal(totals[0], 8_000_000n);
    assert.equal(totals[1], 4_000_000n);
    assert.equal(totals[2], 4_000_000n);
  } finally {
    h.free(tbPtr, 16); h.free(dmPtr, 16); h.free(vfPtr, 16); h.free(ltPtr, 16);
    h.free(pfPtr, 16); h.free(actPtr, 16); h.free(savPtr, 16); h.free(totPtr, 32);
  }

  // 6. 확장 커널 스모크: 정본 LT(윤곽 근접도/리드백) + SKP 토폴로지 + 배치 Two-Bone IK
  const evPtr = h.alloc(16);
  const prPtr = h.alloc(16);
  const ikInPtr = h.alloc(16 * 4);
  const ikOutPtr = h.alloc(18 * 4);
  try {
    new Uint8Array(exportsObj.memory.buffer, h.off(evPtr), 16).set([
      255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const proxCnt = Number(exportsObj.wasm_scene3d_build_lt_outline_proximity(evPtr, 4, 4, prPtr));
    assert.ok(proxCnt >= 4);
    const prox = new Uint8Array(exportsObj.memory.buffer, h.off(prPtr), 16);
    assert.equal(prox[0], 255);
    assert.equal(prox[1], 191);

    new Float32Array(exportsObj.memory.buffer, h.off(ikInPtr), 16).set([
      0, 1, 0, 0, 0.5, 1, 0, 0.2, 0.2, 0.5, 0.5, 0, 0, 0.05, 1, 0.999,
    ]);
    const solved = Number(exportsObj.wasm_scene3d_solve_batch_two_bone_ik_f32(ikInPtr, 1, ikOutPtr));
    assert.equal(solved, 1);
    const ikOut = new Float32Array(exportsObj.memory.buffer, h.off(ikOutPtr), 18);
    assert.ok(Math.abs(ikOut[4] - 0.2) < 1e-4);
  } finally {
    h.free(evPtr, 16);
    h.free(prPtr, 16);
    h.free(ikInPtr, 16 * 4);
    h.free(ikOutPtr, 18 * 4);
  }

  // 7. Lift3D 원샷 깊이장 + 대칭 축 탐색/혼합 스모크
  const lCellsPtr = h.alloc(49);
  const lParamsPtr = h.alloc(5 * 8);
  const lHeightsPtr = h.alloc(49 * 8);
  const lSumPtr = h.alloc(6 * 8);
  try {
    const lCells = new Uint8Array(exportsObj.memory.buffer, h.off(lCellsPtr), 49);
    lCells.fill(0);
    for (let y = 1; y <= 5; y += 1) {
      for (let x = 1; x <= 5; x += 1) lCells[y * 7 + x] = 1;
    }
    new Float64Array(exportsObj.memory.buffer, h.off(lParamsPtr), 5).set([1, 0, 0.7, 0, 0.82]);
    const processed = Number(exportsObj.wasm_scene3d_lift3d_build_depth_and_symmetry(
      7, 7, lCellsPtr, h.nullPtr, h.nullPtr, 0, 2, (1 | 2 | 4 | 16 | 32), lParamsPtr, lHeightsPtr, lSumPtr,
    ));
    assert.equal(processed, 49);
    const lSum = new Float64Array(exportsObj.memory.buffer, h.off(lSumPtr), 6);
    assert.ok(Math.abs(lSum[0] - 3.0) < 1e-9, "5x5 정사각형 내접 최대 거리 = 3");
    assert.equal(lSum[1], 3.0, "대칭 축 x = 3");
    assert.equal(lSum[2], 1.0, "완전 대칭 IoU = 1");
    assert.equal(lSum[3], 1.0, "confident = 1");
    assert.equal(lSum[4], 1.0, "has_axis = 1");
    assert.equal(lSum[5], 1.0, "symmetry_applied = 1");
    const lHeights = new Float64Array(exportsObj.memory.buffer, h.off(lHeightsPtr), 49);
    assert.equal(lHeights[1 * 7 + 1], 0);
    assert.ok(lHeights[3 * 7 + 3] > 0.8 && lHeights[3 * 7 + 3] <= 1.0);
  } finally {
    h.free(lCellsPtr, 49);
    h.free(lParamsPtr, 5 * 8);
    h.free(lHeightsPtr, 49 * 8);
    h.free(lSumPtr, 6 * 8);
  }

  // 8. BVH 빌드 + Lift3D 리샘플/마스크/사각형 + 6패스 LT 합성 스모크
  const bPosPtr = h.alloc(12 * 3 * 4);
  const bIdxPtr = h.alloc(12 * 4);
  const bNbPtr = h.alloc(8 * 6 * 4);
  const bNmPtr = h.alloc(8 * 2 * 4);
  const bTiPtr = h.alloc(4 * 4);
  const bSumPtr = h.alloc(16);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(bPosPtr), 36).set([
      0, 0, 0, 1, 0, 0, 0, 1, 0,
      2, 0, 0, 3, 0, 0, 2, 1, 0,
      4, 0, 0, 5, 0, 0, 4, 1, 0,
      6, 0, 0, 7, 0, 0, 6, 1, 0,
    ]);
    new Uint32Array(exportsObj.memory.buffer, h.off(bIdxPtr), 12).set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const nCnt = Number(exportsObj.wasm_scene3d_build_pathtrace_sah_bvh(
      bPosPtr, 12, bIdxPtr, 12, bNbPtr, bNmPtr, bTiPtr, bSumPtr,
    ));
    assert.ok(nCnt >= 3);
    const bSum = new Uint32Array(exportsObj.memory.buffer, h.off(bSumPtr), 2);
    assert.equal(bSum[0], nCnt);
  } finally {
    h.free(bPosPtr, 12 * 3 * 4);
    h.free(bIdxPtr, 12 * 4);
    h.free(bNbPtr, 8 * 6 * 4);
    h.free(bNmPtr, 8 * 2 * 4);
    h.free(bTiPtr, 4 * 4);
    h.free(bSumPtr, 16);
  }

  const ltFlatPtr = h.alloc(12);
  const ltShPtr = h.alloc(12);
  const ltDepPtr = h.alloc(12);
  const ltOutCPtr = h.alloc(12);
  const ltOutSPtr = h.alloc(12);
  const ltOutDPtr = h.alloc(12);
  try {
    new Uint8Array(exportsObj.memory.buffer, h.off(ltFlatPtr), 12).set([200, 30, 20, 255, 20, 200, 30, 255, 30, 20, 200, 0]);
    new Uint8Array(exportsObj.memory.buffer, h.off(ltShPtr), 12).set([0, 0, 0, 0, 0, 0, 0, 128, 0, 0, 0, 255]);
    new Float32Array(exportsObj.memory.buffer, h.off(ltDepPtr), 3).set([0, 0.5, 1]);
    const tint = 254 | (215 << 8) | (170 << 16);
    const ltRc = Number(exportsObj.wasm_scene3d_assemble_six_pass_lt_layers(
      3, ltFlatPtr, ltShPtr, ltDepPtr, 1, 9, 3, 7, tint, ltOutCPtr, ltOutSPtr, ltOutDPtr,
    ));
    assert.equal(ltRc, 3);
    assert.deepEqual(Array.from(new Uint8Array(exportsObj.memory.buffer, h.off(ltOutDPtr), 12)), [254, 215, 170, 0, 254, 215, 170, 128, 0, 0, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(ltDepPtr), 3).set([0, 1.2, 1]);
    const ltErr = Number(exportsObj.wasm_scene3d_assemble_six_pass_lt_layers(
      3, ltFlatPtr, ltShPtr, ltDepPtr, 1, 9, 3, 7, tint, ltOutCPtr, ltOutSPtr, ltOutDPtr,
    ));
    assert.ok(ltErr < 0);
  } finally {
    h.free(ltFlatPtr, 12);
    h.free(ltShPtr, 12);
    h.free(ltDepPtr, 12);
    h.free(ltOutCPtr, 12);
    h.free(ltOutSPtr, 12);
    h.free(ltOutDPtr, 12);
  }

  const rsSrcPtr = h.alloc(4 * 2 * 4);
  const rsColPtr = h.alloc(2 * 3 * 8);
  const rsAlpPtr = h.alloc(2 * 8);
  const rsLumPtr = h.alloc(2 * 8);
  const mkInPtr = h.alloc(16);
  const mkOutPtr = h.alloc(16);
  const mkBndPtr = h.alloc(6 * 4);
  const mkQuadPtr = h.alloc(9);
  try {
    new Uint8Array(exportsObj.memory.buffer, h.off(rsSrcPtr), 32).set([
      0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255,
      0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255,
    ]);
    assert.equal(Number(exportsObj.wasm_scene3d_lift3d_resample_box_grid(
      rsSrcPtr, 4, 2, 2, 1, rsColPtr, rsAlpPtr, rsLumPtr,
    )), 2);
    assert.equal(new Float64Array(exportsObj.memory.buffer, h.off(rsAlpPtr), 2)[1], 1);
    new Uint8Array(exportsObj.memory.buffer, h.off(mkInPtr), 16).set([
      1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0,
    ]);
    const dropped = Number(exportsObj.wasm_scene3d_lift3d_refine_mask_and_quads(
      mkInPtr, 4, 4, 8, mkOutPtr, mkBndPtr, mkQuadPtr,
    ));
    assert.equal(dropped, 1);
    assert.equal(new Uint32Array(exportsObj.memory.buffer, h.off(mkBndPtr), 6)[4], 7);
  } finally {
    h.free(rsSrcPtr, 4 * 2 * 4);
    h.free(rsColPtr, 2 * 3 * 8);
    h.free(rsAlpPtr, 2 * 8);
    h.free(rsLumPtr, 2 * 8);
    h.free(mkInPtr, 16);
    h.free(mkOutPtr, 16);
    h.free(mkBndPtr, 6 * 4);
    h.free(mkQuadPtr, 9);
  }

  // 9. VRM 의상 버텍스 체형 컨폼 · 피부 관통 밀어내기 · 언더메시 트리밍 마스크 스모크
  const gPosPtr = h.alloc(6 * 4), gOutPtr = h.alloc(6 * 4), gProfPtr = h.alloc(6 * 8);
  const bP2Ptr = h.alloc(6 * 4), bN2Ptr = h.alloc(6 * 4), gSumPtr = h.alloc(3 * 8), gMaskPtr = h.alloc(16);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(gPosPtr), 6).set([-0.1, 1.3, -0.008, 0.1, 1.3, 0.015]);
    new Float64Array(exportsObj.memory.buffer, h.off(gProfPtr), 6).set([1.0, 1.2, 1.0, 1.0, 1.0, 1.7]);
    new Float32Array(exportsObj.memory.buffer, h.off(bP2Ptr), 6).set([-0.1, 1.3, 0.0, 0.1, 1.3, 0.0]);
    new Float32Array(exportsObj.memory.buffer, h.off(bN2Ptr), 6).set([0.0, 0.0, 1.0, 0.0, 0.0, 1.0]);
    assert.equal(Number(exportsObj.wasm_scene3d_conform_vrm_garment_to_body_f32(gPosPtr, 2, gProfPtr, gOutPtr)), 2);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(gOutPtr), 6)[0]) > 0.1);
    assert.ok(Number(exportsObj.wasm_scene3d_conform_vrm_garment_to_body_f32(gPosPtr, 2, gProfPtr, gPosPtr)) < 0);
    assert.equal(Number(exportsObj.wasm_scene3d_resolve_vrm_garment_skin_pushout_f32(gPosPtr, 2, bP2Ptr, bN2Ptr, 2, 3.5, 2, 0.12, gOutPtr, gSumPtr)), 2);
    const gSum = new Float64Array(exportsObj.memory.buffer, h.off(gSumPtr), 3);
    assert.equal(gSum[0], 1); assert.equal(gSum[1], 0);
    assert.ok(gSum[2] > 10 && new Float32Array(exportsObj.memory.buffer, h.off(gOutPtr), 6)[2] >= 0.0034);
    assert.ok(Number(exportsObj.wasm_scene3d_resolve_vrm_garment_skin_pushout_f32(gPosPtr, 2, bP2Ptr, bN2Ptr, 2, Number.NaN, 2, 0.12, gOutPtr, gSumPtr)) < 0);
    assert.equal(Number(exportsObj.wasm_scene3d_build_vrm_undermesh_trim_mask_u8(bP2Ptr, bN2Ptr, 2, gPosPtr, 2, 0.08, gMaskPtr)), 1);
    assert.deepEqual(Array.from(new Uint8Array(exportsObj.memory.buffer, h.off(gMaskPtr), 2)), [0, 1]);
  } finally {
    h.free(gPosPtr, 6 * 4); h.free(gOutPtr, 6 * 4); h.free(gProfPtr, 6 * 8);
    h.free(bP2Ptr, 6 * 4); h.free(bN2Ptr, 6 * 4); h.free(gSumPtr, 3 * 8); h.free(gMaskPtr, 16);
  }

  // 10. XPBD 의상 거리 제약 · 스웹 캡슐 · 인체 투영 · 자가충돌 · 후처리 속도/마찰/메트릭 스모크
  const xPosPtr = h.alloc(6 * 4), xOldPtr = h.alloc(6 * 4), xVelPtr = h.alloc(6 * 4);
  const xInvPtr = h.alloc(2 * 4), xRadPtr = h.alloc(2 * 4), xKinPtr = h.alloc(16);
  const xPairPtr = h.alloc(2 * 4), xRestPtr = h.alloc(16), xLamPtr = h.alloc(16), xMaskPtr = h.alloc(16);
  const xCapPtr = h.alloc(15 * 8), xSelIdxPtr = h.alloc(2 * 4), xSelF32Ptr = h.alloc(16 * 4);
  const xFbPtr = h.alloc(3 * 8), xSumPtr = h.alloc(2 * 8), xPerCapPtr = h.alloc(16);
  const xCntPtr = h.alloc(16), xMetPtr = h.alloc(10 * 4), xSubP = h.alloc(9 * 8), xSubC = h.alloc(20);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0, 0, 0, 2, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xInvPtr), 2).set([0, 1]);
    new Uint8Array(exportsObj.memory.buffer, h.off(xKinPtr), 2).set([0, 0]);
    new Uint32Array(exportsObj.memory.buffer, h.off(xPairPtr), 2).set([0, 1]);
    new Float32Array(exportsObj.memory.buffer, h.off(xRestPtr), 1).set([1]);
    new Float32Array(exportsObj.memory.buffer, h.off(xLamPtr), 2).set([0, 0]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_solve_distance_constraints_f32(xPosPtr, 2, xInvPtr, xKinPtr, xPairPtr, xRestPtr, h.nullPtr, 0, 1, xLamPtr, 4)), 1);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6)[3] - 1) < 1e-5);
    assert.ok(Number(exportsObj.wasm_scene3d_xpbd_solve_distance_constraints_f32(xPosPtr, 2, xInvPtr, xKinPtr, xPairPtr, xRestPtr, h.nullPtr, Number.NaN, 1, xLamPtr, 1)) < 0);

    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0.05, 0, 0, 0.5, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xInvPtr), 2).set([1, 1]);
    new Float32Array(exportsObj.memory.buffer, h.off(xRadPtr), 2).set([0.05, 0.05]);
    new Float64Array(exportsObj.memory.buffer, h.off(xCapPtr), 15).set([0, -0.5, 0, 0, 0.5, 0, 0.02, -0.5, 0, 0.02, 0.5, 0, 0.2, 0.5, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xLamPtr), 2).set([0, 0]);
    new Uint8Array(exportsObj.memory.buffer, h.off(xMaskPtr), 2).set([0, 0]);
    new Int32Array(exportsObj.memory.buffer, h.off(xSelIdxPtr), 2).set([-1, -1]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_solve_sampled_capsules_f32(xPosPtr, 2, xInvPtr, xRadPtr, xKinPtr, xCapPtr, 1, xLamPtr, xMaskPtr, xSelIdxPtr, xSelF32Ptr)), 2);
    assert.ok(new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6)[0] >= 0.249);
    assert.deepEqual(Array.from(new Int32Array(exportsObj.memory.buffer, h.off(xSelIdxPtr), 2)), [0, -1]);

    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0, 0, 0, 0.02, 0, 0]);
    new Uint8Array(exportsObj.memory.buffer, h.off(xKinPtr), 2).set([1, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xRadPtr), 2).set([0.01, 0.01]);
    new Float64Array(exportsObj.memory.buffer, h.off(xCapPtr), 7).set([0, -0.5, 0, 0, 0.5, 0, 0.1]);
    new Float64Array(exportsObj.memory.buffer, h.off(xFbPtr), 3).set([1, 0, 0]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_project_body_capsule_contacts_f32(xPosPtr, 2, xKinPtr, xRadPtr, xCapPtr, 1, xFbPtr, 8, xSumPtr, xPerCapPtr)), 2);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6)[3] - 0.11) < 1e-5);
    assert.ok(new Float64Array(exportsObj.memory.buffer, h.off(xSumPtr), 2)[1] <= 1e-6);
    assert.ok(Number(exportsObj.wasm_scene3d_xpbd_project_body_capsule_contacts_f32(xPosPtr, 2, xKinPtr, xRadPtr, xCapPtr, 1, xFbPtr, 8, h.nullPtr, xPerCapPtr)) < 0);

    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0, 0, 0, 0.05, 0, 0]);
    new Uint8Array(exportsObj.memory.buffer, h.off(xKinPtr), 2).set([0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xRadPtr), 2).set([0.1, 0.1]);
    new Float32Array(exportsObj.memory.buffer, h.off(xLamPtr), 2).set([0, 0]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_solve_self_collision_f32(xPosPtr, 2, xInvPtr, xRadPtr, 0, xKinPtr, xPairPtr, 1, 0, xLamPtr, 2)), 1);
    const scPos = new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6);
    assert.ok(Math.abs(Math.abs(scPos[3] - scPos[0]) - 0.2) < 1e-5);
    assert.ok(Number(exportsObj.wasm_scene3d_xpbd_solve_self_collision_f32(xPosPtr, 2, xInvPtr, xRadPtr, 0, xKinPtr, xPairPtr, 1, Number.NaN, xLamPtr, 1)) < 0);

    new Float32Array(exportsObj.memory.buffer, h.off(xOldPtr), 6).set([0, 0, 0, 1, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0, 0, 0, 1.1, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xInvPtr), 2).set([0, 1]);
    new Uint32Array(exportsObj.memory.buffer, h.off(xCntPtr), 3).set([1, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xLamPtr), 1).set([-0.25]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32(xPosPtr, xOldPtr, 2, xInvPtr, h.nullPtr, xKinPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, h.nullPtr, 1 / 120, xVelPtr, xPairPtr, xRestPtr, xLamPtr, xCntPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, h.nullPtr, 0, xMetPtr)), 2);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(xVelPtr), 6)[3] - 12) < 1e-4);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(xMetPtr), 10)[0] - 0.1) < 1e-5);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(xMetPtr), 10)[5] - 0.25) < 1e-6);

    // 11. XPBD 정수 공간 해시 자가충돌 브로드페이즈(#52) + 단일 호출 융합 서브스텝(#51) 스모크
    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0, 0, 0, 0.05, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xRadPtr), 2).set([0.1, 0.1]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_build_self_collision_pairs_f32(xPosPtr, 2, xRadPtr, h.nullPtr, 0, 0.2, 10000, 4, 16, xPairPtr, 1, xSubC)), 1);
    assert.deepEqual(Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(xPairPtr), 2)), [0, 1]);
    assert.equal(new Uint32Array(exportsObj.memory.buffer, h.off(xSubC), 4)[3], 0);
    assert.ok(Number(exportsObj.wasm_scene3d_xpbd_build_self_collision_pairs_f32(xPosPtr, 2, xRadPtr, h.nullPtr, 0, -0.1, 10000, 4, 16, xPairPtr, 1, xSubC)) < 0);

    new Float32Array(exportsObj.memory.buffer, h.off(xOldPtr), 6).set([0, 0, 0, 0.05, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xVelPtr), 6).fill(0);
    new Uint8Array(exportsObj.memory.buffer, h.off(xKinPtr), 2).set([1, 0]);
    new Float64Array(exportsObj.memory.buffer, h.off(xSubP), 9).set([1 / 120, Math.exp(-0.5 / 120), 0, -9.81, 0, 0, 0, 0, 0.2]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_step_substep_f32(xPosPtr, xVelPtr, xOldPtr, 2, xInvPtr, xRadPtr, xKinPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, h.nullPtr, h.nullPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, 0, xSubP, 4, 1, 10000, 16, xMetPtr, xSubC)), 2);
    assert.equal(new Uint32Array(exportsObj.memory.buffer, h.off(xSubC), 5)[1], 1);
    assert.ok(Number(exportsObj.wasm_scene3d_xpbd_step_substep_f32(xPosPtr, xPosPtr, xOldPtr, 2, xInvPtr, xRadPtr, xKinPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, h.nullPtr, h.nullPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, 0, xSubP, 4, 1, 10000, 16, xMetPtr, xSubC)) < 0);
  } finally {
    h.free(xPosPtr, 6 * 4); h.free(xOldPtr, 6 * 4); h.free(xVelPtr, 6 * 4);
    h.free(xInvPtr, 2 * 4); h.free(xRadPtr, 2 * 4); h.free(xKinPtr, 16);
    h.free(xPairPtr, 2 * 4); h.free(xRestPtr, 16); h.free(xLamPtr, 16); h.free(xMaskPtr, 16);
    h.free(xCapPtr, 15 * 8); h.free(xSelIdxPtr, 2 * 4); h.free(xSelF32Ptr, 16 * 4);
    h.free(xFbPtr, 3 * 8); h.free(xSumPtr, 2 * 8); h.free(xPerCapPtr, 16);
    h.free(xCntPtr, 16); h.free(xMetPtr, 10 * 4); h.free(xSubP, 9 * 8); h.free(xSubC, 20);
  }
}

export async function verifyScene3dKernelsBinary(wasmPath, { expectMemory64 }) {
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
    throw new Error(
      `WASM 크기 상한(${MAX_WASM_BYTE_LENGTH} B) 초과: ${bytes.byteLength} B (${wasmPath})`,
    );
  }

  assert.ok(WebAssembly.validate(bytes), `Node V8 WebAssembly.validate() 실패: ${wasmPath}`);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const exportsObj = instance.exports;
  for (const name of REQUIRED_WASM_EXPORTS) {
    if (!(name in exportsObj)) throw new Error(`필수 Wasm export 누락(${wasmPath}): ${name}`);
  }

  const abiVersion = Number(exportsObj.wasm_scene3d_kernels_abi_version());
  const capabilities = Number(exportsObj.wasm_scene3d_kernels_capabilities());
  const extCapabilities = Number(exportsObj.wasm_scene3d_kernels_ext_capabilities());
  const pointerBits = Number(exportsObj.wasm_pointer_width_bits());
  assert.equal(abiVersion, EXPECTED_ABI_VERSION);
  assert.equal(capabilities, EXPECTED_CAPABILITIES_MASK);
  assert.equal(extCapabilities, EXPECTED_EXT_CAPABILITIES_MASK);
  assert.equal(pointerBits, expectMemory64 ? 64 : 32);

  verifyScene3dKernelsSmoke(exportsObj, expectMemory64);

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
    sha256,
    exportCount: Object.keys(exportsObj).length,
  };
}

async function buildAndVerifyAll() {
  const scratchDir = mkdtempSync(join(tmpdir(), "toonstudio-scene3d-kernels-wasm-"));
  try {
    const rawWasm64 = runCargoBuild({
      toolchain: NIGHTLY_TOOLCHAIN,
      target: "wasm64-unknown-unknown",
      buildStd: true,
      extraRustFlags: "-Z unstable-options -C panic=immediate-abort -C target-feature=+simd128,+bulk-memory",
    });
    const optWasm64 = join(scratchDir, "studio-wasm64-scene3d-kernels-memory64.wasm");
    const opt64Info = maybeRunWasmOpt({ input: rawWasm64, output: optWasm64, enableMemory64: true });
    const report64 = await verifyScene3dKernelsBinary(optWasm64, { expectMemory64: true });

    const rawWasm32 = runCargoBuild({
      toolchain: NIGHTLY_TOOLCHAIN,
      target: "wasm32-unknown-unknown",
      buildStd: true,
      extraRustFlags: "-Z unstable-options -C panic=immediate-abort -C target-feature=+simd128,+bulk-memory",
    });
    const optWasm32 = join(scratchDir, "studio-wasm64-scene3d-kernels.wasm");
    const opt32Info = maybeRunWasmOpt({ input: rawWasm32, output: optWasm32, enableMemory64: false });
    const report32 = await verifyScene3dKernelsBinary(optWasm32, { expectMemory64: false });

    mkdirSync(dirname(PUBLIC_WASM64_PATH), { recursive: true });
    copyFileSync(optWasm64, PUBLIC_WASM64_PATH);
    copyFileSync(optWasm32, PUBLIC_WASM32_PATH);

    return {
      wasm64: {
        ...report64,
        optimizedByWasmOpt: opt64Info.optimizedByWasmOpt,
        path: relative(REPO_ROOT, PUBLIC_WASM64_PATH),
      },
      wasm32: {
        ...report32,
        optimizedByWasmOpt: opt32Info.optimizedByWasmOpt,
        path: relative(REPO_ROOT, PUBLIC_WASM32_PATH),
      },
    };
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
}

export async function main(argv = process.argv.slice(2)) {
  const isCheckOnly = argv.includes("--check");
  const reports = isCheckOnly
    ? {
        wasm64: await verifyScene3dKernelsBinary(PUBLIC_WASM64_PATH, { expectMemory64: true }),
        wasm32: await verifyScene3dKernelsBinary(PUBLIC_WASM32_PATH, { expectMemory64: false }),
      }
    : await buildAndVerifyAll();

  for (const [label, r] of Object.entries(reports)) {
    const flagHex = `0x${r.memoryFlags.toString(16).padStart(2, "0")}`;
    const capHex = `0x${r.capabilities.toString(16).padStart(2, "0")}`;
    console.log(
      `[wasm64-scene3d-kernels:${label}] OK · ${r.path} · ${r.byteLength.toLocaleString("en-US")} B (${r.kib} KiB) · flags=${flagHex} · ptr=${r.pointerBits}bit · ABI=${r.abiVersion} · caps=${capHex} · exports=${r.exportCount} · sha256=${r.sha256.slice(0, 16)}…`,
    );
  }
  return reports;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(
      `[wasm64-scene3d-kernels] 실패: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  });
}
