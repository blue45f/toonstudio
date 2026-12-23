/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM64_URL,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  DEFAULT_GARMENT_CONFORM_OPTIONS,
  applyUnderMeshTrimToIndices,
  conformGarmentVerticesToBodyProfile,
  createAutoUnderMeshTrimMask,
  paintUnderMeshTrimBrush,
  resolveGarmentSkinPushout,
  type ConformMeshData,
} from "./studio-vrm-garment-vertex-conform";

function createSymmetricBodyPatch(): ConformMeshData {
  // 좌(-X)/우(+X) 가슴 피부 패치 (Z = 0, 법선 = +Z)
  return {
    positions: new Float32Array([
      -0.15, 1.25, 0,
      -0.05, 1.25, 0,
      -0.1, 1.35, 0,
      0.15, 1.25, 0,
      0.05, 1.25, 0,
      0.1, 1.35, 0,
    ]),
    normals: new Float32Array([
      0, 0, 1,
      0, 0, 1,
      0, 0, 1,
      0, 0, 1,
      0, 0, 1,
      0, 0, 1,
    ]),
    indices: new Uint16Array([0, 1, 2, 3, 4, 5]),
  };
}

function createLargeSyntheticTorso(bodyCount: number, garmentCount: number): {
  body: ConformMeshData;
  garment: Float32Array;
} {
  const bPos = new Float32Array(bodyCount * 3);
  const bNrm = new Float32Array(bodyCount * 3);
  for (let i = 0; i < bodyCount; i += 1) {
    const t = (i * 0.618_033_988_7) % 1;
    const angle = t * Math.PI * 2;
    const y = 0.5 + (i / bodyCount) * 0.9;
    const r = 0.14;
    bPos[i * 3] = Math.cos(angle) * r;
    bPos[i * 3 + 1] = y;
    bPos[i * 3 + 2] = Math.sin(angle) * r;
    bNrm[i * 3] = Math.cos(angle);
    bNrm[i * 3 + 1] = 0;
    bNrm[i * 3 + 2] = Math.sin(angle);
  }
  const gPos = new Float32Array(garmentCount * 3);
  for (let i = 0; i < garmentCount; i += 1) {
    const t = (i * 0.754_877_666_2) % 1;
    const angle = t * Math.PI * 2;
    const y = 0.52 + (i / garmentCount) * 0.86;
    const r = i % 3 === 0 ? 0.133 : 0.148;
    gPos[i * 3] = Math.cos(angle) * r;
    gPos[i * 3 + 1] = y;
    gPos[i * 3 + 2] = Math.sin(angle) * r;
  }
  return {
    body: { positions: bPos, normals: bNrm, indices: new Uint32Array(0) },
    garment: gPos,
  };
}

describe("studio-vrm-garment-vertex-conform", () => {
  afterEach(() => {
    resetScene3dWasmKernelCache(null);
  });

  it("conforms garment proportions to target body profile and pushes penetrating vertices out", () => {
    const body = createSymmetricBodyPatch();
    const rawGarment = new Float32Array([
      -0.1, 1.3, -0.008, // 피부(-8mm 안쪽) 관통 정점
      0.1, 1.3, 0.015,   // 이미 피부 밖(+15mm) 정상 정점
    ]);

    const conformed = conformGarmentVerticesToBodyProfile(rawGarment, {
      heightScale: 1.0,
      shoulderWidthScale: 1.2,
      chestDepthScale: 1.0,
      waistWidthScale: 1.0,
      hipWidthScale: 1.0,
    });
    expect(Math.abs(conformed[0]!)).toBeGreaterThan(0.1);

    const pushout = resolveGarmentSkinPushout(rawGarment, body, DEFAULT_GARMENT_CONFORM_OPTIONS);
    expect(pushout.initialPenetrationCount).toBe(1);
    expect(pushout.remainingPenetrationCount).toBe(0);
    // 밀려난 정점이 최소 여유 3.5mm(0.0035m) 이상 바깥으로 나와야 한다
    expect(pushout.positions[2]!).toBeGreaterThanOrEqual(0.0034);
    expect(pushout.maxPushoutMm).toBeGreaterThan(10);
  });

  it("supports symmetric X-mirror under-mesh brush trimming and triangle culling", () => {
    const body = createSymmetricBodyPatch();
    const garmentOutside = new Float32Array([-0.1, 1.3, 0.01]);
    const autoMask = createAutoUnderMeshTrimMask(body, garmentOutside, 0.08);
    expect(autoMask.hiddenFlags[0]).toBe(1);
    expect(autoMask.hiddenFlags[3]).toBe(0);

    // 왼쪽(-0.1, 1.3, 0)에만 대칭 브러시를 칠해도 오른쪽(+0.1, 1.3, 0)까지 함께 숨겨져야 한다
    const painted = paintUnderMeshTrimBrush(
      { vertexCount: 6, hiddenFlags: new Uint8Array(6) },
      body.positions,
      [-0.1, 1.29, 0],
      0.1,
      "hide",
      true,
    );
    expect(Array.from(painted.hiddenFlags)).toEqual([1, 1, 1, 1, 1, 1]);

    const trimmedIndices = applyUnderMeshTrimToIndices(body.indices, painted);
    expect(trimmedIndices.length).toBe(0);
  });

  it("large-mesh JS spatial hash fallback (>= 4096 pairs) matches transparent WASM64 acceleration", async () => {
    const { body, garment } = createLargeSyntheticTorso(120, 100);
    resetScene3dWasmKernelCache(null);
    const jsConformed = conformGarmentVerticesToBodyProfile(garment, {
      heightScale: 1.08,
      shoulderWidthScale: 1.16,
      chestDepthScale: 1.05,
      waistWidthScale: 0.92,
      hipWidthScale: 1.12,
    });
    const jsPushout = resolveGarmentSkinPushout(garment, body, DEFAULT_GARMENT_CONFORM_OPTIONS);
    const jsMask = createAutoUnderMeshTrimMask(body, garment, 0.05);
    expect(jsPushout.initialPenetrationCount).toBeGreaterThan(0);

    const wasm64Path = path.join(
      path.resolve(process.cwd()),
      "apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm",
    );
    expect(existsSync(wasm64Path)).toBe(true);
    const raw = readFileSync(wasm64Path);
    const bytes = new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const kernel64 = await loadScene3dWasmKernelFromBytes(bytes, {
      expectMemory64: true,
      resolvedUrl: SCENE3D_WASM64_URL,
      registerReady: true,
    });
    try {
      const wasmConformed = conformGarmentVerticesToBodyProfile(garment, {
        heightScale: 1.08,
        shoulderWidthScale: 1.16,
        chestDepthScale: 1.05,
        waistWidthScale: 0.92,
        hipWidthScale: 1.12,
      });
      const wasmPushout = resolveGarmentSkinPushout(garment, body, DEFAULT_GARMENT_CONFORM_OPTIONS);
      const wasmMask = createAutoUnderMeshTrimMask(body, garment, 0.05);

      for (let i = 0; i < jsConformed.length; i += 1) {
        expect(Math.abs(wasmConformed[i]! - jsConformed[i]!)).toBeLessThanOrEqual(1e-6);
      }
      expect(wasmPushout.initialPenetrationCount).toBe(jsPushout.initialPenetrationCount);
      expect(wasmPushout.remainingPenetrationCount).toBe(jsPushout.remainingPenetrationCount);
      expect(Math.abs(wasmPushout.maxPushoutMm - jsPushout.maxPushoutMm)).toBeLessThanOrEqual(1e-12);
      expect(Array.from(wasmPushout.positions)).toEqual(Array.from(jsPushout.positions));
      expect(Array.from(wasmMask.hiddenFlags)).toEqual(Array.from(jsMask.hiddenFlags));
    } finally {
      kernel64.dispose();
    }
  });
});
