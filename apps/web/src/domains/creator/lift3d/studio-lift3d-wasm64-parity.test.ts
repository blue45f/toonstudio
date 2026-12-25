/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { hashStudioEditableMesh } from "../studio-editable-half-edge-mesh";
import {
  SCENE3D_LIFT3D_COUNT_CARD_DEPTH_GAPS_EXPORT_NAME,
  SCENE3D_LIFT3D_NORMALIZE_POSITIONS_EXPORT_NAME,
  tryWasmCountLift3dCardDepthGaps,
  tryWasmNormalizeLift3dPositions,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-bvh-lt-ops";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import type { StudioLift3dVec3 } from "./studio-lift3d-contract";
import { buildStudioLift3dDepthField, studioLift3dBandBuckets } from "./studio-lift3d-depth";
import { extractStudioLift3dMask, resampleStudioLift3dImage } from "./studio-lift3d-mask";
import { buildStudioLift3dGeometry, partitionStudioLift3dBandFaces } from "./studio-lift3d-mesh";
import {
  countStudioLift3dCardDepthGaps,
  normalizeStudioLift3dPositions,
} from "./studio-lift3d-mesh-gap-audit";
import { discImage, verticalGradientImage } from "./studio-lift3d.test-fixture";

const PUBLIC_WASM_DIR = path.join(path.resolve(process.cwd()), "apps/web/public/wasm");

function readWasmBinary(fileName: string): Uint8Array {
  const fullPath = path.join(PUBLIC_WASM_DIR, fileName);
  expect(existsSync(fullPath)).toBe(true);
  const raw = readFileSync(fullPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function f64Bits(value: number): bigint {
  const buf = new ArrayBuffer(8);
  new Float64Array(buf)[0] = value;
  return new BigUint64Array(buf)[0]!;
}

function normalizePositionsJsReference(
  flat: Float64Array,
  targetHeight: number,
): { readonly positions: Float64Array; readonly bounds: Float64Array } {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < flat.length; i += 3) {
    const x = flat[i]!;
    const y = flat[i + 1]!;
    const z = flat[i + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const extentY = maxY - minY;
  const scale = extentY > 1e-9 ? targetHeight / extentY : 1;
  const offsetX = (minX + maxX) / 2;
  const offsetZ = (minZ + maxZ) / 2;
  const out = new Float64Array(flat.length);
  for (let i = 0; i < flat.length; i += 3) {
    out[i] = (flat[i]! - offsetX) * scale;
    out[i + 1] = (flat[i + 1]! - minY) * scale;
    out[i + 2] = (flat[i + 2]! - offsetZ) * scale;
  }
  const bounds = Float64Array.from([
    (minX - offsetX) * scale,
    0,
    (minZ - offsetZ) * scale,
    (maxX - offsetX) * scale,
    extentY * scale,
    (maxZ - offsetZ) * scale,
  ]);
  return { positions: out, bounds };
}

describe("Lift3D 시차 카드 깊이 틈(#53)·정점 정규화(#54) WASM64/WASM32 0-ULP 동등성", () => {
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

  it("실물 wasm64/wasm32 바이너리가 60개 export와 신규 Lift3D 2종 심볼을 노출한다", () => {
    for (const kernel of [kernel64, kernel32]) {
      const ex = kernel.getRawAccess().exports;
      expect(Object.keys(ex).length).toBe(60);
      expect(typeof ex[SCENE3D_LIFT3D_COUNT_CARD_DEPTH_GAPS_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_LIFT3D_NORMALIZE_POSITIONS_EXPORT_NAME]).toBe("function");
    }
  });

  it("countStudioLift3dCardDepthGaps: SIMD128 경계 폭·다중 카드·겹침·빈 카드에서 JS와 정확히 일치한다", () => {
    const cases: Array<{ readonly width: number; readonly height: number; readonly cards: readonly Uint8Array[] }> = [
      { width: 4, height: 3, cards: [] },
      { width: 5, height: 5, cards: [new Uint8Array(25).fill(1)] },
      { width: 2, height: 1, cards: [Uint8Array.from([1, 0]), Uint8Array.from([0, 1])] },
    ];

    // SIMD128 16바이트 청크·4레인 i32x4 청크 및 꼬리 경계(1, 3, 15, 16, 17, 33, 64)를 망라한다.
    let seed = 0x5eed_cafe;
    const nextRand = () => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return seed;
    };
    for (const [width, height, cardCount] of [
      [1, 17, 6],
      [3, 7, 5],
      [15, 9, 8],
      [16, 16, 12],
      [17, 19, 10],
      [33, 21, 14],
      [64, 48, 16],
    ] as const) {
      const faceCount = width * height;
      const cards = Array.from({ length: cardCount }, () => new Uint8Array(faceCount));
      for (let f = 0; f < faceCount; f += 1) {
        const r = nextRand() % (cardCount + 3);
        if (r < cardCount) {
          cards[r]![f] = 1;
          // 중복 소유 시 나중 카드가 덮어쓰는 계약도 함께 검증한다.
          if ((nextRand() & 7) === 0 && r + 2 < cardCount) cards[r + 2]![f] = 1;
        }
      }
      cases.push({ width, height, cards });
    }

    // 실제 partitionStudioLift3dBandFaces 출력에서도 일치 확인
    const side = 32;
    const cells = new Uint8Array(side * side).fill(1);
    const heights = new Float64Array(side * side);
    for (let y = 0; y < side; y += 1) {
      for (let x = 0; x < side; x += 1) {
        heights[y * side + x] = 0.45 * (y / (side - 1)) + (Math.floor(x / 2) % 2 === 0 ? 0 : 0.45);
      }
    }
    const mask = {
      width: side, height: side, cells,
      bounds: { minX: 0, minY: 0, maxX: side - 1, maxY: side - 1 },
      coverage: 1, mode: "full" as const, warnings: [],
    };
    const depth = { width: side, height: side, heights, maxDistance: side / 2 };
    const partitioned = partitionStudioLift3dBandFaces(
      mask,
      studioLift3dBandBuckets(mask, depth, 10),
      10,
    ).filter((card) => card.some((cell) => cell === 1));
    cases.push({ width: side - 1, height: side - 1, cards: partitioned });

    for (const tc of cases) {
      resetScene3dWasmKernelCache(null);
      const jsOut = countStudioLift3dCardDepthGaps(tc.cards, tc.width, tc.height);
      for (const kernel of [kernel64, kernel32]) {
        const direct = tryWasmCountLift3dCardDepthGaps(tc.cards, tc.width, tc.height, kernel);
        expect(direct).toEqual(jsOut);
        resetScene3dWasmKernelCache(kernel);
        expect(countStudioLift3dCardDepthGaps(tc.cards, tc.width, tc.height)).toEqual(jsOut);
        expect(kernel.getSlabUsedBytes()).toBe(0);
      }
    }
  });

  it("normalizeStudioLift3dPositions: 0-ULP 비트 동등성(단일·짝수·홀수·평탄·음수·signed-zero·전체 메시 해시)", () => {
    const sets: Array<{ readonly label: string; readonly verts: readonly StudioLift3dVec3[]; readonly targetHeight: number }> = [
      { label: "single", verts: [{ x: 10.25, y: -4.125, z: 2.5 }], targetHeight: 1.7 },
      {
        label: "flat-epsilon",
        verts: [
          { x: -3.3, y: 5.0, z: 1.1 },
          { x: 4.7, y: 5.0 + 4e-10, z: -2.9 },
          { x: 0.2, y: 5.0 + 8e-10, z: 0.4 },
        ],
        targetHeight: 3.5,
      },
      {
        label: "signed-zero",
        verts: [
          { x: -0, y: 0, z: +0 },
          { x: +0, y: 2.0, z: -0 },
          { x: -0, y: 1.0, z: -0 },
        ],
        targetHeight: 1.7,
      },
      {
        label: "signed-zero-mixed-parity-pos-first",
        verts: [
          { x: 1.0, y: 1.0, z: -1.0 },
          { x: +0, y: +0, z: +0 },
          { x: -0, y: -0, z: -0 },
          { x: 1.0, y: 1.0, z: -1.0 },
        ],
        targetHeight: 2.0,
      },
      {
        label: "signed-zero-mixed-parity-neg-first",
        verts: [
          { x: 1.0, y: 1.0, z: -1.0 },
          { x: -0, y: -0, z: -0 },
          { x: +0, y: +0, z: +0 },
          { x: 1.0, y: 1.0, z: -1.0 },
        ],
        targetHeight: 2.0,
      },
      {
        label: "signed-zero-same-lane-and-odd-tail",
        verts: [
          { x: -0, y: 1.0, z: +0 },
          { x: +0, y: +0, z: -0 },
          { x: +0, y: 2.0, z: -0 },
          { x: -0, y: -0, z: +0 },
          { x: -0, y: -0, z: -0 },
        ],
        targetHeight: 1.7,
      },
    ];

    for (const count of [2, 3, 7, 16, 17, 1025]) {
      const verts: StudioLift3dVec3[] = [];
      for (let i = 0; i < count; i += 1) {
        verts.push({
          x: Math.sin(i * 1.137 + 0.3) * 143.7 - 12.125,
          y: Math.cos(i * 0.719 - 0.5) * 97.3 + 41.25,
          z: Math.sin(i * 2.311 + 1.1) * 53.9 - 7.75,
        });
      }
      sets.push({ label: `n=${count}`, verts, targetHeight: 1.73 });
    }

    for (const tc of sets) {
      resetScene3dWasmKernelCache(null);
      const jsOut = normalizeStudioLift3dPositions(tc.verts, tc.targetHeight);
      for (const kernel of [kernel64, kernel32]) {
        resetScene3dWasmKernelCache(kernel);
        const wasmOut = normalizeStudioLift3dPositions(tc.verts, tc.targetHeight);
        expect(wasmOut.positions).toHaveLength(jsOut.positions.length);
        for (let i = 0; i < jsOut.positions.length; i += 1) {
          expect(f64Bits(wasmOut.positions[i]!.x), `${tc.label}[${i}].x`).toBe(f64Bits(jsOut.positions[i]!.x));
          expect(f64Bits(wasmOut.positions[i]!.y), `${tc.label}[${i}].y`).toBe(f64Bits(jsOut.positions[i]!.y));
          expect(f64Bits(wasmOut.positions[i]!.z), `${tc.label}[${i}].z`).toBe(f64Bits(jsOut.positions[i]!.z));
        }
        expect(f64Bits(wasmOut.bounds.min.x)).toBe(f64Bits(jsOut.bounds.min.x));
        expect(f64Bits(wasmOut.bounds.min.y)).toBe(f64Bits(jsOut.bounds.min.y));
        expect(f64Bits(wasmOut.bounds.min.z)).toBe(f64Bits(jsOut.bounds.min.z));
        expect(f64Bits(wasmOut.bounds.max.x)).toBe(f64Bits(jsOut.bounds.max.x));
        expect(f64Bits(wasmOut.bounds.max.y)).toBe(f64Bits(jsOut.bounds.max.y));
        expect(f64Bits(wasmOut.bounds.max.z)).toBe(f64Bits(jsOut.bounds.max.z));
        expect(kernel.getSlabUsedBytes()).toBe(0);
      }
    }

    // 전체 Lift3D 지오메트리 파이프라인(inflate / relief / parallax) 해시 일치
    for (const mode of ["inflate", "relief", "parallax"] as const) {
      const src = mode === "inflate" ? discImage(48) : verticalGradientImage(48);
      const runPipeline = (kernel: Scene3dWasmKernel | null) => {
        resetScene3dWasmKernelCache(kernel);
        const grid = resampleStudioLift3dImage(src, 36);
        const mask = extractStudioLift3dMask(grid, { mode: mode === "inflate" ? "alpha" : "full" });
        const depth = buildStudioLift3dDepthField(mask, grid, {
          profile: mode === "inflate" ? "round" : "relief",
          smoothing: 1,
        });
        const built = buildStudioLift3dGeometry(mask, depth, {
          mode,
          depthScale: 0.35,
          targetHeight: 1.7,
          layerBands: mode === "parallax" ? 6 : undefined,
        });
        expect(built.ok).toBe(true);
        if (!built.ok) throw new Error(built.detail);
        return { hash: hashStudioEditableMesh(built.value.mesh), warnings: built.warnings };
      };
      const jsBuilt = runPipeline(null);
      for (const kernel of [kernel64, kernel32]) {
        const wasmBuilt = runPipeline(kernel);
        expect(wasmBuilt.hash).toBe(jsBuilt.hash);
        expect(wasmBuilt.warnings).toEqual(jsBuilt.warnings);
      }
    }
  });

  it("NaN·Inf·잘못된 차원·별칭·미로딩·해제 커널에서 Fail-Closed(null 및 0-mutation)로 거절한다", async () => {
    resetScene3dWasmKernelCache(null);
    expect(tryWasmCountLift3dCardDepthGaps([Uint8Array.from([1, 0])], 2, 1)).toBeNull();
    expect(tryWasmNormalizeLift3dPositions([{ x: 0, y: 0, z: 0 }], 1.7)).toBeNull();

    for (const kernel of [kernel64, kernel32]) {
      // 브리지 Fail-Closed 검증
      expect(tryWasmCountLift3dCardDepthGaps([Uint8Array.from([1, 0])], 0, 1, kernel)).toBeNull();
      expect(tryWasmCountLift3dCardDepthGaps([Uint8Array.from([1, 0])], 2, 0, kernel)).toBeNull();
      expect(tryWasmCountLift3dCardDepthGaps([Uint8Array.from([1, 0, 1])], 2, 1, kernel)).toBeNull();
      expect(tryWasmCountLift3dCardDepthGaps([], 65_536, 32_768, kernel)).toBeNull();

      expect(tryWasmNormalizeLift3dPositions([], 1.7, kernel)).toBeNull();
      expect(tryWasmNormalizeLift3dPositions(new Float64Array([1, 2]), 1.7, kernel)).toBeNull();
      expect(tryWasmNormalizeLift3dPositions([{ x: 0, y: 0, z: 0 }], 0, kernel)).toBeNull();
      expect(tryWasmNormalizeLift3dPositions([{ x: 0, y: 0, z: 0 }], Number.NaN, kernel)).toBeNull();
      expect(tryWasmNormalizeLift3dPositions([{ x: Number.NaN, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }], 1.7, kernel)).toBeNull();
      expect(tryWasmNormalizeLift3dPositions([{ x: 0, y: Number.POSITIVE_INFINITY, z: 0 }, { x: 1, y: 1, z: 1 }], 1.7, kernel)).toBeNull();
      expect(tryWasmNormalizeLift3dPositions([{ x: -1e308, y: 0, z: 0 }, { x: 1e308, y: 1, z: 0 }], 100, kernel)).toBeNull();

      // Raw FFI 별칭·NaN 0-mutation 직접 검증
      const raw = kernel.getRawAccess();
      const normFn = raw.exports[SCENE3D_LIFT3D_NORMALIZE_POSITIONS_EXPORT_NAME] as (...a: Array<number | bigint>) => number;
      const gapFn = raw.exports[SCENE3D_LIFT3D_COUNT_CARD_DEPTH_GAPS_EXPORT_NAME] as (...a: Array<number | bigint>) => number;
      const inPtr = raw.alloc(6 * 8, 16);
      const outPtr = raw.alloc(6 * 8, 16);
      const bndPtr = raw.alloc(6 * 8, 16);
      try {
        new Float64Array(raw.memory.buffer, raw.toOffset(inPtr), 6).set([0, Number.NaN, 0, 1, 2, 3]);
        new Float64Array(raw.memory.buffer, raw.toOffset(outPtr), 6).fill(77);
        new Float64Array(raw.memory.buffer, raw.toOffset(bndPtr), 6).fill(88);
        expect(Number(normFn(inPtr, 2, 2.0, inPtr, bndPtr))).toBe(-1); // aliasing
        expect(Number(normFn(inPtr, 2, 2.0, outPtr, bndPtr))).toBe(-3); // NaN
        expect(Array.from(new Float64Array(raw.memory.buffer, raw.toOffset(outPtr), 6))).toEqual([77, 77, 77, 77, 77, 77]);
        expect(Array.from(new Float64Array(raw.memory.buffer, raw.toOffset(bndPtr), 6))).toEqual([88, 88, 88, 88, 88, 88]);
        expect(Number(gapFn(outPtr, 1, 2, 1, outPtr))).toBe(-1); // aliasing
        expect(Number(gapFn(raw.nullPtr, 1, 2, 1, bndPtr))).toBe(-1); // null cards with card_count > 0
        // oversized face_count (> i32::MAX) 거절 및 출력 버퍼 0-mutation 검증
        new Uint32Array(raw.memory.buffer, raw.toOffset(bndPtr), 3).set([11, 22, 33]);
        expect(Number(gapFn(raw.nullPtr, 0, 65_536, 32_768, bndPtr))).toBe(-2);
        expect(Number(gapFn(raw.nullPtr, 0, 1, 0x8000_0000, bndPtr))).toBe(-2);
        expect(Array.from(new Uint32Array(raw.memory.buffer, raw.toOffset(bndPtr), 3))).toEqual([11, 22, 33]);
      } finally {
        raw.free(inPtr, 6 * 8, 16);
        raw.free(outPtr, 6 * 8, 16);
        raw.free(bndPtr, 6 * 8, 16);
      }
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }

    const ephemeral = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels.wasm"),
      { expectMemory64: false },
    );
    ephemeral.dispose();
    expect(tryWasmCountLift3dCardDepthGaps([Uint8Array.from([1, 0])], 2, 1, ephemeral)).toBeNull();
    expect(tryWasmNormalizeLift3dPositions([{ x: 0, y: 0, z: 0 }], 1.7, ephemeral)).toBeNull();
  });

  it("65,536 정점 대규모 메시에서 WASM64 vs JS 0-ULP 동등성과 실행 시간을 실측한다", () => {
    const vertexCount = 65_536;
    const flat = new Float64Array(vertexCount * 3);
    for (let i = 0; i < vertexCount; i += 1) {
      const o = i * 3;
      flat[o] = ((i & 255) - 127.5) * 0.73 + Math.sin(i * 0.013) * 4.2;
      flat[o + 1] = ((i >> 8) - 127.5) * 0.81 + Math.cos(i * 0.017) * 3.1;
      flat[o + 2] = Math.sin(i * 0.031) * 19.5;
    }

    // 워밍업
    const jsRef = normalizePositionsJsReference(flat, 1.7);
    const wasmWarm = tryWasmNormalizeLift3dPositions(flat, 1.7, kernel64);
    expect(wasmWarm).not.toBeNull();

    const rounds = 5;
    const tJs0 = performance.now();
    for (let r = 0; r < rounds; r += 1) {
      normalizePositionsJsReference(flat, 1.7);
    }
    const jsMs = (performance.now() - tJs0) / rounds;

    const tW640 = performance.now();
    let wasmRes: ReturnType<typeof tryWasmNormalizeLift3dPositions> = null;
    for (let r = 0; r < rounds; r += 1) {
      wasmRes = tryWasmNormalizeLift3dPositions(flat, 1.7, kernel64);
    }
    const wasm64Ms = (performance.now() - tW640) / rounds;

    expect(wasmRes).not.toBeNull();
    const gotBits = new BigUint64Array(wasmRes!.positions.buffer);
    const refBits = new BigUint64Array(jsRef.positions.buffer);
    expect(gotBits.length).toBe(refBits.length);
    let bitMismatches = 0;
    for (let i = 0; i < refBits.length; i += 1) {
      if (gotBits[i] !== refBits[i]) bitMismatches += 1;
    }
    expect(bitMismatches).toBe(0);
    expect(f64Bits(wasmRes!.bounds.min.x)).toBe(f64Bits(jsRef.bounds[0]!));
    expect(f64Bits(wasmRes!.bounds.min.y)).toBe(f64Bits(jsRef.bounds[1]!));
    expect(f64Bits(wasmRes!.bounds.min.z)).toBe(f64Bits(jsRef.bounds[2]!));
    expect(f64Bits(wasmRes!.bounds.max.x)).toBe(f64Bits(jsRef.bounds[3]!));
    expect(f64Bits(wasmRes!.bounds.max.y)).toBe(f64Bits(jsRef.bounds[4]!));
    expect(f64Bits(wasmRes!.bounds.max.z)).toBe(f64Bits(jsRef.bounds[5]!));
    expect(kernel64.getSlabUsedBytes()).toBe(0);

    // 순수 WASM64 커널(사전 적재 선형 메모리) 단독 실행 시간 측정
    const raw = kernel64.getRawAccess();
    const normFn = raw.exports[SCENE3D_LIFT3D_NORMALIZE_POSITIONS_EXPORT_NAME] as (...a: Array<number | bigint>) => number;
    const coordBytes = flat.byteLength;
    const inPtr = raw.alloc(coordBytes, 16);
    const outPtr = raw.alloc(coordBytes, 16);
    const bndPtr = raw.alloc(6 * 8, 16);
    let kernel64Ms: number;
    try {
      new Float64Array(raw.memory.buffer, raw.toOffset(inPtr), flat.length).set(flat);
      normFn(inPtr, vertexCount, 1.7, outPtr, bndPtr);
      const tk0 = performance.now();
      for (let r = 0; r < rounds; r += 1) {
        expect(Number(normFn(inPtr, vertexCount, 1.7, outPtr, bndPtr))).toBe(vertexCount);
      }
      kernel64Ms = (performance.now() - tk0) / rounds;
    } finally {
      raw.free(inPtr, coordBytes, 16);
      raw.free(outPtr, coordBytes, 16);
      raw.free(bndPtr, 6 * 8, 16);
    }
    expect(kernel64Ms).toBeGreaterThanOrEqual(0);

    console.info(
      `[lift3d-wasm64-parity] 65,536 verts normalize_positions_f64: JS=${jsMs.toFixed(2)}ms · WASM64-bridge=${wasm64Ms.toFixed(2)}ms · WASM64-kernel=${kernel64Ms.toFixed(2)}ms · 0-ULP=PASS`,
    );
  });
});
