import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  EXPECTED_ABI_VERSION,
  EXPECTED_CAPABILITIES_MASK,
  EXPECTED_EXT_CAPABILITIES_MASK,
  inspectWasmMemorySection,
  main,
  MAX_WASM_BYTE_LENGTH,
  PUBLIC_WASM32_PATH,
  PUBLIC_WASM64_PATH,
  REQUIRED_WASM_EXPORTS,
  resolveWasmOptBinary,
  verifyScene3dKernelsBinary,
} from "./build-wasm64-scene3d-kernels.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("inspectWasmMemorySection: 실물 scene3d memory64(0x04)와 wasm32(0x00) 플래그 및 오류 입력을 판별한다", () => {
  const bytes64 = fs.readFileSync(PUBLIC_WASM64_PATH);
  const bytes32 = fs.readFileSync(PUBLIC_WASM32_PATH);

  const sec64 = inspectWasmMemorySection(bytes64);
  assert.equal(sec64.flags & 0x04, 0x04);
  assert.equal(sec64.isMemory64, true);
  assert.ok(sec64.minPages >= 1);
  assert.ok(bytes64.byteLength <= MAX_WASM_BYTE_LENGTH);

  const sec32 = inspectWasmMemorySection(bytes32);
  assert.equal(sec32.flags, 0x00);
  assert.equal(sec32.isMemory64, false);
  assert.ok(sec32.minPages >= 1);
  assert.ok(bytes32.byteLength <= MAX_WASM_BYTE_LENGTH);

  assert.throws(() => inspectWasmMemorySection(new Uint8Array([1, 2, 3, 4])), /매직 헤더/);
  assert.throws(
    () => inspectWasmMemorySection(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])),
    /Section 5/,
  );
});

test("resolveWasmOptBinary: 설치 여부에 따라 경로 문자열 또는 null을 반환한다", () => {
  const bin = resolveWasmOptBinary();
  assert.ok(bin === null || (typeof bin === "string" && bin.length > 0));
});

test("verifyScene3dKernelsBinary + main(--check): memory64/wasm32 V8 스모크 검증과 불일치·경로 누출 거부를 확인한다", async () => {
  const reports = await main(["--check"]);
  assert.equal(reports.wasm64.isMemory64, true);
  assert.equal(reports.wasm64.memoryFlags & 0x04, 0x04);
  assert.equal(reports.wasm64.pointerBits, 64);
  assert.equal(reports.wasm64.abiVersion, EXPECTED_ABI_VERSION);
  assert.equal(reports.wasm64.capabilities, EXPECTED_CAPABILITIES_MASK);
  assert.equal(reports.wasm64.extCapabilities, EXPECTED_EXT_CAPABILITIES_MASK);
  assert.equal(reports.wasm64.exportCount, REQUIRED_WASM_EXPORTS.length);
  assert.equal(reports.wasm64.exportCount, 63);
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_xpbd_solve_distance_constraints_f32"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_xpbd_solve_sampled_capsules_f32"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_xpbd_project_body_capsule_contacts_f32"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_xpbd_solve_self_collision_f32"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_xpbd_step_substep_f32"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_xpbd_build_self_collision_pairs_f32"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_lift3d_count_card_depth_gaps"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_lift3d_normalize_positions_f64"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_vrm_transfer_skin_weights_f64"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_vrm_apply_texture_paint_ops_rgba"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_hlr_extract_visible_segments_f64"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_vrm_skin_floor_project_f64"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_vrm_body_shape_morphs_f64"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_vrm_welded_smooth_normals_f64"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_vrm_guard_garment_capsule_clipping_f32"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_section_plane_clip_and_intersect_f64"));
  assert.ok(REQUIRED_WASM_EXPORTS.includes("wasm_scene3d_selective_gaussian_bilateral_rgba"));

  assert.equal(reports.wasm32.isMemory64, false);
  assert.equal(reports.wasm32.memoryFlags, 0x00);
  assert.equal(reports.wasm32.pointerBits, 32);
  assert.equal(reports.wasm32.abiVersion, EXPECTED_ABI_VERSION);
  assert.equal(reports.wasm32.capabilities, EXPECTED_CAPABILITIES_MASK);
  assert.equal(reports.wasm32.extCapabilities, EXPECTED_EXT_CAPABILITIES_MASK);
  assert.equal(reports.wasm32.exportCount, REQUIRED_WASM_EXPORTS.length);

  await assert.rejects(
    verifyScene3dKernelsBinary(PUBLIC_WASM64_PATH, { expectMemory64: false }),
    /wasm32 플래그 불일치/,
  );
  await assert.rejects(
    verifyScene3dKernelsBinary(PUBLIC_WASM32_PATH, { expectMemory64: true }),
    /memory64 플래그 불일치/,
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "scene3d-kernels-test-"));
  try {
    const tainted = Buffer.concat([
      fs.readFileSync(PUBLIC_WASM32_PATH),
      Buffer.from([0x00, 0x0e, 0x04, 0x74, 0x65, 0x73, 0x74]),
      Buffer.from("/Users/leak"),
    ]);
    const taintedPath = path.join(tmpDir, "tainted.wasm");
    fs.writeFileSync(taintedPath, tainted);
    await assert.rejects(
      verifyScene3dKernelsBinary(taintedPath, { expectMemory64: false }),
      /로컬 경로 마커/,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
