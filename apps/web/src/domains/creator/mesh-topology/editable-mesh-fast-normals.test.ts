/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildStudioLift3dDepthField } from "../lift3d/studio-lift3d-depth";
import { extractStudioLift3dMask, resampleStudioLift3dImage } from "../lift3d/studio-lift3d-mask";
import { buildStudioLift3dGeometry } from "../lift3d/studio-lift3d-mesh";
import {
  buildStudioLift3dRenderBuffers,
  computeStudioLift3dNormals,
} from "../lift3d/studio-lift3d-render-buffers";
import { discImage } from "../lift3d/studio-lift3d.test-fixture";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";

import {
  recomputeAreaWeightedNormalsFast,
  recomputeAreaWeightedNormalsTs,
  recomputeAreaWeightedNormalsWithBackend,
  weldQuantizedVerticesFast,
  weldQuantizedVerticesTs,
} from "./editable-mesh-fast-normals";

function readWasm64Bytes(): Uint8Array {
  const wasmPath = path.join(
    path.resolve(process.cwd()),
    "apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm",
  );
  expect(existsSync(wasmPath)).toBe(true);
  const raw = readFileSync(wasmPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function buildGridMesh(cols: number, rows: number): {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
} {
  const vx = cols + 1;
  const vy = rows + 1;
  const positions = new Float32Array(vx * vy * 3);
  for (let y = 0; y < vy; y += 1) {
    for (let x = 0; x < vx; x += 1) {
      const idx = (y * vx + x) * 3;
      const fx = (x / cols) * 4 - 2;
      const fy = (y / rows) * 4 - 2;
      positions[idx] = fx;
      positions[idx + 1] = Math.sin(fx * 1.3) * Math.cos(fy * 1.1) * 0.35;
      positions[idx + 2] = fy;
    }
  }
  const indices = new Uint32Array(cols * rows * 6);
  let cursor = 0;
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const i0 = y * vx + x;
      const i1 = i0 + 1;
      const i2 = i0 + vx;
      const i3 = i2 + 1;
      indices[cursor++] = i0;
      indices[cursor++] = i2;
      indices[cursor++] = i1;
      indices[cursor++] = i1;
      indices[cursor++] = i2;
      indices[cursor++] = i3;
    }
  }
  return { positions, indices };
}

describe("editable-mesh-fast-normals: 면적 가중 법선 및 양자화 정점 용접", () => {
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

  it("면적 가중 평균·고립 정점 폴백·입력 검증에서 WASM64와 TS가 일치한다", () => {
    // 정점 0은 큰 삼각형(면적 8)과 작은 삼각형(면적 0.5)에 동시에 속하고 정점 4는 고립 정점이다.
    const positions = new Float32Array([
      0, 0, 0,
      4, 0, 0,
      0, 4, 0,
      0, 0, 1,
      9, 9, 9,
    ]);
    const indices = new Uint32Array([0, 1, 2, 0, 3, 1]);

    resetScene3dWasmKernelCache(null);
    const tsWithMeta = recomputeAreaWeightedNormalsWithBackend(positions, indices);
    expect(tsWithMeta.backend).toBe("ts-fallback");

    resetScene3dWasmKernelCache(kernel64);
    const wasmWithMeta = recomputeAreaWeightedNormalsWithBackend(positions, indices);
    expect(wasmWithMeta.backend).toBe("wasm64");
    expect(wasmWithMeta.normals.length).toBe(positions.length);

    for (let i = 0; i < positions.length; i += 1) {
      expect(wasmWithMeta.normals[i]).toBeCloseTo(tsWithMeta.normals[i]!, 5);
    }
    // 고립 정점 4는 양 경로 모두 [0, 1, 0] 단위 법선으로 정규화된다.
    expect(Array.from(wasmWithMeta.normals.slice(12, 15))).toEqual([0, 1, 0]);
    expect(Array.from(tsWithMeta.normals.slice(12, 15))).toEqual([0, 1, 0]);

    // 잘못된 버퍼 길이·인덱스 범위는 양 경로 모두 예외를 던진다.
    expect(() => recomputeAreaWeightedNormalsFast(new Float32Array(4), new Uint32Array(0))).toThrow(RangeError);
    expect(() => recomputeAreaWeightedNormalsFast(positions, new Uint32Array([0, 1]))).toThrow(RangeError);
    expect(() => recomputeAreaWeightedNormalsFast(positions, new Uint32Array([0, 1, 9]))).toThrow(RangeError);
    expect(recomputeAreaWeightedNormalsFast(new Float32Array(0), new Uint32Array(0)).length).toBe(0);
  });

  it("양자화 격자 정점 용접에서 WASM64와 TS가 좌표·인덱스·리맵까지 100% 일치한다", () => {
    const positions = new Float32Array([
      0, 0, 0,
      1, 0, 0,
      0, 1, 0,
      0.0002, -0, 0.0001,
      1.0003, 0.0001, -0.0002,
      -2.5, 3.25, -1.75,
      -2.5002, 3.2501, -1.7498,
    ]);
    const indices = new Uint32Array([0, 1, 2, 3, 4, 2, 5, 6, 1]);

    resetScene3dWasmKernelCache(null);
    const tsWelded = weldQuantizedVerticesFast(positions, indices, 1e-3);
    expect(tsWelded.backend).toBe("ts-fallback");

    resetScene3dWasmKernelCache(kernel64);
    const wasmWelded = weldQuantizedVerticesFast(positions, indices, 1e-3);
    expect(wasmWelded.backend).toBe("wasm64");

    expect(wasmWelded.uniqueVertexCount).toBe(4);
    expect(wasmWelded.uniqueVertexCount).toBe(tsWelded.uniqueVertexCount);
    expect(Array.from(wasmWelded.positions)).toEqual(Array.from(tsWelded.positions));
    expect(Array.from(wasmWelded.indices)).toEqual(Array.from(tsWelded.indices));
    expect(Array.from(wasmWelded.remap)).toEqual(Array.from(tsWelded.remap));
    expect(wasmWelded.indices[0]).toBe(wasmWelded.indices[3]);
    expect(wasmWelded.indices[1]).toBe(wasmWelded.indices[4]);
    expect(wasmWelded.remap[5]).toBe(wasmWelded.remap[6]);

    expect(() => weldQuantizedVerticesFast(positions, indices, 0)).toThrow(RangeError);
    expect(() => weldQuantizedVerticesFast(positions, indices, Number.NaN)).toThrow(RangeError);
    expect(() => weldQuantizedVerticesFast(positions, new Uint32Array([99]), 1e-3)).toThrow(RangeError);
  });

  it("Lift3D 렌더 버퍼 법선 경로가 WASM64와 TS 폴백에서 동등한 단위 법선을 생성한다", () => {
    const grid = resampleStudioLift3dImage(discImage(36), 36);
    const mask = extractStudioLift3dMask(grid, { mode: "alpha" });
    const depth = buildStudioLift3dDepthField(mask, grid, { profile: "round", smoothing: 1 });
    const built = buildStudioLift3dGeometry(mask, depth, {
      mode: "inflate",
      depthScale: 0.3,
      targetHeight: 1.7,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    resetScene3dWasmKernelCache(null);
    const tsBuffers = buildStudioLift3dRenderBuffers(built.value);

    resetScene3dWasmKernelCache(kernel64);
    const wasmBuffers = buildStudioLift3dRenderBuffers(built.value);
    const directNormals = computeStudioLift3dNormals(wasmBuffers.positions, wasmBuffers.indices);

    expect(wasmBuffers.normals.length).toBe(tsBuffers.normals.length);
    for (let i = 0; i < wasmBuffers.normals.length; i += 3) {
      expect(Math.hypot(wasmBuffers.normals[i]!, wasmBuffers.normals[i + 1]!, wasmBuffers.normals[i + 2]!)).toBeCloseTo(1, 5);
      expect(wasmBuffers.normals[i]).toBeCloseTo(tsBuffers.normals[i]!, 5);
      expect(wasmBuffers.normals[i + 1]).toBeCloseTo(tsBuffers.normals[i + 1]!, 5);
      expect(wasmBuffers.normals[i + 2]).toBeCloseTo(tsBuffers.normals[i + 2]!, 5);
      expect(directNormals[i]).toBeCloseTo(wasmBuffers.normals[i]!, 6);
    }
  });

  it("대형 그리드 메시(80,000 삼각형)에서 법선 재계산·정점 용접 패리티와 WASM64 vs JS 성능을 계측한다", () => {
    const { positions, indices } = buildGridMesh(200, 200);
    // 일부 중복 정점을 덧붙여 용접 부하도 함께 검증한다.
    const dupCount = 8_000;
    const weldPositions = new Float32Array(positions.length + dupCount * 3);
    weldPositions.set(positions, 0);
    for (let i = 0; i < dupCount; i += 1) {
      const src = (i * 5) % (positions.length / 3);
      weldPositions[positions.length + i * 3] = positions[src * 3]! + 1e-5;
      weldPositions[positions.length + i * 3 + 1] = positions[src * 3 + 1]! - 1e-5;
      weldPositions[positions.length + i * 3 + 2] = positions[src * 3 + 2]! + 1e-5;
    }

    const tNormalsJsStart = performance.now();
    const tsNormals = recomputeAreaWeightedNormalsTs(positions, indices);
    const tNormalsJsMs = performance.now() - tNormalsJsStart;

    const tWeldJsStart = performance.now();
    const tsWeld = weldQuantizedVerticesTs(weldPositions, indices, 1e-3);
    const tWeldJsMs = performance.now() - tWeldJsStart;

    resetScene3dWasmKernelCache(kernel64);
    const tNormalsWasmStart = performance.now();
    const wasmNormals = recomputeAreaWeightedNormalsFast(positions, indices);
    const tNormalsWasmMs = performance.now() - tNormalsWasmStart;

    const tWeldWasmStart = performance.now();
    const wasmWeld = weldQuantizedVerticesFast(weldPositions, indices, 1e-3);
    const tWeldWasmMs = performance.now() - tWeldWasmStart;

    expect(wasmNormals.length).toBe(tsNormals.length);
    for (let i = 0; i < wasmNormals.length; i += 97) {
      expect(wasmNormals[i]).toBeCloseTo(tsNormals[i]!, 5);
    }
    expect(wasmWeld.backend).toBe("wasm64");
    expect(wasmWeld.uniqueVertexCount).toBe(tsWeld.uniqueVertexCount);
    expect(wasmWeld.positions.length).toBe(tsWeld.positions.length);
    expect(Array.from(wasmWeld.remap)).toEqual(Array.from(tsWeld.remap));
    expect(kernel64.getSlabUsedBytes()).toBe(0);

    console.info(
      `[bench][mesh-topology] normals(80k tris): WASM64=${tNormalsWasmMs.toFixed(2)}ms vs JS=${tNormalsJsMs.toFixed(2)}ms | weld(48.4k verts): WASM64=${tWeldWasmMs.toFixed(2)}ms vs JS=${tWeldJsMs.toFixed(2)}ms`,
    );
  });
});
