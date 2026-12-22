/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_AVATAR_FORGE_STATE } from "../../vrm/studio-vrm-avatar-forge";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_SYMMETRY_AXIS,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../../wasm64/scene3d-accelerator/scene3d-wasm64-loader";

import {
  deriveCharacterSculptMeshStrokesFromPlan,
  executeCharacterSculptMeshDeformPlan,
  planCharacterSlotApply,
} from "./character-sculpt-apply-plan";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { findCharacterSlotEntry } from "./character-sculpt-catalog";
import type { CharacterCapabilityProfile, CharacterHostSnapshot } from "./character-sculpt-contract";
import {
  buildCharacterSculptCsrAdjacency,
  CHARACTER_SCULPT_BRUSH_MODES,
  deformCharacterSculptMeshFast,
  deformCharacterSculptMeshTs,
  resolveCharacterSculptSymmetryMask,
  type CharacterSculptBrushMode,
} from "./character-sculpt-wasm-deform";

function readWasm64Bytes(): Uint8Array {
  const wasmPath = path.join(
    path.resolve(process.cwd()),
    "apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm",
  );
  expect(existsSync(wasmPath)).toBe(true);
  const raw = readFileSync(wasmPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function buildHeadSphereMesh(rings = 16, segments = 24): {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
} {
  const vertexCount = rings * segments;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const centerY = 1.5;
  const radius = 0.14;
  for (let r = 0; r < rings; r += 1) {
    const phi = ((r + 0.5) / rings) * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    for (let s = 0; s < segments; s += 1) {
      const theta = (s / segments) * Math.PI * 2;
      const nx = sinPhi * Math.cos(theta);
      const ny = cosPhi;
      const nz = sinPhi * Math.sin(theta);
      const base = (r * segments + s) * 3;
      normals[base] = nx;
      normals[base + 1] = ny;
      normals[base + 2] = nz;
      positions[base] = nx * radius;
      positions[base + 1] = centerY + ny * radius;
      positions[base + 2] = nz * radius;
    }
  }
  const indices = new Uint32Array((rings - 1) * segments * 6);
  let cursor = 0;
  for (let r = 0; r < rings - 1; r += 1) {
    for (let s = 0; s < segments; s += 1) {
      const nextS = (s + 1) % segments;
      const a = r * segments + s;
      const b = r * segments + nextS;
      const c = (r + 1) * segments + s;
      const d = (r + 1) * segments + nextS;
      indices[cursor++] = a;
      indices[cursor++] = c;
      indices[cursor++] = b;
      indices[cursor++] = b;
      indices[cursor++] = c;
      indices[cursor++] = d;
    }
  }
  return { positions, normals, indices };
}

const FULL_PROFILE: CharacterCapabilityProfile = {
  ...EMPTY_CHARACTER_CAPABILITY_PROFILE,
  status: "ready",
  modelId: "sample-head",
  modelName: "샘플 캐릭터",
  humanoid: true,
  propsReady: true,
  wardrobeMetricsReady: true,
  irisTintable: true,
  originalHairMeshCount: 1,
  expressions: ["happy", "aa"],
  semanticMorphs: {
    eyeSize: "adaptive-mesh",
    eyeSpacing: "adaptive-mesh",
    eyeTilt: "adaptive-mesh",
    irisSize: "native-morph",
    noseHeight: "adaptive-mesh",
    noseWidth: "adaptive-mesh",
    mouthWidth: "adaptive-mesh",
    lipFullness: "adaptive-mesh",
    earSize: "adaptive-mesh",
  },
};

const BASE_SNAPSHOT: CharacterHostSnapshot = {
  forgeFace: { ...DEFAULT_AVATAR_FORGE_STATE.face },
  semanticMorphs: {},
  hairStyle: "none",
  hairBangStyle: "full",
  hairReplaceOriginal: false,
  hairBaseColor: "#352a28",
  hairTipColor: "#6b5148",
  proportionPresetId: null,
  bodyPresetId: "balanced",
  wardrobe: {},
  propIds: [],
  activePoseId: null,
  activeExpressionId: "neutral",
  expressionWeights: {},
  customColors: {},
  irisColor: null,
  handSide: "both",
  lastHandPoseType: null,
};

describe("character-sculpt-wasm-deform: 5종 대칭 스컬프트 WASM64 가속 및 apply-plan 연동", () => {
  let kernel64: Scene3dWasmKernel;

  beforeAll(async () => {
    kernel64 = await loadScene3dWasmKernelFromBytes(readWasm64Bytes(), {
      expectMemory64: true,
      resolvedUrl: SCENE3D_WASM64_URL,
      registerReady: false,
    });
  });

  afterEach(() => {
    resetScene3dWasmKernelCache(null);
  });

  afterAll(() => {
    resetScene3dWasmKernelCache(null);
    kernel64.dispose();
  });

  it("5모드(grab/inflate/flatten/pinch/smooth) 전 조합에서 WASM64와 TS 폴백이 100% 동등하다", () => {
    const base = buildHeadSphereMesh(14, 20);
    const { csrOffsets, csrNeighbors } = buildCharacterSculptCsrAdjacency(
      base.positions.length / 3,
      base.indices,
    );

    const symmetryCases = [
      { x: false, y: false, z: false },
      { x: true },
      { y: true },
      { z: true },
      { x: true, y: true, z: true },
    ] as const;

    for (const mode of CHARACTER_SCULPT_BRUSH_MODES) {
      for (const symmetry of symmetryCases) {
        const tsPos = base.positions.slice();
        const wasmPos = base.positions.slice();
        const common = {
          mode: mode as CharacterSculptBrushMode,
          normals: mode === "inflate" ? base.normals : undefined,
          csrOffsets: mode === "smooth" ? csrOffsets : undefined,
          csrNeighbors: mode === "smooth" ? csrNeighbors : undefined,
          symmetry,
          center: [0.07, 1.52, 0.09] as const,
          delta: [0.025, -0.015, 0.02] as const,
          brushNormal: [0.4, 0.2, 0.85] as const,
          radius: 0.095,
          strength: 0.45,
        };

        resetScene3dWasmKernelCache(null);
        const tsRes = deformCharacterSculptMeshFast({ ...common, positions: tsPos });
        expect(tsRes.backend).toBe("ts-fallback");
        expect(tsRes.symmetryMask).toBe(resolveCharacterSculptSymmetryMask(symmetry));

        resetScene3dWasmKernelCache(kernel64);
        const wasmRes = deformCharacterSculptMeshFast({ ...common, positions: wasmPos });
        expect(wasmRes.backend).toBe("wasm64");
        expect(wasmRes.modifiedHits).toBe(tsRes.modifiedHits);
        expect(wasmRes.modifiedHits).toBeGreaterThan(0);

        for (let i = 0; i < wasmPos.length; i += 1) {
          expect(wasmPos[i]).toBeCloseTo(tsPos[i]!, 5);
        }
      }
    }

    // CSR 없는 smooth 폴백 경로 + 중앙 평면 중복 패스 제거도 패리티 검증.
    const noCsrTs = base.positions.slice();
    const noCsrWasm = base.positions.slice();
    const centerStroke = {
      mode: "smooth" as const,
      symmetry: SCENE3D_SYMMETRY_AXIS.X,
      center: [0, 1.5, 0.14] as const,
      brushNormal: [0, 0, 1] as const,
      radius: 0.08,
      strength: 0.5,
    };
    resetScene3dWasmKernelCache(null);
    const tsCenter = deformCharacterSculptMeshFast({ ...centerStroke, positions: noCsrTs });
    resetScene3dWasmKernelCache(kernel64);
    const wasmCenter = deformCharacterSculptMeshFast({ ...centerStroke, positions: noCsrWasm });
    expect(wasmCenter.modifiedHits).toBe(tsCenter.modifiedHits);
    for (let i = 0; i < noCsrWasm.length; i += 1) {
      expect(noCsrWasm[i]).toBeCloseTo(noCsrTs[i]!, 5);
    }
    expect(kernel64.getSlabUsedBytes()).toBe(0);
  });

  it("character-sculpt-apply-plan의 얼굴형·눈·코·입·귀 계획이 WASM64와 TS에서 동일하게 메시를 변형한다", () => {
    const base = buildHeadSphereMesh(18, 28);
    const csr = buildCharacterSculptCsrAdjacency(base.positions.length / 3, base.indices);

    for (const entryId of ["face-shape:oval", "eyes:cat", "nose:high", "mouth:natural-smile", "ears:large"] as const) {
      const entry = findCharacterSlotEntry(entryId);
      expect(entry).toBeDefined();
      const applyPlan = planCharacterSlotApply(entry!, FULL_PROFILE, {
        snapshot: BASE_SNAPSHOT,
        handSide: "both",
      });
      const strokes = deriveCharacterSculptMeshStrokesFromPlan(applyPlan);
      expect(strokes.length).toBeGreaterThan(0);

      const tsPositions = base.positions.slice();
      resetScene3dWasmKernelCache(null);
      const tsExec = executeCharacterSculptMeshDeformPlan(applyPlan, {
        positions: tsPositions,
        normals: base.normals,
        csrOffsets: csr.csrOffsets,
        csrNeighbors: csr.csrNeighbors,
      });
      expect(tsExec.usedWasm).toBe(false);
      expect(tsExec.backend).toBe("ts-fallback");
      expect(tsExec.appliedStrokeCount).toBe(strokes.length);
      expect(tsExec.totalModifiedHits).toBeGreaterThan(0);

      const wasmPositions = base.positions.slice();
      resetScene3dWasmKernelCache(kernel64);
      const wasmExec = executeCharacterSculptMeshDeformPlan(applyPlan, {
        positions: wasmPositions,
        normals: base.normals,
        csrOffsets: csr.csrOffsets,
        csrNeighbors: csr.csrNeighbors,
      });
      expect(wasmExec.usedWasm).toBe(true);
      expect(wasmExec.backend).toBe("wasm64");
      expect(wasmExec.totalModifiedHits).toBe(tsExec.totalModifiedHits);

      for (let i = 0; i < wasmPositions.length; i += 1) {
        expect(wasmPositions[i]).toBeCloseTo(tsPositions[i]!, 5);
      }
    }

    // 사용 불가 계획은 noop으로 정점을 건드리지 않는다.
    const unavailableEntry = findCharacterSlotEntry("eyes:cat")!;
    const unavailablePlan = planCharacterSlotApply(unavailableEntry, EMPTY_CHARACTER_CAPABILITY_PROFILE, {
      snapshot: BASE_SNAPSHOT,
      handSide: "both",
    });
    const frozenPositions = base.positions.slice();
    const noopResult = executeCharacterSculptMeshDeformPlan(unavailablePlan, { positions: frozenPositions });
    expect(noopResult.backend).toBe("noop");
    expect(noopResult.appliedStrokeCount).toBe(0);
    expect(Array.from(frozenPositions)).toEqual(Array.from(base.positions));
  });

  it("50,000 정점 대칭 조형 다중 패스에서 WASM64 vs JS 처리 시간을 비교 계측한다", () => {
    const base = buildHeadSphereMesh(200, 250);
    expect(base.positions.length / 3).toBe(50_000);
    const stroke = {
      mode: "inflate" as const,
      normals: base.normals,
      symmetry: { x: true },
      center: [0.06, 1.5, 0.08] as const,
      brushNormal: [0.4, 0, 0.9] as const,
      radius: 0.12,
      strength: 0.015,
    };

    const tsPos = base.positions.slice();
    const tJsStart = performance.now();
    let tsHits = 0;
    for (let iter = 0; iter < 10; iter += 1) {
      tsHits += deformCharacterSculptMeshTs({ ...stroke, positions: tsPos }).modifiedHits;
    }
    const tJsMs = performance.now() - tJsStart;

    resetScene3dWasmKernelCache(kernel64);
    const wasmPos = base.positions.slice();
    const tWasmStart = performance.now();
    let wasmHits = 0;
    for (let iter = 0; iter < 10; iter += 1) {
      wasmHits += deformCharacterSculptMeshFast({ ...stroke, positions: wasmPos }).modifiedHits;
    }
    const tWasmMs = performance.now() - tWasmStart;

    expect(wasmHits).toBe(tsHits);
    for (let i = 0; i < wasmPos.length; i += 101) {
      expect(wasmPos[i]).toBeCloseTo(tsPos[i]!, 4);
    }
    expect(kernel64.getSlabUsedBytes()).toBe(0);

    console.info(
      `[bench][sculpt-deform] 50k verts × 10 X-symmetry inflate passes: WASM64=${tWasmMs.toFixed(2)}ms vs JS=${tJsMs.toFixed(2)}ms (hits=${wasmHits})`,
    );
  });
});
