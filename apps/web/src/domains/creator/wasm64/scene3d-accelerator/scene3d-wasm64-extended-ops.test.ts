/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  extractStudioBg3dLtDepthEdgeChannels,
  extractStudioBg3dLtDepthEdges,
  studioBg3dLtOrthoDepthOffset,
} from "../../bg3d/studio-bg3d-lt-depth-edges";
import { renderStudioBg3dLtLineResponses } from "../../bg3d/studio-bg3d-lt-line-response";
import { hasLtTransparency } from "../../bg3d/studio-bg3d-lt-raster-math";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "../../bg3d/studio-bg3d-scene-document";
import { buildStudioBg3dLtOutlineProximity } from "../../bg3d/studio-bg3d-lt-line-suppression";
import { strokeStudioBg3dLtResponse } from "../../bg3d/studio-bg3d-lt-line-stroke";
import { extractStudioBg3dLtNormalEdges } from "../../bg3d/studio-bg3d-lt-normal-edges";
import { strokeStudioBg3dLtVariableResponse } from "../../bg3d/studio-bg3d-lt-variable-stroke";
import { normalizeStudioBg3dRgbaReadback } from "../../bg3d/studio-bg3d-readback-normalize";
import { analyzeStudioBg3dSkpMesh } from "../../bg3d/studio-bg3d-skp-mesh-analysis";
import {
  mergeStudioBg3dSkpPrimitivesByMaterial,
  type StudioBg3dSkpPrimitive,
} from "../../bg3d/studio-bg3d-skp-mesh-merge";
import { solveHalfAngleTwistSlerp } from "../../character-platform/pose-document/character-pose-rig-kinematics";
import { solveStageFootGroundAndLookAtIk } from "../../character-platform/sculpt-workspace/character-stage-ik-duo-solver";
import {
  applyStudioSculptStroke,
  type StudioSculptBrushKind,
} from "../../hybrid-dcc/studio-hybrid-sculpt-kernel";
import {
  createStudioEditableMeshFromPolygons,
  studioEditableMeshToTriangleSoup,
} from "../../studio-editable-half-edge-mesh";
import {
  buildSculptVertexAdjacency,
  createSculptIcosphere,
} from "../../studio-sculpt-mesh";
import {
  renderFusedLtLineResponsesWasm,
  SCENE3D_EXT_CAP,
  SCENE3D_HYBRID_SCULPT_BRUSH,
  SCENE3D_KERNELS_EXPECTED_EXT_CAPABILITIES,
  tryWasmAnalyzeSkpMeshTopology,
  tryWasmBuildLtOutlineProximity,
  tryWasmBuildSculptCsrAdjacency,
  tryWasmDistributeQuatTwistAndGaze,
  tryWasmExtractLtDepthEdgeChannels,
  tryWasmExtractLtNormalEdges,
  tryWasmHybridSculptDeform,
  tryWasmMergeSkpIndexedPrimitives,
  tryWasmNormalizeWebGpuRgbaReadback,
  tryWasmSolveBatchTwoBoneIk,
  tryWasmStrokeLtLineResponse,
} from "./scene3d-wasm64-extended-ops";
import {
  loadScene3dWasmKernelFromBytes,
  SCENE3D_SYMMETRY_AXIS,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "./scene3d-wasm64-loader";

const PUBLIC_WASM_DIR = path.join(path.resolve(process.cwd()), "apps/web/public/wasm");

function readWasmBinary(fileName: string): Uint8Array {
  const fullPath = path.join(PUBLIC_WASM_DIR, fileName);
  expect(existsSync(fullPath)).toBe(true);
  const raw = readFileSync(fullPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

describe("확장 3D WASM64/WASM32 커널(scene3d-wasm64-extended-ops) 정본 TS 바이트 동등성 검증", () => {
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

  afterAll(() => {
    kernel64.dispose();
    kernel32.dispose();
  });

  it("1. 정본 LT 5종(깊이 3채널·법선 에지·윤곽 근접도·고정/가변 선폭·WebGPU 리드백)이 TS 정본과 100% 바이트 일치한다", () => {
    const w = 16;
    const h = 14;
    const depth = new Float32Array(w * h);
    const normalRgba = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = y * w + x;
        // 좌측 경사면 + 중앙 급격한 차폐 + 우측 굴곡
        depth[idx] = x < 6 ? 0.15 + x * 0.02 : x < 11 ? 0.65 + Math.abs(y - 6) * 0.015 : 0.9;
        const o = idx * 4;
        if (x === 0 && y === 0) {
          normalRgba[o + 3] = 0;
        } else if (y < 7) {
          normalRgba[o] = 128; normalRgba[o + 1] = 128; normalRgba[o + 2] = 255; normalRgba[o + 3] = 255;
        } else {
          normalRgba[o] = 240; normalRgba[o + 1] = 128; normalRgba[o + 2] = 140; normalRgba[o + 3] = 255;
        }
      }
    }

    const orthoProj = { kind: "orthographic" as const, nearMeters: 0.5, farMeters: 50.5 };
    const orthoOffset = studioBg3dLtOrthoDepthOffset(orthoProj);

    const tsDepthPersp = extractStudioBg3dLtDepthEdgeChannels({ width: w, height: h, depth });
    const tsDepthOrtho = extractStudioBg3dLtDepthEdgeChannels({ width: w, height: h, depth, depthProjection: orthoProj });
    const tsDepthCombined = extractStudioBg3dLtDepthEdges({ width: w, height: h, depth, includeCreases: true });
    const tsNormalPersp = extractStudioBg3dLtNormalEdges({ width: w, height: h, normalRgba, depth, creaseAngleDegrees: 35 });
    const tsNormalOrtho = extractStudioBg3dLtNormalEdges({ width: w, height: h, normalRgba, depth, depthProjection: orthoProj, creaseAngleDegrees: 35 });
    const tsProx = buildStudioBg3dLtOutlineProximity(tsDepthPersp.contour, w, h);
    const tsStrokeConst = strokeStudioBg3dLtResponse(tsDepthPersp.contour, w, h, 2.75, { diagonalMidpoints: true });
    const tsStrokeNoMid = strokeStudioBg3dLtResponse(tsDepthPersp.contour, w, h, 0.65, { diagonalMidpoints: false });

    const varWidths = new Float32Array(w * h);
    for (let i = 0; i < varWidths.length; i += 1) varWidths[i] = 0.75 + (i % 5) * 0.6;
    const tsStrokeVar = strokeStudioBg3dLtVariableResponse(
      tsDepthPersp.contour, w, h, (i) => varWidths[i]!, true,
    );

    const webgpuStride = 256;
    const padded = new Uint8Array((h - 1) * webgpuStride + w * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const o = y * webgpuStride + x * 4;
        padded[o] = (x * 13) & 255;
        padded[o + 1] = (y * 17) & 255;
        padded[o + 2] = 99;
        padded[o + 3] = (x + y) % 4 === 0 ? 0 : 255;
      }
    }
    const tsReadback = normalizeStudioBg3dRgbaReadback({ width: w, height: h, rgba: padded, flipY: true });

    for (const kernel of [kernel64, kernel32]) {
      expect(kernel.getRawAccess().extCapabilities).toBe(SCENE3D_KERNELS_EXPECTED_EXT_CAPABILITIES);
      expect(kernel.getRawAccess().extCapabilities & SCENE3D_EXT_CAP.Simd128Accel).toBe(SCENE3D_EXT_CAP.Simd128Accel);

      const wPersp = tryWasmExtractLtDepthEdgeChannels({ width: w, height: h, depth }, kernel)!;
      expect(Array.from(wPersp.contour)).toEqual(Array.from(tsDepthPersp.contour));
      expect(Array.from(wPersp.crease)).toEqual(Array.from(tsDepthPersp.crease));
      expect(Array.from(wPersp.occluded)).toEqual(Array.from(tsDepthPersp.occluded));

      const wOrtho = tryWasmExtractLtDepthEdgeChannels({ width: w, height: h, depth, orthoOffset }, kernel)!;
      expect(Array.from(wOrtho.contour)).toEqual(Array.from(tsDepthOrtho.contour));
      expect(Array.from(wOrtho.crease)).toEqual(Array.from(tsDepthOrtho.crease));
      expect(Array.from(wOrtho.occluded)).toEqual(Array.from(tsDepthOrtho.occluded));

      const wComb = tryWasmExtractLtDepthEdgeChannels(
        { width: w, height: h, depth, includeCreases: true, includeSeparateChannels: false },
        kernel,
      )!;
      expect(Array.from(wComb.contour)).toEqual(Array.from(tsDepthCombined));

      expect(Array.from(tryWasmExtractLtNormalEdges({ width: w, height: h, normalRgba, depth, creaseAngleDegrees: 35 }, kernel)!))
        .toEqual(Array.from(tsNormalPersp));
      expect(Array.from(tryWasmExtractLtNormalEdges({ width: w, height: h, normalRgba, depth, orthoOffset, creaseAngleDegrees: 35 }, kernel)!))
        .toEqual(Array.from(tsNormalOrtho));

      expect(Array.from(tryWasmBuildLtOutlineProximity(tsDepthPersp.contour, w, h, kernel)!))
        .toEqual(Array.from(tsProx));

      expect(Array.from(tryWasmStrokeLtLineResponse({ response: tsDepthPersp.contour, width: w, height: h, widthPx: 2.75, diagonalMidpoints: true }, kernel)!))
        .toEqual(Array.from(tsStrokeConst));
      expect(Array.from(tryWasmStrokeLtLineResponse({ response: tsDepthPersp.contour, width: w, height: h, widthPx: 0.65, diagonalMidpoints: false }, kernel)!))
        .toEqual(Array.from(tsStrokeNoMid));
      expect(Array.from(tryWasmStrokeLtLineResponse({ response: tsDepthPersp.contour, width: w, height: h, widthPx: 1, variableWidths: varWidths, diagonalMidpoints: true }, kernel)!))
        .toEqual(Array.from(tsStrokeVar));

      expect(Array.from(tryWasmNormalizeWebGpuRgbaReadback({ width: w, height: h, rgba: padded, flipY: true }, kernel)!))
        .toEqual(Array.from(tsReadback));
      const zeroed = tryWasmNormalizeWebGpuRgbaReadback({ width: w, height: h, rgba: padded, flipY: true, zeroTransparentRgb: true }, kernel)!;
      for (let i = 0; i < w * h; i += 1) {
        if (zeroed[i * 4 + 3] === 0) {
          expect([zeroed[i * 4], zeroed[i * 4 + 1], zeroed[i * 4 + 2]]).toEqual([0, 0, 0]);
        }
      }
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }
  });

  it("2. OpenSKP 토폴로지 분석 및 프리미티브 병합이 TS 정본과 일치한다", () => {
    const primA: StudioBg3dSkpPrimitive = {
      geomName: "wall_a",
      materialIndex: 0,
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
      uvs: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      indices: new Uint32Array([0, 1, 2, 1, 2, 3]), // edge (1,2) 같은 방향 => conflicting!
    };
    const primB: StudioBg3dSkpPrimitive = {
      geomName: "wall_b",
      materialIndex: 0,
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0.5, 0.5, 0, 2, 2, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
      uvs: new Float32Array([0, 0, 1, 0, 0.5, 0.5, 1, 1]),
      indices: new Uint32Array([0, 1, 2, 3, 3, 3]), // 공면 겹침 + 퇴화 1건
    };

    const tsStats = analyzeStudioBg3dSkpMesh([primA, primB], { orientationTriangleBudget: 1000 });
    const tsMerged = mergeStudioBg3dSkpPrimitivesByMaterial([primA, primB])[0]!;

    for (const kernel of [kernel64, kernel32]) {
      const wTopo = tryWasmAnalyzeSkpMeshTopology({ primitives: [primA, primB], orientationTriangleBudget: 1000 }, kernel)!;
      expect(wTopo.hasNonFinite).toBe(false);
      expect(wTopo.orientationChecked).toBe(true);
      expect(wTopo.vertexCount).toBe(tsStats.vertexCount);
      expect(wTopo.triangleCount).toBe(tsStats.triangleCount);
      expect(wTopo.degenerateTriangles).toBe(tsStats.degenerateTriangles);
      expect(wTopo.sharedEdges).toBe(tsStats.orientation.sharedEdges);
      expect(wTopo.conflictingEdges).toBe(tsStats.orientation.conflictingEdges);
      expect(wTopo.nonManifoldEdges).toBe(tsStats.integrity.nonManifoldEdges);
      expect(wTopo.coplanarZFightingPairs).toBe(tsStats.integrity.coplanarZFightingPairs);
      expect(wTopo.boundsMin).toEqual(tsStats.bounds?.min);
      expect(wTopo.boundsMax).toEqual(tsStats.bounds?.max);

      const nanTopo = tryWasmAnalyzeSkpMeshTopology(
        { positions: new Float32Array([0, Number.NaN, 0]), indices: new Uint32Array(0) },
        kernel,
      )!;
      expect(nanTopo.hasNonFinite).toBe(true);

      const wMerged = tryWasmMergeSkpIndexedPrimitives([primA, primB], kernel)!;
      expect(Array.from(wMerged.positions)).toEqual(Array.from(tsMerged.positions));
      expect(Array.from(wMerged.normals)).toEqual(Array.from(tsMerged.normals));
      expect(Array.from(wMerged.uvs)).toEqual(Array.from(tsMerged.uvs));
      expect(Array.from(wMerged.indices)).toEqual(Array.from(tsMerged.indices));
    }
  });

  it("3. Hybrid 8브러시 스컬프트 및 CSR 인접이 TS 정본과 일치한다", () => {
    const ico = createSculptIcosphere(1, 1.0);
    const tsAdj = buildSculptVertexAdjacency(ico);

    const editable = createStudioEditableMeshFromPolygons(
      Array.from({ length: ico.vertexCount }, (_, i) => ({
        x: ico.positions[i * 3]!,
        y: ico.positions[i * 3 + 1]!,
        z: ico.positions[i * 3 + 2]!,
      })),
      Array.from({ length: ico.triangleCount }, (_, t) => [
        ico.indices[t * 3]!,
        ico.indices[t * 3 + 1]!,
        ico.indices[t * 3 + 2]!,
      ]),
    );
    const baseSoup = studioEditableMeshToTriangleSoup(editable);
    const mask = new Float32Array(baseSoup.positions.length / 3).fill(1);
    mask[0] = 0;

    const brushes: readonly (readonly [StudioSculptBrushKind, number])[] = [
      ["grab", SCENE3D_HYBRID_SCULPT_BRUSH.Grab],
      ["smooth", SCENE3D_HYBRID_SCULPT_BRUSH.Smooth],
      ["inflate", SCENE3D_HYBRID_SCULPT_BRUSH.Inflate],
      ["clay", SCENE3D_HYBRID_SCULPT_BRUSH.Clay],
      ["crease", SCENE3D_HYBRID_SCULPT_BRUSH.Crease],
      ["flatten", SCENE3D_HYBRID_SCULPT_BRUSH.Flatten],
      ["scrape", SCENE3D_HYBRID_SCULPT_BRUSH.Scrape],
      ["snakeHook", SCENE3D_HYBRID_SCULPT_BRUSH.SnakeHook],
    ];

    for (const kernel of [kernel64, kernel32]) {
      const wAdj = tryWasmBuildSculptCsrAdjacency(ico.indices, ico.vertexCount, { dedupSorted: true }, kernel)!;
      expect(Array.from(wAdj.offsets)).toEqual(Array.from(tsAdj.offsets));
      expect(Array.from(wAdj.neighbors)).toEqual(Array.from(tsAdj.neighbors));

      for (const [tsKind, brushCode] of brushes) {
        const tsRes = applyStudioSculptStroke(editable, {
          kind: tsKind,
          center: { x: 0.6, y: 0.4, z: 0.5 },
          radius: 0.9,
          strength: 0.35,
          direction: { x: 0.2, y: 0.8, z: 0.5 },
          symmetry: { x: true },
        }, mask);
        expect(tsRes.ok).toBe(true);
        if (!tsRes.ok) continue;
        const tsOut = studioEditableMeshToTriangleSoup(tsRes.mesh).positions;

        const wasmPos = new Float32Array(baseSoup.positions);
        const hits = tryWasmHybridSculptDeform({
          positions: wasmPos,
          indices: baseSoup.indices,
          mask,
          brushKind: brushCode as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7,
          symmetryMask: SCENE3D_SYMMETRY_AXIS.X,
          center: [0.6, 0.4, 0.5],
          direction: [0.2, 0.8, 0.5],
          radius: 0.9,
          strength: 0.35,
        }, kernel);
        expect(hits).not.toBeNull();
        for (let i = 0; i < wasmPos.length; i += 1) {
          expect(wasmPos[i]).toBeCloseTo(tsOut[i]!, 4);
        }
      }
    }
  });

  it("4. 배치 Two-Bone IK(폴 롤 0/1/2·접지)와 반각 Slerp 트위스트·4분절 시선이 정본과 일치한다", () => {
    const qInput: readonly [number, number, number, number] = [0.2, 0.5, -0.1, 0.84];
    const tsHalf = solveHalfAngleTwistSlerp(qInput);
    const tsLook = solveStageFootGroundAndLookAtIk({
      lookAt: { headWorld: [0, 1.6, 0], targetWorld: [0.7, 1.85, 1.2] },
    });

    for (const kernel of [kernel64, kernel32]) {
      const ik = tryWasmSolveBatchTwoBoneIk([
        { root: [0, 1, 0], pole: [0, 0.5, 1], target: [0, 0.25, 0.15], upperLen: 0.45, lowerLen: 0.45, poleRollMode: 0 },
        { root: [0, 1, 0], pole: [0, 0.5, 1], target: [0, 0.25, 0.15], upperLen: 0.45, lowerLen: 0.45, poleRollMode: 1 },
        { root: [0, 1, 0], pole: [0, 0.5, 1], target: [0, -0.2, 0.15], upperLen: 0.5, lowerLen: 0.5, poleRollMode: 2, floorY: 0, footSoleOffset: 0.08, clampFloor: true },
      ], kernel)!;
      expect(ik.solvedCount).toBe(3);
      expect(ik.limbs[0]!.reachable).toBe(true);
      expect(ik.limbs[2]!.floorClamped).toBe(true);
      expect(ik.limbs[2]!.clampedTargetY).toBeCloseTo(0.08, 4);
      expect(ik.limbs[2]!.end[1]).toBeCloseTo(0.08, 4);
      // 폴 롤 0° vs +90°는 무릎/팔꿈치 중간 관절 위치가 직교 회전해야 한다
      expect(Math.abs(ik.limbs[1]!.mid[0] - ik.limbs[0]!.mid[0])).toBeGreaterThan(0.05);
      for (const limb of ik.limbs) {
        const ul = Math.hypot(...limb.upperQuat);
        const ll = Math.hypot(...limb.lowerQuat);
        expect(ul).toBeCloseTo(1.0, 5);
        expect(ll).toBeCloseTo(1.0, 5);
      }

      const dist = tryWasmDistributeQuatTwistAndGaze({
        twists: [{ quat: qInput, weight: 0.5 }],
        gazes: [{ headWorld: [0, 1.6, 0], targetWorld: [0.7, 1.85, 1.2] }],
      }, kernel)!;
      for (let k = 0; k < 4; k += 1) {
        expect(dist.twistQuats[0]![k]).toBeCloseTo(tsHalf[k]!, 5);
      }
      const g = dist.gazes[0]!;
      expect(g.inComfortCone).toBe(tsLook.lookAt.inComfortCone);
      expect(g.rawYawDeg).toBeCloseTo(tsLook.lookAt.rawYawDeg, 1);
      expect(g.rawPitchDeg).toBeCloseTo(tsLook.lookAt.rawPitchDeg, 1);
      expect(g.boneAnglesDeg.spine[0]).toBeCloseTo(tsLook.lookAt.boneAnglesDeg.spine[0], 1);
      expect(g.boneAnglesDeg.neck[0]).toBeCloseTo(tsLook.lookAt.boneAnglesDeg.neck[0], 1);
      expect(g.boneAnglesDeg.head[0]).toBeCloseTo(tsLook.lookAt.boneAnglesDeg.head[0], 1);
      expect(g.boneAnglesDeg.eyes[0]).toBeCloseTo(tsLook.lookAt.boneAnglesDeg.eyes[0], 1);
    }

    // Fail-closed: 커널 미전달 시 예외 없이 null 반환
    expect(tryWasmBuildLtOutlineProximity(new Uint8Array(4), 2, 2, null)).toBeNull();
    expect(tryWasmSolveBatchTwoBoneIk([{ root: [0, 0, 0], pole: [0, 0, 1], target: [0, -0.5, 0], upperLen: 0.4, lowerLen: 0.4 }], null)).toBeNull();
  });

  it("5. 단일 호출 Zero-Copy 융합 정본 LT 파이프라인(renderFusedLtLineResponsesWasm)이 wasm64/wasm32에서 0/255 일치한다", () => {
    const w = 24;
    const h = 20;
    const px = w * h;
    const rgba = new Uint8ClampedArray(px * 4);
    const luma = new Float32Array(px);
    const depth = new Float32Array(px);
    const normalRgba = new Uint8Array(px * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        const o = i * 4;
        const border = x < 2 || x >= w - 2;
        const g = x < 12 ? 70 + ((x * 7 + y * 5) & 31) : 210 - ((x * 3 + y * 7) & 31);
        rgba[o] = g; rgba[o + 1] = g; rgba[o + 2] = g; rgba[o + 3] = border ? 0 : 255;
        luma[i] = g / 255;
        depth[i] = x < 12 ? 0.25 : 0.82;
        normalRgba[o] = y < 10 ? 128 : 240; normalRgba[o + 1] = 128;
        normalRgba[o + 2] = y < 10 ? 255 : 135; normalRgba[o + 3] = border ? 0 : 255;
      }
    }
    const line = {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
      enabled: true, widthPx: 2.0, strength: 1.0, accuracy: 0.8, scaleAwareAccuracy: true,
      exteriorOutlineStrength: 1.0, depthEnabled: true, depthStrength: 1.0, depthOutlineOnly: false,
      smoothing: 0.5, textureLineEnabled: true, textureLineStrength: 0.75, creaseAngleDegrees: 40,
      hiddenLineRemoval: true, interiorSuppressionEnabled: true, interiorSuppressionStrength: 0.6,
    };
    const masked = hasLtTransparency(rgba);
    const tsRef = renderStudioBg3dLtLineResponses(
      { width: w, height: h, pixelCount: px, rgba, depth, normalRgba },
      luma, line, masked, { preferWasm: false },
    );

    for (const kernel of [kernel64, kernel32]) {
      expect(kernel.getRawAccess().hasFusedLtLineResponses).toBe(true);
      const fused = renderFusedLtLineResponsesWasm({
        width: w, height: h, rgba, luminance: luma, depth, normalRgba, masked,
        widthPx: line.widthPx, strength: line.strength, accuracy: line.accuracy,
        scaleAwareAccuracy: line.scaleAwareAccuracy, exteriorOutlineStrength: line.exteriorOutlineStrength,
        depthEnabled: line.depthEnabled, depthStrength: line.depthStrength, depthOutlineOnly: line.depthOutlineOnly,
        smoothing: line.smoothing, textureLineEnabled: line.textureLineEnabled,
        textureLineStrength: line.textureLineStrength, creaseAngleDegrees: line.creaseAngleDegrees,
        hiddenLineRemoval: line.hiddenLineRemoval, interiorSuppressionEnabled: true,
        interiorSuppressionStrength: 0.6,
      }, kernel);
      expect(fused).not.toBeNull();
      expect(fused!.backend).toBe(kernel.backend);
      expect(Array.from(fused!.main)).toEqual(Array.from(tsRef.main));
      expect(Array.from(fused!.texture!)).toEqual(Array.from(tsRef.texture!));
    }

    expect(renderFusedLtLineResponsesWasm({
      width: w, height: h, rgba, luminance: luma, masked,
      widthPx: 1, strength: 1, accuracy: 0.8, scaleAwareAccuracy: false,
      exteriorOutlineStrength: 1, depthEnabled: false, depthStrength: 1, depthOutlineOnly: false,
      smoothing: 0, textureLineEnabled: false, textureLineStrength: 0, creaseAngleDegrees: 45,
      hiddenLineRemoval: false, interiorSuppressionEnabled: false, interiorSuppressionStrength: 0,
    }, null)).toBeNull();
  });
});
