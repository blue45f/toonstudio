import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { createStudioBg3dSectionPlane } from "../../contracts/studio-bg3d-section-planes";
import { StudioBg3dSectionGeometryError } from "../../bg3d/studio-bg3d-section-contours";
import {
  buildStudioBg3dSectionSurfaces,
  intersectStudioBg3dSectionSource,
  studioBg3dSectionBasis,
  studioBg3dSectionSourceEpsilon,
} from "../../bg3d/studio-bg3d-section-mesh";
import {
  clipMeshBySectionPlane,
  type Bg3dSectionPlane,
  type SectionableSolidMesh,
} from "../../bg3d/studio-bg3d-section-plane-caps";
import {
  applyStudioSelectiveGaussianBlur,
  type StudioAdvancedBlurRgbaImage,
} from "../../filter/advanced-blur-filter-kernels";
import {
  detectAndGuardGarmentCapsuleClipping,
  type VrmBodyCapsule,
} from "../../vrm/vrm-anatomy-garment-guard";

import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "./scene3d-wasm64-loader";
import {
  SCENE3D_SECTION_PLANE_CLIP_AND_INTERSECT_EXPORT_NAME,
  SCENE3D_SELECTIVE_GAUSSIAN_BLUR_EXPORT_NAME,
  SCENE3D_VRM_GUARD_GARMENT_CAPSULE_CLIPPING_EXPORT_NAME,
  SECTION_FLAG_CLIP_KEPT,
  SECTION_FLAG_COMPUTE_EPSILON,
  SECTION_FLAG_INTERSECT,
  tryWasmSectionPlaneClipAndIntersect,
  tryWasmSelectiveGaussianBilateralRgba,
  tryWasmVrmGuardGarmentCapsuleClipping,
} from "./scene3d-wasm64-guard-section-pbd-blur-ops";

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

function assertFloat32BitExact(actual: Float32Array, expected: Float32Array, label: string): void {
  expect(actual.length, `${label}: length`).toBe(expected.length);
  const a = new Uint32Array(actual.buffer, actual.byteOffset, actual.length);
  const b = new Uint32Array(expected.buffer, expected.byteOffset, expected.length);
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      expect(actual[i], `${label}[${i}] bits 0x${a[i]!.toString(16)} != 0x${b[i]!.toString(16)}`).toBe(expected[i]);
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

function buildBoxSolidMesh(
  minX: number, minY: number, minZ: number,
  maxX: number, maxY: number, maxZ: number,
): SectionableSolidMesh {
  const positions = new Float32Array([
    minX, minY, minZ, maxX, minY, minZ, maxX, maxY, minZ, minX, maxY, minZ,
    minX, minY, maxZ, maxX, minY, maxZ, maxX, maxY, maxZ, minX, maxY, maxZ,
  ]);
  const indices = new Uint32Array([
    0, 2, 1, 0, 3, 2,
    4, 5, 6, 4, 6, 7,
    0, 1, 5, 0, 5, 4,
    2, 3, 7, 2, 7, 6,
    1, 2, 6, 1, 6, 5,
    3, 0, 4, 3, 4, 7,
  ]);
  return { positions, indices };
}

function expandMeshTriangles(mesh: SectionableSolidMesh): Float64Array {
  const tris = new Float64Array(mesh.indices.length * 3);
  for (let i = 0; i < mesh.indices.length; i += 1) {
    const v = mesh.indices[i]! * 3;
    tris[i * 3] = mesh.positions[v]!;
    tris[i * 3 + 1] = mesh.positions[v + 1]!;
    tris[i * 3 + 2] = mesh.positions[v + 2]!;
  }
  return tris;
}

describe("scene3d-wasm64-guard-section-pbd-blur-ops (#61 VRM 캡슐 가드 · #62 단면 평면 · #63 선택적 가우시안)", () => {
  let kernel64: Scene3dWasmKernel;
  let kernel32: Scene3dWasmKernel;

  beforeAll(async () => {
    kernel64 = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels-memory64.wasm"),
      { resolvedUrl: SCENE3D_WASM64_URL, expectMemory64: true },
    );
    kernel32 = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels.wasm"),
      { resolvedUrl: SCENE3D_WASM32_URL, expectMemory64: false },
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
      expect(typeof ex[SCENE3D_VRM_GUARD_GARMENT_CAPSULE_CLIPPING_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_SECTION_PLANE_CLIP_AND_INTERSECT_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_SELECTIVE_GAUSSIAN_BLUR_EXPORT_NAME]).toBe("function");
    }
  });

  it("#61 VRM 의상 캡슐 가드: 7캡슐(4레인+꼬리+무효반경)+중심축퇴화+여분테일에서 JS와 0-ULP 완전 일치한다", () => {
    const rand = makePrng(0x61a1_0001);
    const capsules: VrmBodyCapsule[] = [
      { id: "torso", bone: "spine", start: [0, 0.92, 0], end: [0, 1.38, 0.01], radius: 0.135 },
      { id: "hip", bone: "hips", start: [0, 0.82, -0.01], end: [0, 0.98, 0.01], radius: 0.145 },
      { id: "l-arm", bone: "leftUpperArm", start: [0.16, 1.34, 0], end: [0.34, 1.12, 0.02], radius: 0.055 },
      { id: "r-arm", bone: "rightUpperArm", start: [-0.16, 1.34, 0], end: [-0.34, 1.12, 0.02], radius: 0.055 },
      { id: "l-leg", bone: "leftUpperLeg", start: [0.09, 0.85, 0], end: [0.1, 0.45, 0.01], radius: 0.075 },
      { id: "zero-skip", bone: "chest", start: [0, 1.2, 0], end: [0, 1.3, 0], radius: 0 },
      { id: "r-leg", bone: "rightUpperLeg", start: [-0.09, 0.85, 0], end: [-0.1, 0.45, 0.01], radius: 0.075 },
      { id: "degen-axis", bone: "neck", start: [0, 1.48, 0], end: [0, 1.48, 0], radius: 0.06 },
    ];
    const vertCount = 320;
    // 의도적으로 %3 여분 1원소 포함해 꼬리 보존 검증
    const positions = new Float32Array(vertCount * 3 + 1);
    const normals = new Float32Array(vertCount * 3);
    for (let v = 0; v < vertCount; v += 1) {
      if (v === 0) {
        // 중심축 정확 일치(garmentNormal 폴백 경로)
        positions[0] = 0; positions[1] = 1.15; positions[2] = 0.005;
        normals[0] = 0; normals[1] = 0; normals[2] = 1;
      } else if (v === 1) {
        // 중심축 + 0 법선(수직 폴백 경로)
        positions[3] = 0; positions[4] = 1.48; positions[5] = 0;
        normals[3] = 0; normals[4] = 0; normals[5] = 0;
      } else {
        positions[v * 3] = (rand() - 0.5) * 0.72;
        positions[v * 3 + 1] = 0.4 + rand() * 1.15;
        positions[v * 3 + 2] = (rand() - 0.5) * 0.34;
        normals[v * 3] = rand() - 0.5;
        normals[v * 3 + 1] = rand() - 0.5;
        normals[v * 3 + 2] = rand() - 0.5;
      }
    }
    positions[vertCount * 3] = 42.5;

    resetScene3dWasmKernelCache(null);
    const jsRef = detectAndGuardGarmentCapsuleClipping(positions, capsules, {
      garmentId: "blazer-top",
      pushOutOffsetM: 0.0025,
      maxIterations: 4,
      garmentNormals: normals,
    });
    expect(jsRef.hasClipping).toBe(true);
    expect(jsRef.warnings.length).toBeGreaterThanOrEqual(4);

    for (const [label, kernel] of [["wasm64", kernel64], ["wasm32", kernel32]] as const) {
      resetScene3dWasmKernelCache(kernel);
      const wasmOut = detectAndGuardGarmentCapsuleClipping(positions, capsules, {
        garmentId: "blazer-top",
        pushOutOffsetM: 0.0025,
        maxIterations: 4,
        garmentNormals: normals,
      });
      assertFloat32BitExact(wasmOut.positions, jsRef.positions, `${label} guard positions`);
      expect(wasmOut.penetratedVertexCount, `${label} pen`).toBe(jsRef.penetratedVertexCount);
      expect(wasmOut.pushedVertexCount, `${label} push`).toBe(jsRef.pushedVertexCount);
      expect(wasmOut.remainingPenetrationCount, `${label} rem`).toBe(jsRef.remainingPenetrationCount);
      expect(wasmOut.maxPenetrationDepthM, `${label} maxPen`).toBe(jsRef.maxPenetrationDepthM);
      expect(wasmOut.hasClipping, `${label} hasClipping`).toBe(jsRef.hasClipping);
      expect(wasmOut.warnings, `${label} warnings`).toEqual(jsRef.warnings);
    }

    // 중복 캡슐 ID는 JS 폴백으로 안전 처리되고 결과 일치
    const dupCapsules = [capsules[0]!, { ...capsules[1]!, id: capsules[0]!.id }];
    resetScene3dWasmKernelCache(null);
    const jsDup = detectAndGuardGarmentCapsuleClipping(positions, dupCapsules);
    expect(tryWasmVrmGuardGarmentCapsuleClipping(positions, dupCapsules, 0.002, 3, undefined, kernel64)).toBeNull();
    resetScene3dWasmKernelCache(kernel64);
    expect(detectAndGuardGarmentCapsuleClipping(positions, dupCapsules)).toEqual(jsDup);

    // 비유한·음수·잘못된 반복 횟수 fail-closed
    expect(tryWasmVrmGuardGarmentCapsuleClipping(positions, capsules, -0.001, 3, undefined, kernel64)).toBeNull();
    expect(tryWasmVrmGuardGarmentCapsuleClipping(positions, capsules, 0.002, 0, undefined, kernel64)).toBeNull();
    const badPos = new Float32Array([Number.NaN, 1.0, 0.0]);
    expect(tryWasmVrmGuardGarmentCapsuleClipping(badPos, capsules, 0.002, 3, undefined, kernel64)).toBeNull();
  });

  it("#62 단면 평면 클리핑/교차: epsilon·coplanarSide·다중평면·clipMeshBySectionPlane·오류계약 0-ULP 일치한다", () => {
    const box = buildBoxSolidMesh(-1.2, 0.0, -0.8, 1.5, 2.4, 1.1);
    const boxTris = expandMeshTriangles(box);
    // 공면 모서리 삼각형(coplanarSide = +1/-1 검증용) 추가
    const extraTris = new Float64Array(boxTris.length + 18);
    extraTris.set(boxTris);
    extraTris.set([
      -0.5, 1.0, -0.5, 0.5, 1.0, -0.5, 0.0, 1.5, -0.5,
      -0.5, 1.0, 0.5, 0.5, 1.0, 0.5, 0.0, 0.5, 0.5,
    ], boxTris.length);
    const source = { triangles: extraTris, name: "box-and-coplanar" };
    const planeA = createStudioBg3dSectionPlane("sec-y", "수평 단면", [0, 1.0, 0], [0, -1, 0]);
    const planeB = createStudioBg3dSectionPlane("sec-x", "수직 단면", [0.2, 0, 0], [-0.8, -0.6, 0]);
    const capSpec: Bg3dSectionPlane = {
      id: "cap-1",
      labelKo: "평면 절단",
      enabled: true,
      originWorldM: [0.1, 1.15, 0.0],
      keepNormalWorld: [0.15, -0.95, 0.27],
      capStyle: "architectural-hatch",
      capColorToken: "#d97706",
      hatchSpacingM: 0.25,
      hatchAngleDeg: 45,
    };

    resetScene3dWasmKernelCache(null);
    const jsEps = studioBg3dSectionSourceEpsilon(source);
    const jsBudget = { segments: 0 };
    const jsSegs = intersectStudioBg3dSectionSource(source, planeA, jsEps, jsBudget);
    const jsSurfaces = buildStudioBg3dSectionSurfaces([source], [planeA, planeB]);
    const jsClipOn = clipMeshBySectionPlane(box, capSpec);
    const jsClipOff = clipMeshBySectionPlane(box, { ...capSpec, enabled: false });
    expect(jsSegs.some((s) => s.coplanarSide === 1)).toBe(true);
    expect(jsSegs.some((s) => s.coplanarSide === -1)).toBe(true);
    expect(jsClipOn.capTriangleCount).toBeGreaterThan(0);

    for (const [label, kernel] of [["wasm64", kernel64], ["wasm32", kernel32]] as const) {
      resetScene3dWasmKernelCache(kernel);
      expect(studioBg3dSectionSourceEpsilon(source), `${label} epsilon`).toBe(jsEps);

      const wBudget = { segments: 0 };
      const wSegs = intersectStudioBg3dSectionSource(source, planeA, jsEps, wBudget);
      expect(wBudget.segments, `${label} seg budget`).toBe(jsBudget.segments);
      expect(wSegs.length, `${label} seg len`).toBe(jsSegs.length);
      for (let i = 0; i < jsSegs.length; i += 1) {
        assertFloat64BitExact(wSegs[i]!.a, jsSegs[i]!.a, `${label} seg[${i}].a`);
        assertFloat64BitExact(wSegs[i]!.b, jsSegs[i]!.b, `${label} seg[${i}].b`);
        expect(wSegs[i]!.coplanarSide, `${label} seg[${i}].cop`).toBe(jsSegs[i]!.coplanarSide);
      }

      const wSurfaces = buildStudioBg3dSectionSurfaces([source], [planeA, planeB]);
      expect(wSurfaces.segments, `${label} surfaces segs`).toBe(jsSurfaces.segments);
      expect(wSurfaces.surfaces.length).toBe(jsSurfaces.surfaces.length);
      for (let s = 0; s < jsSurfaces.surfaces.length; s += 1) {
        assertFloat32BitExact(wSurfaces.surfaces[s]!.positions, jsSurfaces.surfaces[s]!.positions, `${label} surf[${s}]`);
        expect(wSurfaces.surfaces[s]!.area, `${label} surf area`).toBe(jsSurfaces.surfaces[s]!.area);
      }

      const wClipOn = clipMeshBySectionPlane(box, capSpec);
      assertFloat32BitExact(wClipOn.keptPositions, jsClipOn.keptPositions, `${label} keptPositions`);
      expect(wClipOn.keptTriangleCount, `${label} keptTri`).toBe(jsClipOn.keptTriangleCount);
      assertFloat32BitExact(wClipOn.capPositions, jsClipOn.capPositions, `${label} capPositions`);
      expect(wClipOn.capAreaM2, `${label} capArea`).toBe(jsClipOn.capAreaM2);
      expect(wClipOn.hatchLines, `${label} hatch`).toEqual(jsClipOn.hatchLines);

      const wClipOff = clipMeshBySectionPlane(box, { ...capSpec, enabled: false });
      assertFloat32BitExact(wClipOff.keptPositions, jsClipOff.keptPositions, `${label} clipOff kept`);

      // 월드 한계 초과 오류 메시지 계약 일치
      const oobSource = { triangles: new Float64Array([0, 0, 0, 10_001, 0, 0, 0, 1, 0]), name: "oob" };
      expect(() => studioBg3dSectionSourceEpsilon(oobSource)).toThrow(StudioBg3dSectionGeometryError);
      expect(() => studioBg3dSectionSourceEpsilon(oobSource)).toThrow("단면 계산 범위");

      // 교차선 12,000 예산 초과 오류 계약 일치
      expect(() => intersectStudioBg3dSectionSource(source, planeA, jsEps, { segments: 12_000 }))
        .toThrow("12,000개");
    }

    // 브리지 직접 오류 반환 확인
    const { u, v } = studioBg3dSectionBasis(planeA.normal);
    expect(tryWasmSectionPlaneClipAndIntersect(
      extraTris, { origin: planeA.origin, normal: planeA.normal, u, v }, 10_000, jsEps,
      SECTION_FLAG_COMPUTE_EPSILON | SECTION_FLAG_INTERSECT | SECTION_FLAG_CLIP_KEPT, 0, kernel64,
    )).toEqual({ status: "segment-limit-error" });
    expect(tryWasmSectionPlaneClipAndIntersect(
      new Float64Array([0, 0, 0, 20_000, 0, 0, 0, 1, 0]), null, 10_000, 0,
      SECTION_FLAG_COMPUTE_EPSILON, 0, kernel64,
    )).toEqual({ status: "world-limit-error" });
  });

  it("#63 선화 보존 선택적 가우시안 양방향 필터: 다중 반경·알파 보존·FNV-1a 영수증까지 JS와 0-ULP 완전 일치한다", () => {
    const rand = makePrng(0x63a1_0001);
    const width = 37;
    const height = 29;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const o = (y * width + x) * 4;
        if (x === 18 || y === 14) {
          // 선명한 먹선 (높은 휘도 대비 + 다양한 알파)
          data[o] = 12;
          data[o + 1] = 10;
          data[o + 2] = 14;
          data[o + 3] = (y * 9) & 0xff;
        } else {
          data[o] = Math.floor(170 + rand() * 55);
          data[o + 1] = Math.floor(140 + rand() * 65);
          data[o + 2] = Math.floor(120 + rand() * 75);
          data[o + 3] = x % 7 === 0 ? 0 : Math.floor(64 + rand() * 192);
        }
      }
    }
    const source: StudioAdvancedBlurRgbaImage = { width, height, data };
    const configs = [
      { radius: 1, spatialSigma: 1.0, edgeThreshold: 20, edgeSoftness: 0 },
      { radius: 2, spatialSigma: 1.8, edgeThreshold: 28, edgeSoftness: 0.45 },
      { radius: 5, spatialSigma: 3.2, edgeThreshold: 36, edgeSoftness: 0.8 },
    ] as const;

    for (const options of configs) {
      resetScene3dWasmKernelCache(null);
      const jsRes = applyStudioSelectiveGaussianBlur({ source, options });
      expect(jsRes.status).toBe("applied");
      if (jsRes.status !== "applied") continue;

      for (const [label, kernel] of [["wasm64", kernel64], ["wasm32", kernel32]] as const) {
        resetScene3dWasmKernelCache(kernel);
        const wRes = applyStudioSelectiveGaussianBlur({ source, options });
        expect(wRes.status, `${label} r=${options.radius}`).toBe("applied");
        if (wRes.status !== "applied") continue;
        expect(Array.from(wRes.image.data), `${label} r=${options.radius} rgba`).toEqual(Array.from(jsRes.image.data));
        expect(wRes.transaction.changedPixelCount, `${label} r=${options.radius} changed`).toBe(jsRes.transaction.changedPixelCount);
        expect(wRes.transaction.changedBounds, `${label} r=${options.radius} bounds`).toEqual(jsRes.transaction.changedBounds);
        expect(wRes.transaction.outputFingerprint, `${label} r=${options.radius} fnv1a`).toBe(jsRes.transaction.outputFingerprint);
        expect(wRes.transaction.operationId, `${label} r=${options.radius} opId`).toBe(jsRes.transaction.operationId);
      }
    }

    // 잘못된 반경·NaN LUT·버퍼 불일치 시 null 폴백
    const okS = new Float32Array(9).fill(1);
    const okR = new Float32Array(256).fill(1);
    const nanR = new Float32Array(256).fill(1);
    nanR[10] = Number.NaN;
    expect(tryWasmSelectiveGaussianBilateralRgba(data, width, height, 0, okS, okR, kernel64)).toBeNull();
    expect(tryWasmSelectiveGaussianBilateralRgba(data, width, height, 11, okS, okR, kernel64)).toBeNull();
    expect(tryWasmSelectiveGaussianBilateralRgba(data, width, height, 1, okS, nanR, kernel64)).toBeNull();
  });

  it("해제된 커널에서는 3종 브리지 모두 null을 반환하고 예외를 전파하지 않는다", async () => {
    const temp = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels.wasm"),
      { resolvedUrl: SCENE3D_WASM32_URL, expectMemory64: false },
    );
    temp.dispose();
    expect(tryWasmVrmGuardGarmentCapsuleClipping(
      new Float32Array([0, 1, 0]),
      [{ id: "c", bone: "hips", start: [0, 0, 0], end: [0, 2, 0], radius: 0.2 }],
      0.002, 3, undefined, temp,
    )).toBeNull();
    expect(tryWasmSectionPlaneClipAndIntersect(
      new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), null, 10_000, 0, SECTION_FLAG_COMPUTE_EPSILON, 0, temp,
    )).toBeNull();
    expect(tryWasmSelectiveGaussianBilateralRgba(
      new Uint8ClampedArray(16), 2, 2, 1, new Float32Array(9).fill(1), new Float32Array(256).fill(1), temp,
    )).toBeNull();
  });

  it("V8 실측 벤치마크: #61 VRM 캡슐 가드 · #62 단면 평면 · #63 선택적 가우시안 모두 WASM64에서 JS 대비 가속된다", () => {
    const rand = makePrng(0x6162_6300);
    // #61: 12,000 정점 × 16 신체 캡슐 (3회 반복)
    const capCount = 16;
    const capsules: VrmBodyCapsule[] = Array.from({ length: capCount }, (_, idx) => ({
      id: `cap-${idx}`,
      bone: idx % 2 === 0 ? "spine" : "hips",
      start: [(idx % 4 - 1.5) * 0.12, 0.4 + Math.floor(idx / 4) * 0.28, -0.02],
      end: [(idx % 4 - 1.5) * 0.12, 0.65 + Math.floor(idx / 4) * 0.28, 0.02],
      radius: 0.065,
    }));
    const vCount = 12_000;
    const garmentPos = new Float32Array(vCount * 3);
    for (let i = 0; i < vCount; i += 1) {
      garmentPos[i * 3] = (rand() - 0.5) * 0.55;
      garmentPos[i * 3 + 1] = 0.35 + rand() * 1.25;
      garmentPos[i * 3 + 2] = (rand() - 0.5) * 0.22;
    }

    // #62: 18,000 삼각형 메시 단면 절단 + 교차선 추출
    const triCount = 18_000;
    const tris = new Float64Array(triCount * 9);
    for (let t = 0; t < triCount; t += 1) {
      const bx = (rand() - 0.5) * 8;
      const by = (rand() - 0.5) * 8;
      const bz = (rand() - 0.5) * 8;
      const o = t * 9;
      tris[o] = bx; tris[o + 1] = by; tris[o + 2] = bz;
      tris[o + 3] = bx + 0.18; tris[o + 4] = by + 0.04; tris[o + 5] = bz + 0.05;
      tris[o + 6] = bx + 0.03; tris[o + 7] = by + 0.22; tris[o + 8] = bz - 0.04;
    }
    const secMesh: SectionableSolidMesh = {
      positions: Float32Array.from(tris),
      indices: Uint32Array.from({ length: triCount * 3 }, (_, i) => i),
    };
    const secSpec: Bg3dSectionPlane = {
      id: "bench-sec",
      labelKo: "벤치 단면",
      enabled: true,
      originWorldM: [0, 0.1, 0],
      keepNormalWorld: [0.2, -0.95, 0.24],
      capStyle: "solid-fill",
      capColorToken: "#d97706",
      hatchSpacingM: 0.25,
      hatchAngleDeg: 45,
    };
    const secPlane = createStudioBg3dSectionPlane("bench-p", "벤치", [0, 0.1, 0], [0.2, -0.95, 0.24]);
    const secSource = { triangles: tris, name: "bench" };

    // #63: 256×256 RGBA 이미지 × radius=5 (11×11 = 121탭/픽셀) 선택적 가우시안 양방향 필터
    const bw = 256;
    const bh = 256;
    const blurData = new Uint8ClampedArray(bw * bh * 4);
    for (let i = 0; i < bw * bh; i += 1) {
      const o = i * 4;
      blurData[o] = (i * 37) & 0xff;
      blurData[o + 1] = (i * 73) & 0xff;
      blurData[o + 2] = (i * 19) & 0xff;
      blurData[o + 3] = 255;
    }
    const blurReq = {
      source: { width: bw, height: bh, data: blurData },
      options: { radius: 5, spatialSigma: 3.0, edgeThreshold: 28, edgeSoftness: 0.5 },
    };

    const bench = (runs: number, fn: () => void): number => {
      fn(); // 워밍업
      const t0 = performance.now();
      for (let r = 0; r < runs; r += 1) fn();
      return (performance.now() - t0) / runs;
    };

    resetScene3dWasmKernelCache(null);
    const guardJsMs = bench(3, () => { detectAndGuardGarmentCapsuleClipping(garmentPos, capsules, { maxIterations: 3 }); });
    const secJsMs = bench(3, () => {
      const eps = studioBg3dSectionSourceEpsilon(secSource);
      intersectStudioBg3dSectionSource(secSource, secPlane, eps, { segments: 0 });
    });
    const blurJsMs = bench(2, () => { applyStudioSelectiveGaussianBlur(blurReq); });

    resetScene3dWasmKernelCache(kernel64);
    const guardW64Ms = bench(3, () => { detectAndGuardGarmentCapsuleClipping(garmentPos, capsules, { maxIterations: 3 }); });
    const secW64Ms = bench(3, () => {
      const eps = studioBg3dSectionSourceEpsilon(secSource);
      intersectStudioBg3dSectionSource(secSource, secPlane, eps, { segments: 0 });
    });
    const blurW64Ms = bench(2, () => { applyStudioSelectiveGaussianBlur(blurReq); });

    resetScene3dWasmKernelCache(kernel32);
    const guardW32Ms = bench(3, () => { detectAndGuardGarmentCapsuleClipping(garmentPos, capsules, { maxIterations: 3 }); });
    const secW32Ms = bench(3, () => {
      const eps = studioBg3dSectionSourceEpsilon(secSource);
      intersectStudioBg3dSectionSource(secSource, secPlane, eps, { segments: 0 });
    });
    const blurW32Ms = bench(2, () => { applyStudioSelectiveGaussianBlur(blurReq); });
    // clipMeshBySectionPlane(융합 플래그 7)도 실측 확인
    const clipW64 = clipMeshBySectionPlane(secMesh, secSpec);
    expect(clipW64.keptTriangleCount).toBeGreaterThan(0);

    console.log(
      `[bench:track2] #61 garmentGuard(12k×16cap): JS=${guardJsMs.toFixed(2)}ms W64=${guardW64Ms.toFixed(2)}ms (${(guardJsMs / guardW64Ms).toFixed(2)}x) W32=${guardW32Ms.toFixed(2)}ms (${(guardJsMs / guardW32Ms).toFixed(2)}x)`
      + ` | #62 sectionPlane(18k tri): JS=${secJsMs.toFixed(2)}ms W64=${secW64Ms.toFixed(2)}ms (${(secJsMs / secW64Ms).toFixed(2)}x) W32=${secW32Ms.toFixed(2)}ms (${(secJsMs / secW32Ms).toFixed(2)}x)`
      + ` | #63 selectiveBlur(256²,r=5): JS=${blurJsMs.toFixed(2)}ms W64=${blurW64Ms.toFixed(2)}ms (${(blurJsMs / blurW64Ms).toFixed(2)}x) W32=${blurW32Ms.toFixed(2)}ms (${(blurJsMs / blurW32Ms).toFixed(2)}x)`,
    );

    expect(guardW64Ms).toBeLessThan(guardJsMs);
    expect(secW64Ms).toBeLessThan(secJsMs);
    expect(blurW64Ms).toBeLessThan(blurJsMs);
  });
});
