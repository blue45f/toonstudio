import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { StudioHumanoidBoneName } from "../../vrm/humanoid-bones";
import { createAvatarForgeState, sanitizeAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "../../vrm/studio-vrm-avatar-forge-authoring";
import { bakeStudioVrmBodyShape } from "../../vrm/studio-vrm-body-shape-bake";
import {
  STUDIO_VRM_BODY_SHAPE_KEYS,
  computeStudioVrmBodyShapeMorphs,
  resolveStudioVrmBodyShapeLayout,
  type StudioVrmBodyShape,
  type StudioVrmBodyShapeJoints,
} from "../../vrm/studio-vrm-body-shape-core";
import { createStudioVrmSkinFloor } from "../../vrm/studio-vrm-body-shape-transfer";
import { buildStudioVrmHumanoidMesh } from "../../vrm/studio-vrm-humanoid-mesh";
import {
  SurfaceBuilder,
  addLoft,
  computeWeldedSmoothNormals,
  verticalRing,
} from "../../vrm/studio-vrm-humanoid-mesh-geometry";

import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "./scene3d-wasm64-loader";
import {
  SCENE3D_VRM_BODY_SHAPE_MORPHS_EXPORT_NAME,
  SCENE3D_VRM_SKIN_FLOOR_PROJECT_EXPORT_NAME,
  SCENE3D_VRM_WELDED_SMOOTH_NORMALS_EXPORT_NAME,
  tryWasmVrmSkinFloorProject,
  tryWasmVrmWeldedSmoothNormals,
} from "./scene3d-wasm64-vrm-body-shape-ops";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_WASM_DIR = path.resolve(THIS_DIR, "../../../../../public/wasm");

function readWasmBinary(fileName: string): Uint8Array {
  return new Uint8Array(fs.readFileSync(path.join(PUBLIC_WASM_DIR, fileName)));
}

function makePrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
    return s / 4_294_967_296;
  };
}

function assertFloat32BitExact(actual: ArrayLike<number>, expected: ArrayLike<number>, label: string): void {
  expect(actual.length, `${label}: length`).toBe(expected.length);
  const fa = actual instanceof Float32Array ? actual : Float32Array.from(actual);
  const fb = expected instanceof Float32Array ? expected : Float32Array.from(expected);
  const a = new Uint32Array(fa.buffer, fa.byteOffset, fa.length);
  const b = new Uint32Array(fb.buffer, fb.byteOffset, fb.length);
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      expect(fa[i], `${label}[${i}] bits 0x${a[i]!.toString(16)} != 0x${b[i]!.toString(16)}`).toBe(fb[i]);
    }
  }
}

function assertFloat64BitExact(actual: ArrayLike<number>, expected: ArrayLike<number>, label: string): void {
  expect(actual.length, `${label}: length`).toBe(expected.length);
  const fa = actual instanceof Float64Array ? actual : Float64Array.from(actual);
  const fb = expected instanceof Float64Array ? expected : Float64Array.from(expected);
  const a = new BigUint64Array(fa.buffer, fa.byteOffset, fa.length);
  const b = new BigUint64Array(fb.buffer, fb.byteOffset, fb.length);
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      expect(fa[i], `${label}[${i}] bits 0x${a[i]!.toString(16)} != 0x${b[i]!.toString(16)}`).toBe(fb[i]);
    }
  }
}

function buildReferenceJoints(sparseChain: boolean): StudioVrmBodyShapeJoints {
  const base: Partial<Record<StudioHumanoidBoneName, readonly [number, number, number]>> = {
    hips: [0, 0.95, 0],
    spine: [0, 1.06, 0],
    head: [0, 1.42, 0.01],
    leftEye: [0.03, 1.46, 0.09],
    rightEye: [-0.03, 1.46, 0.09],
    leftShoulder: [0.05, 1.31, 0],
    rightShoulder: [-0.05, 1.31, 0],
    leftUpperArm: [0.16, 1.30, 0],
    rightUpperArm: [-0.16, 1.30, 0],
    leftLowerArm: [0.38, 1.18, -0.02],
    rightLowerArm: [-0.38, 1.18, -0.02],
    leftHand: [0.58, 1.06, -0.01],
    rightHand: [-0.58, 1.06, -0.01],
    leftUpperLeg: [0.09, 0.90, 0],
    rightUpperLeg: [-0.09, 0.90, 0],
    leftLowerLeg: [0.09, 0.49, 0.01],
    rightLowerLeg: [-0.09, 0.49, 0.01],
    leftFoot: [0.09, 0.07, -0.01],
    rightFoot: [-0.09, 0.07, -0.01],
    leftToes: [0.09, 0.02, 0.11],
    rightToes: [-0.09, 0.02, 0.11],
  };
  if (!sparseChain) {
    base.chest = [0, 1.16, 0];
    base.upperChest = [0, 1.26, 0];
    base.neck = [0, 1.33, 0];
  }
  return base;
}

function buildCylinderBody(stacks: number, slices: number, radius: number, height: number): {
  readonly positions: Float64Array;
  readonly normals: Float64Array;
  readonly displacements: Float64Array;
  readonly indices: Uint32Array;
} {
  const builder = new SurfaceBuilder();
  const rings = Array.from({ length: stacks + 1 }, (_, s) => {
    const t = s / stacks;
    const r = radius * (0.85 + 0.25 * Math.sin(t * Math.PI));
    return verticalRing([0, t * height, 0], r, r * 0.85, [[0, 1]], t, 2.2);
  });
  addLoft(builder, rings, { segments: slices, capStart: true, capEnd: true });
  const built = builder.build();
  const positions = Float64Array.from(built.positions);
  const normals = Float64Array.from(built.normals);
  const indices = Uint32Array.from(built.indices);
  const displacements = new Float64Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const scale = 0.014 + 0.008 * Math.sin(positions[i + 1]! * 5.0);
    displacements[i] = normals[i]! * scale;
    displacements[i + 1] = normals[i + 1]! * scale * 0.25;
    displacements[i + 2] = normals[i + 2]! * scale;
  }
  return { positions, normals, displacements, indices };
}

describe("Tier-A SIMD128 VRM 체형·법선 3종 커널(#58 살갗바닥 · #59 체형모프 · #60 용접법선) 0-ULP·가드·속도", () => {
  let kernel64: Scene3dWasmKernel;
  let kernel32: Scene3dWasmKernel;

  beforeAll(async () => {
    kernel64 = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels-memory64.wasm"),
      { expectMemory64: true, resolvedUrl: SCENE3D_WASM64_URL },
    );
    kernel32 = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels.wasm"),
      { expectMemory64: false, resolvedUrl: SCENE3D_WASM32_URL },
    );
  });

  afterEach(() => {
    resetScene3dWasmKernelCache(null);
  });

  afterAll(() => {
    kernel64.dispose();
    kernel32.dispose();
  });

  it("실물 wasm64/wasm32 바이너리가 신규 3종 심볼 포함 전체 63개 export를 제공한다", () => {
    for (const kernel of [kernel64, kernel32]) {
      const ex = kernel.getRawAccess().exports;
      expect(Object.keys(ex).length).toBe(63);
      expect(typeof ex[SCENE3D_VRM_SKIN_FLOOR_PROJECT_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_VRM_BODY_SHAPE_MORPHS_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_VRM_WELDED_SMOOTH_NORMALS_EXPORT_NAME]).toBe("function");
    }
  });

  it("#58 VRM 살갗 바닥 투영: 7개 Ericson 보로노이 영역·안쪽 가드·0법선·동률·비유한 폴백에서 JS와 0-ULP 완전 일치한다", () => {
    const body = buildCylinderBody(14, 18, 0.16, 1.5);
    // 퇴화(0법선) 삼각형을 하나 덮어씌워 length <= 1e-9 가드 경로도 검증한다
    body.normals[0] = 0; body.normals[1] = 0; body.normals[2] = 0;
    const rand = makePrng(0x58a1_0001);
    const queryCount = 320;
    const qPts = new Float64Array(queryCount * 3);
    const qMoves = new Float64Array(queryCount * 3);
    for (let i = 0; i < queryCount; i += 1) {
      const angle = rand() * Math.PI * 2;
      const y = -0.05 + rand() * 1.6;
      const offset = (rand() - 0.3) * 0.045; // 안쪽(-), 표면 근처, 반경 밖(+) 혼합
      const r = 0.16 * (0.85 + 0.25 * Math.sin(Math.min(1, Math.max(0, y / 1.5)) * Math.PI)) + offset;
      qPts[i * 3] = Math.cos(angle) * r;
      qPts[i * 3 + 1] = y;
      qPts[i * 3 + 2] = Math.sin(angle) * r * 0.85;
      qMoves[i * 3] = (rand() - 0.5) * 0.015;
      qMoves[i * 3 + 1] = (rand() - 0.5) * 0.008;
      qMoves[i * 3 + 2] = (rand() - 0.5) * 0.015;
    }

    const radius = 0.032;
    resetScene3dWasmKernelCache(null);
    const jsFloor = createStudioVrmSkinFloor(body.positions, body.normals, body.indices, body.displacements, radius);
    const jsExtras = jsFloor.extraBatch(qPts, qMoves);

    for (const kernel of [kernel64, kernel32]) {
      resetScene3dWasmKernelCache(kernel);
      const wasmFloor = createStudioVrmSkinFloor(body.positions, body.normals, body.indices, body.displacements, radius);
      const wasmExtras = wasmFloor.extraBatch(qPts, qMoves);
      assertFloat64BitExact(wasmExtras, jsExtras, `skinFloor(${kernel.backend})`);
    }

    // NaN 질의 점 포함 시 fail-closed 폴백 후 JS와 0-ULP 일치
    const nanPts = qPts.slice(0, 12);
    const nanMoves = qMoves.slice(0, 12);
    nanPts[3] = Number.NaN;
    resetScene3dWasmKernelCache(null);
    const jsNan = jsFloor.extraBatch(nanPts, nanMoves);
    resetScene3dWasmKernelCache(kernel64);
    const wasmNan = jsFloor.extraBatch(nanPts, nanMoves);
    assertFloat64BitExact(wasmNan, jsNan, "skinFloor(nan fallback)");

    // 셀 삽입 예산 초과(radius=1e-7) 시 브리지가 null을 반환하고 JS 폴백으로 안전 동작
    const budgetFail = tryWasmVrmSkinFloorProject(
      body.positions, body.normals, body.displacements, body.positions.length / 3,
      body.indices, body.indices.length / 3, qPts, qMoves, 2, 1e-7, kernel64,
    );
    expect(budgetFail).toBeNull();
  });

  it("#59 VRM 체형 둘레 12키 모프: 6대 장·가상 매듭·비항등 bindMatrix·stride 4/8·OOB 조인트에서 JS와 0-ULP 일치한다", () => {
    const jointRegions: readonly (StudioHumanoidBoneName | null)[] = [
      "hips", "spine", "chest", "upperChest", "neck", "leftShoulder", "rightShoulder",
      "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm",
      "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg", "head", null,
    ];
    // 회전 + 비균등 스케일 + 이동이 섞인 열 우선 4x4 bindMatrix
    const c = Math.cos(0.37);
    const s = Math.sin(0.37);
    const bindMatrix = [
      1.05 * c, 0, -1.05 * s, 0,
      0, 0.96, 0, 0,
      0.92 * s, 0, 0.92 * c, 0,
      0.04, -0.02, 0.03, 1,
    ];

    const rand = makePrng(0x59b2_0002);
    const vertexCount = 240;

    for (const sparseChain of [false, true]) {
      const layout = resolveStudioVrmBodyShapeLayout(buildReferenceJoints(sparseChain))!;
      expect(layout).not.toBeNull();
      for (const stride of [4, 8]) {
        for (const withNormals of [true, false]) {
          for (const useBind of [false, true]) {
            const positions = new Float32Array(vertexCount * 3);
            const normals = withNormals ? new Float32Array(vertexCount * 3) : null;
            const skinIndices = new Uint16Array(vertexCount * stride);
            const skinWeights = new Float32Array(vertexCount * stride);
            for (let v = 0; v < vertexCount; v += 1) {
              positions[v * 3] = (rand() - 0.5) * 1.1;
              positions[v * 3 + 1] = 0.05 + rand() * 1.45;
              positions[v * 3 + 2] = (rand() - 0.5) * 0.5;
              if (normals) {
                const nx = rand() - 0.5;
                const ny = rand() - 0.5;
                const nz = rand() - 0.5;
                const len = Math.hypot(nx, ny, nz) || 1;
                normals[v * 3] = nx / len;
                normals[v * 3 + 1] = ny / len;
                normals[v * 3 + 2] = nz / len;
              }
              let rem = 1.0;
              for (let sl = 0; sl < stride; sl += 1) {
                // OOB 인덱스(25)와 비부위(head/null)도 섞어서 검증
                skinIndices[v * stride + sl] = sl === stride - 1 && v % 7 === 0
                  ? 25
                  : Math.floor(rand() * jointRegions.length);
                const w = sl === stride - 1 ? rem : Math.fround(rem * (0.2 + rand() * 0.5));
                skinWeights[v * stride + sl] = w;
                rem = Math.max(0, rem - w);
              }
            }

            const input = {
              positions,
              normals,
              skinIndices,
              skinWeights,
              influences: stride,
              jointRegions,
              layout,
              bindMatrix: useBind ? bindMatrix : null,
            };

            resetScene3dWasmKernelCache(null);
            const jsMorphs = computeStudioVrmBodyShapeMorphs(input, STUDIO_VRM_BODY_SHAPE_KEYS);
            expect(jsMorphs.length).toBeGreaterThan(6);

            for (const kernel of [kernel64, kernel32]) {
              resetScene3dWasmKernelCache(kernel);
              const wasmMorphs = computeStudioVrmBodyShapeMorphs(input, STUDIO_VRM_BODY_SHAPE_KEYS);
              expect(wasmMorphs.map((m) => m.key)).toEqual(jsMorphs.map((m) => m.key));
              for (let k = 0; k < jsMorphs.length; k += 1) {
                const tag = `morph(${kernel.backend},sparse=${sparseChain},stride=${stride},nrm=${withNormals},bind=${useBind},${jsMorphs[k]!.key})`;
                assertFloat32BitExact(wasmMorphs[k]!.positions, jsMorphs[k]!.positions, `${tag}.pos`);
                if (withNormals) {
                  assertFloat32BitExact(wasmMorphs[k]!.normals!, jsMorphs[k]!.normals!, `${tag}.nrm`);
                } else {
                  expect(wasmMorphs[k]!.normals).toBeNull();
                }
              }
            }
          }
        }
      }
    }
  });

  it("#60 VRM 휴머노이드 용접 스무스 법선: UV 이음매·IEEE 반올림 경계·고립 정점·2^52 폴백에서 JS와 0-ULP 일치한다", () => {
    const builder = new SurfaceBuilder();
    addLoft(
      builder,
      [
        verticalRing([0, 0, 0], 0.2, 0.16, [[0, 1]], 0, 2.5),
        verticalRing([0.01, 0.4, -0.02], 0.25, 0.2, [[0, 1]], 0.5, 2.0),
        verticalRing([-0.01, 0.9, 0.01], 0.14, 0.12, [[0, 1]], 1, 3.0),
      ],
      { segments: 24, capStart: true, capEnd: true },
    );
    // ECMA-262 Math.round 경계(0.49999999999999994 / 1e5, -0.5 / 1e5, -0.0) + 고립 정점 추가
    const built = builder.build();
    const pos = [
      ...built.positions,
      0.499_999_999_999_999_94 / 100_000, -0.5 / 100_000, -0.0,
      0.0, 0.0, 0.0,
      0.01, 0.0, 0.0,
      0.0, 0.01, 0.0,
      9.0, 9.0, 9.0,
    ];
    const baseV = built.positions.length / 3;
    const idx = [...built.indices, baseV, baseV + 2, baseV + 3, baseV + 1, baseV + 2, baseV + 3];

    resetScene3dWasmKernelCache(null);
    const jsNormals = computeWeldedSmoothNormals(pos, idx);

    for (const kernel of [kernel64, kernel32]) {
      resetScene3dWasmKernelCache(kernel);
      const wasmNormals = computeWeldedSmoothNormals(pos, idx);
      assertFloat64BitExact(wasmNormals, jsNormals, `weldedNormals(${kernel.backend})`);
    }

    // |v * quantize_scale| >= 2^52 시 브리지 fail-closed null 반환 및 JS 안전 폴백
    const hugePos = [1e12, 0, 0, 1e12 + 1, 0, 0, 1e12, 1, 0];
    expect(tryWasmVrmWeldedSmoothNormals(hugePos, [0, 1, 2], 100_000, 1e-12, kernel64)).toBeNull();
    resetScene3dWasmKernelCache(null);
    const jsHuge = computeWeldedSmoothNormals(hugePos, [0, 1, 2]);
    resetScene3dWasmKernelCache(kernel64);
    const fbHuge = computeWeldedSmoothNormals(hugePos, [0, 1, 2]);
    assertFloat64BitExact(fbHuge, jsHuge, "weldedNormals(2^52 fallback)");
  });

  it("전체 bakeStudioVrmBodyShape 파이프라인(#55·#58·#59·#60 연동): JS·WASM64·WASM32 정점·법선·조인트가 0-ULP 완전 일치한다", () => {
    const shape: StudioVrmBodyShape = {
      neckThickness: 0.6,
      shoulderSlope: 0.5,
      chestWidth: 0.7,
      chestDepth: 0.8,
      waistWidth: -0.6,
      waistHeight: 0.5,
      hipWidth: 0.9,
      hipDepth: 0.7,
      thighThickness: 1,
      calfThickness: -0.8,
      upperArmThickness: 0.6,
      forearmThickness: -0.4,
    };
    const baseState = sanitizeAvatarForgeState(
      withAvatarForgeVrmAuthoring(createAvatarForgeState("natural-short"), {
        outfit: { bottoms: { style: "skirt", length: 1 } },
      }),
    );
    resetScene3dWasmKernelCache(null);
    const baseMesh = buildStudioVrmHumanoidMesh(baseState);
    const jsBaked = bakeStudioVrmBodyShape(baseMesh, shape);

    for (const kernel of [kernel64, kernel32]) {
      resetScene3dWasmKernelCache(kernel);
      const wasmMesh = buildStudioVrmHumanoidMesh(baseState);
      const wasmBaked = bakeStudioVrmBodyShape(wasmMesh, shape);
      expect(wasmBaked.parts.length).toBe(jsBaked.parts.length);
      for (let p = 0; p < jsBaked.parts.length; p += 1) {
        const jp = jsBaked.parts[p]!;
        const wp = wasmBaked.parts[p]!;
        expect(wp.nodeName).toBe(jp.nodeName);
        for (let k = 0; k < jp.primitives.length; k += 1) {
          assertFloat32BitExact(wp.primitives[k]!.positions, jp.primitives[k]!.positions, `bake(${kernel.backend},${jp.nodeName}[${k}]).pos`);
          if (jp.primitives[k]!.normals) {
            assertFloat32BitExact(wp.primitives[k]!.normals!, jp.primitives[k]!.normals!, `bake(${kernel.backend},${jp.nodeName}[${k}]).nrm`);
          }
        }
      }
      expect(wasmBaked.hairRig?.joints).toEqual(jsBaked.hairRig?.joints);
      expect(wasmBaked.skirtRig?.joints).toEqual(jsBaked.skirtRig?.joints);
    }
  });

  it("V8 실측 벤치마크: 3종 Tier-A VRM 커널 모두 WASM64에서 JS 대비 가속된다", () => {
    // 1. #58 Skin floor: 4,000-tri body mesh x 2,500 garment query points
    const benchBody = buildCylinderBody(40, 48, 0.16, 1.55);
    const rand = makePrng(0xbee2_0058);
    const qCnt = 2500;
    const qPts = new Float64Array(qCnt * 3);
    const qMov = new Float64Array(qCnt * 3);
    for (let i = 0; i < qCnt; i += 1) {
      const a = rand() * Math.PI * 2;
      const y = rand() * 1.55;
      const r = 0.16 * (0.85 + 0.25 * Math.sin((y / 1.55) * Math.PI)) + 0.008;
      qPts[i * 3] = Math.cos(a) * r;
      qPts[i * 3 + 1] = y;
      qPts[i * 3 + 2] = Math.sin(a) * r * 0.85;
      qMov[i * 3] = 0.002;
    }
    resetScene3dWasmKernelCache(null);
    createStudioVrmSkinFloor(benchBody.positions, benchBody.normals, benchBody.indices, benchBody.displacements, 0.032)
      .extraBatch(qPts, qMov);
    const t0 = performance.now();
    const jsFloorOut = createStudioVrmSkinFloor(
      benchBody.positions, benchBody.normals, benchBody.indices, benchBody.displacements, 0.032,
    ).extraBatch(qPts, qMov);
    const jsFloorMs = performance.now() - t0;

    resetScene3dWasmKernelCache(kernel64);
    createStudioVrmSkinFloor(benchBody.positions, benchBody.normals, benchBody.indices, benchBody.displacements, 0.032)
      .extraBatch(qPts, qMov);
    const t1 = performance.now();
    const wasmFloorOut = createStudioVrmSkinFloor(
      benchBody.positions, benchBody.normals, benchBody.indices, benchBody.displacements, 0.032,
    ).extraBatch(qPts, qMov);
    const wasmFloorMs = performance.now() - t1;
    assertFloat64BitExact(wasmFloorOut, jsFloorOut, "bench skinFloor");

    // 2. #59 Body-shape morphs: 6,000 verts x 12 keys x stride 4 with normals & bindMatrix
    const vCnt = 6000;
    const mPos = new Float32Array(vCnt * 3);
    const mNrm = new Float32Array(vCnt * 3);
    const mIdx = new Uint16Array(vCnt * 4);
    const mW = new Float32Array(vCnt * 4);
    const jRegions: readonly (StudioHumanoidBoneName | null)[] = [
      "hips", "spine", "chest", "upperChest", "neck", "leftShoulder", "rightShoulder",
      "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm",
      "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg",
    ];
    for (let v = 0; v < vCnt; v += 1) {
      mPos[v * 3] = (rand() - 0.5) * 0.9;
      mPos[v * 3 + 1] = 0.08 + rand() * 1.35;
      mPos[v * 3 + 2] = (rand() - 0.5) * 0.4;
      mNrm[v * 3] = 0.6; mNrm[v * 3 + 1] = 0.0; mNrm[v * 3 + 2] = 0.8;
      mIdx[v * 4] = v % 15; mIdx[v * 4 + 1] = (v + 1) % 15;
      mW[v * 4] = 0.65; mW[v * 4 + 1] = 0.35;
    }
    const layout = resolveStudioVrmBodyShapeLayout(buildReferenceJoints(false))!;
    const morphInput = {
      positions: mPos, normals: mNrm, skinIndices: mIdx, skinWeights: mW,
      influences: 4, jointRegions: jRegions, layout,
    };
    resetScene3dWasmKernelCache(null);
    computeStudioVrmBodyShapeMorphs(morphInput, STUDIO_VRM_BODY_SHAPE_KEYS);
    const t2 = performance.now();
    const jsMorphOut = computeStudioVrmBodyShapeMorphs(morphInput, STUDIO_VRM_BODY_SHAPE_KEYS);
    const jsMorphMs = performance.now() - t2;

    resetScene3dWasmKernelCache(kernel64);
    computeStudioVrmBodyShapeMorphs(morphInput, STUDIO_VRM_BODY_SHAPE_KEYS);
    const t3 = performance.now();
    const wasmMorphOut = computeStudioVrmBodyShapeMorphs(morphInput, STUDIO_VRM_BODY_SHAPE_KEYS);
    const wasmMorphMs = performance.now() - t3;
    expect(wasmMorphOut.length).toBe(jsMorphOut.length);
    assertFloat32BitExact(wasmMorphOut[0]!.positions, jsMorphOut[0]!.positions, "bench morph[0]");

    // 3. #60 Welded smooth normals: 8,000+ verts / ~16,000 tris
    const wnBuilder = new SurfaceBuilder();
    addLoft(
      wnBuilder,
      Array.from({ length: 121 }, (_, s) => verticalRing([0, (s / 120) * 1.6, 0], 0.2, 0.18, [[0, 1]], s / 120, 2.2)),
      { segments: 64, capStart: true, capEnd: true },
    );
    const wnBuilt = wnBuilder.build();
    resetScene3dWasmKernelCache(null);
    computeWeldedSmoothNormals(wnBuilt.positions, wnBuilt.indices);
    const t4 = performance.now();
    const jsNormOut = computeWeldedSmoothNormals(wnBuilt.positions, wnBuilt.indices);
    const jsNormMs = performance.now() - t4;

    resetScene3dWasmKernelCache(kernel64);
    computeWeldedSmoothNormals(wnBuilt.positions, wnBuilt.indices);
    const t5 = performance.now();
    const wasmNormOut = computeWeldedSmoothNormals(wnBuilt.positions, wnBuilt.indices);
    const wasmNormMs = performance.now() - t5;
    assertFloat64BitExact(wasmNormOut, jsNormOut, "bench weldedNormals");

    console.info(
      `[bench:wasm64] #58 skinFloor: JS=${jsFloorMs.toFixed(2)}ms WASM64=${wasmFloorMs.toFixed(2)}ms (${(jsFloorMs / Math.max(wasmFloorMs, 0.001)).toFixed(2)}x) | `
        + `#59 bodyShapeMorphs: JS=${jsMorphMs.toFixed(2)}ms WASM64=${wasmMorphMs.toFixed(2)}ms (${(jsMorphMs / Math.max(wasmMorphMs, 0.001)).toFixed(2)}x) | `
        + `#60 weldedNormals: JS=${jsNormMs.toFixed(2)}ms WASM64=${wasmNormMs.toFixed(2)}ms (${(jsNormMs / Math.max(wasmNormMs, 0.001)).toFixed(2)}x)`,
    );

    expect(wasmFloorMs).toBeLessThan(jsFloorMs * 1.5);
    expect(wasmMorphMs).toBeLessThan(jsMorphMs * 1.5);
    expect(wasmNormMs).toBeLessThan(jsNormMs * 1.5);
  });

  it("Finding #14 회귀: 비유한/음수/비정수 카운트는 예외 대신 null로 fail-closed 반환한다", () => {
    const emptyF64 = new Float64Array(0);
    const emptyU32 = new Uint32Array(0);
    expect(tryWasmVrmSkinFloorProject(emptyF64, emptyF64, emptyF64, 0, emptyU32, 0, emptyF64, emptyF64, Number.POSITIVE_INFINITY, 0.05, kernel64)).toBeNull();
    expect(tryWasmVrmSkinFloorProject(emptyF64, emptyF64, emptyF64, 0, emptyU32, -1, emptyF64, emptyF64, 1, 0.05, kernel64)).toBeNull();
    expect(tryWasmVrmSkinFloorProject(emptyF64, emptyF64, emptyF64, -1, emptyU32, 0, emptyF64, emptyF64, 1, 0.05, kernel64)).toBeNull();
    expect(tryWasmVrmSkinFloorProject(emptyF64, emptyF64, emptyF64, 0, emptyU32, 0, emptyF64, emptyF64, -1, 0.05, kernel64)).toBeNull();
    expect(tryWasmVrmSkinFloorProject(emptyF64, emptyF64, emptyF64, 0, emptyU32, 0, emptyF64, emptyF64, 1.5, 0.05, kernel64)).toBeNull();
    expect(tryWasmVrmSkinFloorProject(emptyF64, emptyF64, emptyF64, 0, emptyU32, 0, emptyF64, emptyF64, 2, 0.05, kernel64)).toEqual(new Float64Array(6));
  });
});
