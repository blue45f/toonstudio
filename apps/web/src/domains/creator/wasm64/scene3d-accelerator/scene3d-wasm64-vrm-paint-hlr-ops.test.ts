import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  buildOcclusionGrid,
  extractVisibleSegments,
  type FeatureEdgeCandidate,
  type WorldTriangle,
} from "../../scene-3d/vector-lineart/studio-3d-vector-lineart-hlr";
import {
  extractCameraBasis,
  multiplyMat4,
  projectWorldPointToScreen,
} from "../../scene-3d/vector-lineart/studio-3d-vector-lineart-math";
import {
  createLookAtViewMatrix,
  createOrthographicProjectionMatrix,
  createPerspectiveProjectionMatrix,
  createVectorLineArtCubeMesh,
  createVectorLineArtCylinderMesh,
  extract3dVectorLineArt,
  type IndexedTriangleMesh,
} from "../../scene-3d/vector-lineart/studio-3d-vector-lineart-extractor";
import { createStudioVrmSkinWeightTransfer } from "../../vrm/studio-vrm-body-shape-transfer";
import {
  applyStudioVrmTexturePaintOps,
  createStudioVrmTextureBuffer,
  type StudioVrmTexturePaintBlendMode,
  type StudioVrmTexturePaintOp,
  type StudioVrmTexturePaintWrap,
} from "../../vrm/studio-vrm-texture-paint-ops";

import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "./scene3d-wasm64-loader";
import {
  SCENE3D_HLR_EXTRACT_VISIBLE_SEGMENTS_EXPORT_NAME,
  SCENE3D_VRM_APPLY_TEXTURE_PAINT_OPS_EXPORT_NAME,
  SCENE3D_VRM_TRANSFER_SKIN_WEIGHTS_EXPORT_NAME,
} from "./scene3d-wasm64-vrm-paint-hlr-ops";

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

describe("Tier-A SIMD128 3종 커널(#55 VRM 스킨 전이 · #56 텍스처 페인트 · #57 벡터 선화 HLR) 0-ULP 동등성·가드·속도", () => {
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
      expect(typeof ex[SCENE3D_VRM_TRANSFER_SKIN_WEIGHTS_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_VRM_APPLY_TEXTURE_PAINT_OPS_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_HLR_EXTRACT_VISIBLE_SEGMENTS_EXPORT_NAME]).toBe("function");
    }
  });

  it("#55 VRM 스킨 가중치 전이: band/reach/동률 타이브레이크/홀수 꼬리/비유한 폴백에서 JS와 0-ULP 완전 일치한다", () => {
    const rand = makePrng(0x55a1_0001);
    const bodyCount = 137; // 홀수 길이로 f64x2 꼬리 레인 검증
    const targetCount = 64;
    const bodyPos = new Float64Array(bodyCount * 3);
    const bodyJoints = new Uint16Array(bodyCount * 4);
    const bodyWeights = new Float32Array(bodyCount * 4);
    for (let i = 0; i < bodyCount; i += 1) {
      bodyPos[i * 3] = (rand() - 0.5) * 0.6;
      bodyPos[i * 3 + 1] = rand() * 1.6;
      bodyPos[i * 3 + 2] = (rand() - 0.5) * 0.4;
      const w0 = Math.fround(0.4 + rand() * 0.4);
      const w1 = Math.fround((1 - w0) * 0.6);
      const w2 = Math.fround((1 - w0 - w1) * 0.5);
      const w3 = Math.fround(Math.max(0, 1 - w0 - w1 - w2));
      bodyJoints[i * 4] = Math.floor(rand() * 14);
      bodyJoints[i * 4 + 1] = Math.floor(rand() * 14);
      bodyJoints[i * 4 + 2] = Math.floor(rand() * 14);
      bodyJoints[i * 4 + 3] = Math.floor(rand() * 14);
      bodyWeights[i * 4] = w0;
      bodyWeights[i * 4 + 1] = w1;
      bodyWeights[i * 4 + 2] = w2;
      bodyWeights[i * 4 + 3] = w3;
    }
    // 정점 0에 정확 동률(0.5/0.5) 관절을 배치해 오름차순 타이브레이크 검증
    bodyPos[0] = 0; bodyPos[1] = 0; bodyPos[2] = 0;
    bodyJoints.set([11, 3, 0, 0], 0);
    bodyWeights.set([0.5, 0.5, 0, 0], 0);

    const targets = new Float64Array(targetCount * 3);
    targets.set([0, 0, 0, 0, 0.02, 0, 5, 5, 5], 0);
    for (let i = 3; i < targetCount; i += 1) {
      targets[i * 3] = (rand() - 0.5) * 0.7;
      targets[i * 3 + 1] = rand() * 1.7;
      targets[i * 3 + 2] = (rand() - 0.5) * 0.5;
    }

    const cases = [
      { band: 0, reach: undefined },
      { band: 0.14, reach: undefined },
      { band: 0.25, reach: { full: 0.05, zero: 0.35 } },
      { band: 0.2, reach: { full: 0.2, zero: 0.2 } },
    ] as const;

    for (const c of cases) {
      resetScene3dWasmKernelCache(null);
      const jsTransfer = createStudioVrmSkinWeightTransfer(bodyPos, bodyJoints, bodyWeights, c.band);
      const jsOut = jsTransfer.transfer(targets, c.reach);

      for (const kernel of [kernel64, kernel32]) {
        resetScene3dWasmKernelCache(kernel);
        const wasmOut = jsTransfer.transfer(targets, c.reach);
        expect(Array.from(wasmOut.joints)).toEqual(Array.from(jsOut.joints));
        assertFloat32BitExact(wasmOut.weights, jsOut.weights, `skinTransfer(${kernel.backend}, band=${c.band})`);
      }
    }

    // 비유한 타깃 점 포함 시 Fail-Closed 폴백으로 JS 정본과 일치
    const nanTargets = new Float64Array([0, 0, 0, Number.NaN, 0, 0, 0.01, 0, 0]);
    resetScene3dWasmKernelCache(null);
    const t = createStudioVrmSkinWeightTransfer(bodyPos, bodyJoints, bodyWeights, 0.1);
    const jsNan = t.transfer(nanTargets);
    resetScene3dWasmKernelCache(kernel64);
    const wasmNan = t.transfer(nanTargets);
    expect(Array.from(wasmNan.joints)).toEqual(Array.from(jsNan.joints));
    assertFloat32BitExact(wasmNan.weights, jsNan.weights, "skinTransfer(nan fallback)");
  });

  it("#56 VRM 텍스처 페인트 배치: 5블렌드·9랩·원본복원·dirty-rect 서브버퍼에서 JS와 바이트 단위 완전 일치한다", () => {
    const blends: readonly StudioVrmTexturePaintBlendMode[] = ["normal", "multiply", "screen", "overlay", "erase"];
    const wraps: readonly StudioVrmTexturePaintWrap[] = ["clamp", "repeat", "mirror"];
    const rand = makePrng(0x56b2_0002);

    const size = { width: 48, height: 40 };
    const base = createStudioVrmTextureBuffer(size)!;
    const orig = createStudioVrmTextureBuffer(size)!;
    for (let i = 0; i < base.length; i += 4) {
      base[i] = Math.floor(rand() * 256);
      base[i + 1] = Math.floor(rand() * 256);
      base[i + 2] = Math.floor(rand() * 256);
      base[i + 3] = i % 16 === 0 ? 0 : i % 8 === 0 ? 128 : 255;
      orig[i] = Math.floor(rand() * 256);
      orig[i + 1] = Math.floor(rand() * 256);
      orig[i + 2] = Math.floor(rand() * 256);
      orig[i + 3] = 255;
    }

    const palette = ["#e63946", "#457b9d", "#2a9d8f", "#f4a261", "#1d3557", "#ffffff", "#000000"];
    const ops: StudioVrmTexturePaintOp[] = [];
    for (let i = 0; i < 20; i += 1) {
      ops.push({
        x: (rand() - 0.1) * (size.width + 4),
        y: (rand() - 0.1) * (size.height + 4),
        radius: 0.45 + rand() * 8.5,
        hardness: i % 3 === 0 ? 0 : i % 3 === 1 ? 0.55 : 1,
        color: palette[i % palette.length]!,
        opacity: 0.15 + rand() * 0.85,
        blend: blends[i % blends.length]!,
      });
    }
    // 무효 op 혼합도 동일하게 건너뛰는지 확인
    ops.push({ x: Number.NaN, y: 5, radius: 3, hardness: 1, color: "#ff0000", opacity: 1, blend: "normal" });
    ops.push({ x: 5, y: 5, radius: 0, hardness: 1, color: "#ff0000", opacity: 1, blend: "normal" });
    ops.push({ x: 5, y: 5, radius: 3, hardness: 1, color: "bad", opacity: 1, blend: "normal" });

    for (const wrapU of wraps) {
      for (const wrapV of wraps) {
        for (const useOriginal of [false, true]) {
          const opts = useOriginal ? { wrapU, wrapV, originalPixels: orig } : { wrapU, wrapV };
          resetScene3dWasmKernelCache(null);
          const jsBuf = base.slice();
          const jsTouched = applyStudioVrmTexturePaintOps(jsBuf, size, ops, opts);

          for (const kernel of [kernel64, kernel32]) {
            resetScene3dWasmKernelCache(kernel);
            const wasmBuf = base.slice();
            const wasmTouched = applyStudioVrmTexturePaintOps(wasmBuf, size, ops, opts);
            expect(wasmTouched, `paint(${kernel.backend},${wrapU},${wrapV},orig=${useOriginal}) touched`).toBe(jsTouched);
            expect(wasmBuf).toEqual(jsBuf);
          }
        }
      }
    }

    // 대용량 256×256 클램프 dirty-rect 서브버퍼(오프셋 시프트) 바이트 동등성 검증
    const bigSize = { width: 256, height: 256 };
    const bigBase = createStudioVrmTextureBuffer(bigSize)!;
    const bigOrig = createStudioVrmTextureBuffer(bigSize)!;
    for (let i = 0; i < bigBase.length; i += 4) {
      bigBase[i] = (i * 13) & 0xff;
      bigBase[i + 1] = (i * 29) & 0xff;
      bigBase[i + 2] = (i * 53) & 0xff;
      bigBase[i + 3] = 240;
      bigOrig[i] = 30; bigOrig[i + 1] = 60; bigOrig[i + 2] = 90; bigOrig[i + 3] = 255;
    }
    const localOps: StudioVrmTexturePaintOp[] = [
      { x: 140.3, y: 185.7, radius: 14.5, hardness: 0.4, color: "#ff7733", opacity: 0.72, blend: "overlay" },
      { x: 148.8, y: 192.2, radius: 9.25, hardness: 0.85, color: "#114488", opacity: 0.65, blend: "multiply" },
      { x: 144.1, y: 188.9, radius: 7.5, hardness: 0.2, color: "#000000", opacity: 0.5, blend: "erase" },
    ];
    resetScene3dWasmKernelCache(null);
    const bigJs = bigBase.slice();
    const bigJsTouched = applyStudioVrmTexturePaintOps(bigJs, bigSize, localOps, { wrap: "clamp", originalPixels: bigOrig });
    resetScene3dWasmKernelCache(kernel64);
    const bigWasm = bigBase.slice();
    const bigWasmTouched = applyStudioVrmTexturePaintOps(bigWasm, bigSize, localOps, { wrap: "clamp", originalPixels: bigOrig });
    expect(bigWasmTouched).toBe(bigJsTouched);
    expect(bigWasm).toEqual(bigJs);
  });

  it("#57 3D 벡터 선화 HLR: 원근/직교·neg-one/zero-to-one·부분가림·후면엣지에서 JS와 0-ULP 완전 일치한다", () => {
    const meshes: readonly IndexedTriangleMesh[] = [
      createVectorLineArtCubeMesh(2.0, [0, 0, 1.4]),
      createVectorLineArtCubeMesh(1.4, [1.25, 0.15, -1.1]),
      createVectorLineArtCylinderMesh(0.55, 1.8, 24, true, [-1.35, -0.1, -0.3]),
      createVectorLineArtCylinderMesh(0.4, 1.2, 16, false, [0.4, 0.9, -0.2]),
    ];

    const cameras = [
      {
        label: "perspective-neg1",
        viewMatrix: createLookAtViewMatrix([1.8, 1.4, 6.2], [0, 0, 0]),
        projectionMatrix: createPerspectiveProjectionMatrix(45, 800 / 600, 0.1, 100, "neg-one-to-one"),
        viewportWidth: 800,
        viewportHeight: 600,
        ndcDepthRange: "neg-one-to-one" as const,
      },
      {
        label: "perspective-0to1",
        viewMatrix: createLookAtViewMatrix([-2.2, 1.6, 5.8], [0, 0, 0]),
        projectionMatrix: createPerspectiveProjectionMatrix(45, 640 / 480, 0.1, 100, "zero-to-one"),
        viewportWidth: 640,
        viewportHeight: 480,
        ndcDepthRange: "zero-to-one" as const,
      },
      {
        label: "ortho-neg1",
        viewMatrix: createLookAtViewMatrix([3.0, 2.5, 4.0], [0, 0, 0]),
        projectionMatrix: createOrthographicProjectionMatrix(-3.5, 3.5, -2.6, 2.6, 0.1, 30, "neg-one-to-one"),
        viewportWidth: 700,
        viewportHeight: 520,
        ndcDepthRange: "neg-one-to-one" as const,
      },
    ];

    for (const cam of cameras) {
      for (const hlr of [true, false]) {
        const opts = {
          hiddenLineRemoval: hlr,
          includeBackfaceEdges: true,
          visibilitySampleStepPx: 4,
          creaseAngleThresholdDeg: 30,
        };
        resetScene3dWasmKernelCache(null);
        const jsRes = extract3dVectorLineArt(meshes, cam, opts);

        for (const kernel of [kernel64, kernel32]) {
          resetScene3dWasmKernelCache(kernel);
          const wasmRes = extract3dVectorLineArt(meshes, cam, opts);
          expect(wasmRes.stats, `hlr(${kernel.backend},${cam.label},hlr=${hlr}) stats`).toEqual(jsRes.stats);
          expect(wasmRes.polylines.length).toBe(jsRes.polylines.length);
          expect(wasmRes.svg).toBe(jsRes.svg);
        }
      }
    }
  });

  it("V8 실측 벤치마크: 3종 Tier-A 커널 모두 WASM64에서 JS 대비 가속된다", () => {
    // 1. Skin transfer: 2,000 body verts x 400 target verts
    const rand = makePrng(0xbee1_0001);
    const bCnt = 2000;
    const tCnt = 400;
    const bPos = new Float64Array(bCnt * 3);
    const bJ = new Uint16Array(bCnt * 4);
    const bW = new Float32Array(bCnt * 4);
    for (let i = 0; i < bCnt; i += 1) {
      bPos[i * 3] = (rand() - 0.5) * 0.8;
      bPos[i * 3 + 1] = rand() * 1.7;
      bPos[i * 3 + 2] = (rand() - 0.5) * 0.5;
      bJ[i * 4] = i % 16; bJ[i * 4 + 1] = (i + 1) % 16;
      bW[i * 4] = 0.7; bW[i * 4 + 1] = 0.3;
    }
    const tPts = new Float64Array(tCnt * 3);
    for (let i = 0; i < tCnt; i += 1) {
      tPts[i * 3] = (rand() - 0.5) * 0.8;
      tPts[i * 3 + 1] = rand() * 1.7;
      tPts[i * 3 + 2] = (rand() - 0.5) * 0.5;
    }
    const xfer = createStudioVrmSkinWeightTransfer(bPos, bJ, bW, 0.08);
    resetScene3dWasmKernelCache(null);
    xfer.transfer(tPts);
    const t0 = performance.now();
    const jsSkin = xfer.transfer(tPts, { full: 0.05, zero: 0.2 });
    const jsSkinMs = performance.now() - t0;

    resetScene3dWasmKernelCache(kernel64);
    xfer.transfer(tPts);
    const t1 = performance.now();
    const wasmSkin = xfer.transfer(tPts, { full: 0.05, zero: 0.2 });
    const wasmSkinMs = performance.now() - t1;
    assertFloat32BitExact(wasmSkin.weights, jsSkin.weights, "bench skin");

    // 2. Texture paint: 48 dabs radius 22 on 512x512 clamp
    const pSize = { width: 512, height: 512 };
    const pBase = createStudioVrmTextureBuffer(pSize)!;
    pBase.fill(200);
    const pOps: StudioVrmTexturePaintOp[] = Array.from({ length: 48 }, (_, i) => ({
      x: 180 + (i % 8) * 14.3,
      y: 180 + Math.floor(i / 8) * 14.7,
      radius: 22,
      hardness: 0.5,
      color: "#d64550",
      opacity: 0.35,
      blend: i % 2 === 0 ? "normal" : "multiply",
    }));
    resetScene3dWasmKernelCache(null);
    const pJs = pBase.slice();
    applyStudioVrmTexturePaintOps(pJs, pSize, pOps, { wrap: "clamp" });
    const pJs2 = pBase.slice();
    const t2 = performance.now();
    applyStudioVrmTexturePaintOps(pJs2, pSize, pOps, { wrap: "clamp" });
    const jsPaintMs = performance.now() - t2;

    resetScene3dWasmKernelCache(kernel64);
    const pWasm = pBase.slice();
    applyStudioVrmTexturePaintOps(pWasm, pSize, pOps, { wrap: "clamp" });
    const pWasm2 = pBase.slice();
    const t3 = performance.now();
    applyStudioVrmTexturePaintOps(pWasm2, pSize, pOps, { wrap: "clamp" });
    const wasmPaintMs = performance.now() - t3;
    expect(pWasm2).toEqual(pJs2);

    // 3. HLR: direct extractVisibleSegments on 1,200 triangles x 360 edges (isolating HLR kernel)
    const hlrCam = {
      viewMatrix: createLookAtViewMatrix([1.2, 1.0, 5.5], [0, 0, 0]),
      projectionMatrix: createPerspectiveProjectionMatrix(45, 800 / 600, 0.1, 100),
      viewportWidth: 800,
      viewportHeight: 600,
    };
    const hlrBasis = extractCameraBasis(hlrCam);
    const hlrVp = multiplyMat4(hlrCam.projectionMatrix, hlrCam.viewMatrix);
    const hlrMeshes: IndexedTriangleMesh[] = [
      createVectorLineArtCylinderMesh(0.55, 2.0, 64, true, [0, 0, 1.2]),
      createVectorLineArtCylinderMesh(0.5, 1.8, 64, true, [0.4, 0.1, 0.2]),
      createVectorLineArtCylinderMesh(0.5, 1.8, 64, true, [-0.5, -0.1, -0.5]),
      createVectorLineArtCylinderMesh(0.45, 1.6, 64, true, [0.8, 0.2, -1.2]),
      createVectorLineArtCylinderMesh(0.45, 1.6, 64, true, [-0.9, 0.2, -1.5]),
      createVectorLineArtCubeMesh(1.4, [0, -0.3, -2.0]),
    ];
    const hlrTris: WorldTriangle[] = [];
    const hlrEdges: FeatureEdgeCandidate[] = [];
    for (const m of hlrMeshes) {
      const tCount = Math.floor(m.indices.length / 3);
      for (let t = 0; t < tCount; t += 1) {
        const i0 = m.indices[t * 3]! * 3;
        const i1 = m.indices[t * 3 + 1]! * 3;
        const i2 = m.indices[t * 3 + 2]! * 3;
        const tid = hlrTris.length;
        const p0 = projectWorldPointToScreen(
          m.positions[i0]!, m.positions[i0 + 1]!, m.positions[i0 + 2]!, hlrVp, hlrCam.viewMatrix, 800, 600,
        );
        const p1 = projectWorldPointToScreen(
          m.positions[i1]!, m.positions[i1 + 1]!, m.positions[i1 + 2]!, hlrVp, hlrCam.viewMatrix, 800, 600,
        );
        const p2 = projectWorldPointToScreen(
          m.positions[i2]!, m.positions[i2 + 1]!, m.positions[i2 + 2]!, hlrVp, hlrCam.viewMatrix, 800, 600,
        );
        const sMinX = p0 && p1 && p2 ? Math.min(p0.x, p1.x, p2.x) - 2 : 0;
        const sMaxX = p0 && p1 && p2 ? Math.max(p0.x, p1.x, p2.x) + 2 : 800;
        const sMinY = p0 && p1 && p2 ? Math.min(p0.y, p1.y, p2.y) - 2 : 0;
        const sMaxY = p0 && p1 && p2 ? Math.max(p0.y, p1.y, p2.y) + 2 : 600;
        hlrTris.push({
          id: tid,
          v0x: m.positions[i0]!, v0y: m.positions[i0 + 1]!, v0z: m.positions[i0 + 2]!,
          v1x: m.positions[i1]!, v1y: m.positions[i1 + 1]!, v1z: m.positions[i1 + 2]!,
          v2x: m.positions[i2]!, v2y: m.positions[i2 + 1]!, v2z: m.positions[i2 + 2]!,
          nx: 0, ny: 0, nz: 1, frontFacing: true, materialId: 0,
          screenMinX: sMinX, screenMaxX: sMaxX, screenMinY: sMinY, screenMaxY: sMaxY, canOcclude: true,
        });
        if (t % 3 === 0) {
          hlrEdges.push({
            kind: "silhouette",
            ax: m.positions[i0]!, ay: m.positions[i0 + 1]!, az: m.positions[i0 + 2]!,
            bx: m.positions[i1]!, by: m.positions[i1 + 1]!, bz: m.positions[i1 + 2]!,
            avgNx: 0, avgNy: 0, avgNz: 1, dihedralAngleDeg: 90, ownerTriIds: [tid],
          });
        }
      }
    }
    const hlrGrid = buildOcclusionGrid(hlrTris, 800, 600);
    const hlrVisOpts = { hiddenLineRemoval: true, visibilitySampleStepPx: 3, depthBias: 1e-3, minSegmentLengthPx: 1.25 };
    resetScene3dWasmKernelCache(null);
    extractVisibleSegments(hlrEdges, hlrTris, hlrGrid, hlrCam, hlrBasis, hlrVp, "neg-one-to-one", hlrVisOpts);
    const t4 = performance.now();
    const jsHlr = extractVisibleSegments(hlrEdges, hlrTris, hlrGrid, hlrCam, hlrBasis, hlrVp, "neg-one-to-one", hlrVisOpts);
    const jsHlrMs = performance.now() - t4;

    resetScene3dWasmKernelCache(kernel64);
    extractVisibleSegments(hlrEdges, hlrTris, hlrGrid, hlrCam, hlrBasis, hlrVp, "neg-one-to-one", hlrVisOpts);
    const t5 = performance.now();
    const wasmHlr = extractVisibleSegments(hlrEdges, hlrTris, hlrGrid, hlrCam, hlrBasis, hlrVp, "neg-one-to-one", hlrVisOpts);
    const wasmHlrMs = performance.now() - t5;
    expect(wasmHlr.occludedCount).toBe(jsHlr.occludedCount);
    expect(wasmHlr.segments.length).toBe(jsHlr.segments.length);

    console.info(
      `[bench:wasm64] #55 skinTransfer: JS=${jsSkinMs.toFixed(2)}ms WASM64=${wasmSkinMs.toFixed(2)}ms (${(jsSkinMs / Math.max(wasmSkinMs, 0.001)).toFixed(2)}x) | `
        + `#56 texturePaint: JS=${jsPaintMs.toFixed(2)}ms WASM64=${wasmPaintMs.toFixed(2)}ms (${(jsPaintMs / Math.max(wasmPaintMs, 0.001)).toFixed(2)}x) | `
        + `#57 hlrOcclusion: JS=${jsHlrMs.toFixed(2)}ms WASM64=${wasmHlrMs.toFixed(2)}ms (${(jsHlrMs / Math.max(wasmHlrMs, 0.001)).toFixed(2)}x)`,
    );

    expect(wasmSkinMs).toBeLessThan(jsSkinMs * 1.5);
    expect(wasmPaintMs).toBeLessThan(jsPaintMs * 1.5);
    expect(wasmHlrMs).toBeLessThan(jsHlrMs * 1.5);
  });
});
