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

import { verifyScene3dKernelsSmoke } from "./lib/wasm64-scene3d-kernels-smoke.mjs";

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
  "wasm_scene3d_lift3d_count_card_depth_gaps",
  "wasm_scene3d_lift3d_normalize_positions_f64",
  "wasm_scene3d_vrm_transfer_skin_weights_f64",
  "wasm_scene3d_vrm_apply_texture_paint_ops_rgba",
  "wasm_scene3d_hlr_extract_visible_segments_f64",
  "wasm_scene3d_vrm_skin_floor_project_f64",
  "wasm_scene3d_vrm_body_shape_morphs_f64",
  "wasm_scene3d_vrm_welded_smooth_normals_f64",
  "wasm_scene3d_vrm_guard_garment_capsule_clipping_f32",
  "wasm_scene3d_section_plane_clip_and_intersect_f64",
  "wasm_scene3d_selective_gaussian_bilateral_rgba",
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
  const args = [
    "--merge-similar-functions", "--duplicate-function-elimination", "--code-folding",
    "-Oz", "--converge", "--strip-debug", "--strip-producers", "--strip-target-features",
    "--low-memory-unused", "--coalesce-locals-learning",
    "--reorder-locals", "--reorder-functions", "--reorder-globals",
    "--enable-bulk-memory", "--enable-nontrapping-float-to-int", "--enable-sign-ext", "--enable-simd",
  ];
  if (enableMemory64) args.push("--enable-memory64");
  args.push(input, "-o", output);
  const result = spawnSync(wasmOpt, args, { cwd: REPO_ROOT, stdio: "inherit" });
  if (result.error) throw new Error(`wasm-opt 실행 실패 (${wasmOpt}): ${result.error.message}`);
  if (result.status !== 0) throw new Error(`wasm-opt 최적화 실패 (exit ${result.status ?? -1})`);
  return { optimizedByWasmOpt: true };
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
