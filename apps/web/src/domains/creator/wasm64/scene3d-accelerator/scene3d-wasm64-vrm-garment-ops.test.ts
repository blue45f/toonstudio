/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  conformGarmentVerticesToBodyProfile,
  createAutoUnderMeshTrimMask,
  resolveGarmentSkinPushout,
  type BodyZoneFitProfile,
  type ConformMeshData,
  type GarmentConformOptions,
} from "../../vrm/studio-vrm-garment-vertex-conform";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_REQUIRED_EXPORTS,
  SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME,
  SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME,
  SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "./scene3d-wasm64-loader";
import {
  tryWasmBuildVrmUndermeshTrimMask,
  tryWasmConformVrmGarmentToBody,
  tryWasmResolveVrmGarmentSkinPushout,
} from "./scene3d-wasm64-vrm-garment-ops";

const PUBLIC_WASM_DIR = path.join(path.resolve(process.cwd()), "apps/web/public/wasm");

function readWasmBinary(fileName: string): Uint8Array {
  const fullPath = path.join(PUBLIC_WASM_DIR, fileName);
  expect(existsSync(fullPath)).toBe(true);
  const raw = readFileSync(fullPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function makePrng(seedInit: number): () => number {
  let state = seedInit >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0xffff_ffff;
  };
}

function float32UlpDiff(a: number, b: number): number {
  const fa = new Float32Array([a]);
  const fb = new Float32Array([b]);
  const ia = new Int32Array(fa.buffer)[0]!;
  const ib = new Int32Array(fb.buffer)[0]!;
  const oa = ia < 0 ? 0x8000_0000 - ia : ia;
  const ob = ib < 0 ? 0x8000_0000 - ib : ib;
  return Math.abs(oa - ob);
}

function createSyntheticBodyAndGarment(bodyCount: number, garmentCount: number, seed: number): {
  body: ConformMeshData;
  garment: Float32Array;
} {
  const rand = makePrng(seed);
  const bodyPos: number[] = [];
  const bodyNrm: number[] = [];
  for (let i = 0; i < bodyCount; i += 1) {
    const theta = rand() * Math.PI * 2;
    const y = 0.35 + rand() * 1.2;
    const r = 0.14 + (rand() - 0.5) * 0.04;
    const ca = Math.cos(theta);
    const sa = Math.sin(theta);
    bodyPos.push(r * ca, y, r * sa);
    if (i % 31 === 0) {
      bodyNrm.push(0, 0, 0);
    } else {
      bodyNrm.push(ca, (rand() - 0.5) * 0.25, sa);
    }
  }
  // 동일 거리 타이브레이크(낮은 인덱스 우선 검증) + 극단 좌표 + 비유한 좌표
  bodyPos.push(
    0.0, 1.0, 0.0,
    0.0, 1.0, 0.0,
    1e20, 1e20, 1e20,
    Number.NaN, 1.0, 0.0,
    Number.POSITIVE_INFINITY, 1.0, 0.0,
  );
  bodyNrm.push(
    0, 0, 1,
    0, 1, 0,
    0, 0, 1,
    0, 0, 1,
    0, 0, 1,
  );

  const garmentPos: number[] = [];
  for (let i = 0; i < garmentCount; i += 1) {
    const theta = rand() * Math.PI * 2;
    const y = 0.3 + rand() * 1.3;
    const r = 0.132 + (rand() - 0.5) * 0.05;
    garmentPos.push(r * Math.cos(theta), y, r * Math.sin(theta));
  }
  garmentPos.push(
    0.0, 1.0, -0.004,
    0.0, 1.0, 0.12,
    1e20, 1e20, 1e20,
    Number.NaN, 0.5, 0.0,
  );

  return {
    body: {
      positions: new Float32Array(bodyPos),
      normals: new Float32Array(bodyNrm),
      indices: new Uint32Array(0),
    },
    garment: new Float32Array(garmentPos),
  };
}

function bruteForcePushoutOracle(
  garmentPositions: Float32Array,
  body: ConformMeshData,
  options: GarmentConformOptions,
) {
  const out = new Float32Array(garmentPositions);
  const bPos = body.positions;
  const bNrm = body.normals;
  const bCnt = Math.floor(bPos.length / 3);
  const clearanceM = Math.max(0.0005, options.minClearanceMm * 0.001);
  const maxRadiusSq = Math.max(0.01, options.collisionSearchRadiusM) ** 2;
  const iterations = Math.max(1, Math.min(6, Math.floor(options.pushoutIterations)));
  let initial = 0;
  let maxPushM = 0;

  const evalAt = (g: number) => {
    const gx = out[g]!;
    const gy = out[g + 1]!;
    const gz = out[g + 2]!;
    let bestD = maxRadiusSq;
    let bestB3 = -1;
    for (let b = 0; b < bCnt; b += 1) {
      const b3 = b * 3;
      const dx = gx - bPos[b3]!;
      const dy = gy - bPos[b3 + 1]!;
      const dz = gz - bPos[b3 + 2]!;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestD) {
        bestD = dSq;
        bestB3 = b3;
      }
    }
    if (bestB3 < 0) return null;
    const nx = bNrm[bestB3]!;
    const ny = bNrm[bestB3 + 1]!;
    const nz = bNrm[bestB3 + 2]!;
    const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!Number.isFinite(nLen) || nLen <= 1e-8) return null;
    const invN = 1 / nLen;
    const unx = nx * invN;
    const uny = ny * invN;
    const unz = nz * invN;
    const sd = (gx - bPos[bestB3]!) * unx + (gy - bPos[bestB3 + 1]!) * uny + (gz - bPos[bestB3 + 2]!) * unz;
    return { sd, unx, uny, unz };
  };

  for (let iter = 0; iter < iterations; iter += 1) {
    for (let g = 0; g < out.length; g += 3) {
      const hit = evalAt(g);
      if (hit && hit.sd < clearanceM) {
        if (iter === 0) initial += 1;
        const push = clearanceM - hit.sd;
        out[g] = out[g]! + hit.unx * push;
        out[g + 1] = out[g + 1]! + hit.uny * push;
        out[g + 2] = out[g + 2]! + hit.unz * push;
        if (push > maxPushM) maxPushM = push;
      }
    }
  }
  let remaining = 0;
  for (let g = 0; g < out.length; g += 3) {
    const hit = evalAt(g);
    if (hit && hit.sd < clearanceM - 1e-4) remaining += 1;
  }
  return {
    positions: out,
    initialPenetrationCount: initial,
    remainingPenetrationCount: remaining,
    maxPushoutMm: maxPushM / 0.001,
  };
}

function bruteForceTrimOracle(
  body: ConformMeshData,
  garmentPositions: Float32Array,
  coverRadiusM: number,
): Uint8Array {
  const bCnt = Math.floor(body.positions.length / 3);
  const gCnt = Math.floor(garmentPositions.length / 3);
  const flags = new Uint8Array(bCnt);
  const rSq = Math.max(0.005, coverRadiusM) ** 2;
  for (let b = 0; b < bCnt; b += 1) {
    const b3 = b * 3;
    const bx = body.positions[b3]!;
    const by = body.positions[b3 + 1]!;
    const bz = body.positions[b3 + 2]!;
    const nx = body.normals[b3]!;
    const ny = body.normals[b3 + 1]!;
    const nz = body.normals[b3 + 2]!;
    for (let g = 0; g < gCnt; g += 1) {
      const g3 = g * 3;
      const dx = garmentPositions[g3]! - bx;
      const dy = garmentPositions[g3 + 1]! - by;
      const dz = garmentPositions[g3 + 2]! - bz;
      if (dx * dx + dy * dy + dz * dz <= rSq && dx * nx + dy * ny + dz * nz >= -0.005) {
        flags[b] = 1;
        break;
      }
    }
  }
  return flags;
}

describe("VRM 의상 버텍스 컨폼·피부 밀어내기·언더메시 트리밍 WASM64/WASM32 정밀 동등성", () => {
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

  it("필수 export 등록과 RawAccess 타입 선언이 wasm64/wasm32 모두에서 활성화된다", () => {
    expect(SCENE3D_REQUIRED_EXPORTS).toContain(SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME);
    expect(SCENE3D_REQUIRED_EXPORTS).toContain(SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME);
    expect(SCENE3D_REQUIRED_EXPORTS).toContain(SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME);
    for (const kernel of [kernel64, kernel32]) {
      const raw = kernel.getRawAccess();
      expect(raw.hasVrmGarmentConformOps).toBe(true);
      expect(typeof raw.conformVrmGarmentToBody).toBe("function");
      expect(typeof raw.resolveVrmGarmentSkinPushout).toBe("function");
      expect(typeof raw.buildVrmUndermeshTrimMask).toBe("function");
    }
  });

  it("체형 컨폼 · 피부 밀어내기 · 언더메시 트리밍이 브루트포스 JS 정본과 일치한다", () => {
    const { body, garment } = createSyntheticBodyAndGarment(260, 220, 0x1234_5678);
    const profile: BodyZoneFitProfile = {
      heightScale: 1.15,
      shoulderWidthScale: 1.24,
      chestDepthScale: 0.91,
      waistWidthScale: 0.84,
      hipWidthScale: 1.19,
    };
    const pushOpts: GarmentConformOptions = {
      minClearanceMm: 3.5,
      pushoutIterations: 3,
      collisionSearchRadiusM: 0.12,
    };

    resetScene3dWasmKernelCache(null);
    const jsConformed = conformGarmentVerticesToBodyProfile(garment, profile, 1.68);
    const refPushout = bruteForcePushoutOracle(garment, body, pushOpts);
    const refTrim = bruteForceTrimOracle(body, garment, 0.055);

    // 대규모 JS 27셀 공간 해시 폴백(>= 4096쌍) 역시 브루트포스 정본과 완전 일치 검증
    const jsGridPushout = resolveGarmentSkinPushout(garment, body, pushOpts);
    const jsGridTrim = createAutoUnderMeshTrimMask(body, garment, 0.055);
    expect(jsGridPushout.initialPenetrationCount).toBe(refPushout.initialPenetrationCount);
    expect(jsGridPushout.remainingPenetrationCount).toBe(refPushout.remainingPenetrationCount);
    expect(Math.abs(jsGridPushout.maxPushoutMm - refPushout.maxPushoutMm)).toBeLessThanOrEqual(1e-12);
    expect(Array.from(jsGridTrim.hiddenFlags)).toEqual(Array.from(refTrim));

    for (const kernel of [kernel64, kernel32]) {
      const wConform = tryWasmConformVrmGarmentToBody(garment, profile, 1.68, kernel);
      expect(wConform).not.toBeNull();
      for (let i = 0; i < jsConformed.length; i += 1) {
        if (Number.isNaN(jsConformed[i]!)) {
          expect(Number.isNaN(wConform![i]!)).toBe(true);
        } else {
          expect(float32UlpDiff(wConform![i]!, jsConformed[i]!)).toBeLessThanOrEqual(1);
        }
      }

      const wPush = tryWasmResolveVrmGarmentSkinPushout(garment, body.positions, body.normals, pushOpts, kernel);
      expect(wPush).not.toBeNull();
      expect(wPush!.initialPenetrationCount).toBe(refPushout.initialPenetrationCount);
      expect(wPush!.remainingPenetrationCount).toBe(refPushout.remainingPenetrationCount);
      expect(Math.abs(wPush!.maxPushoutMm - refPushout.maxPushoutMm)).toBeLessThanOrEqual(1e-12);
      for (let i = 0; i < refPushout.positions.length; i += 1) {
        if (Number.isNaN(refPushout.positions[i]!)) {
          expect(Number.isNaN(wPush!.positions[i]!)).toBe(true);
        } else {
          expect(wPush!.positions[i]).toBe(refPushout.positions[i]);
        }
      }

      const wTrim = tryWasmBuildVrmUndermeshTrimMask(body.positions, body.normals, garment, 0.055, kernel);
      expect(wTrim).not.toBeNull();
      expect(Array.from(wTrim!)).toEqual(Array.from(refTrim));

      // 전역 커널 배선(투명 가속) 검증
      resetScene3dWasmKernelCache(kernel);
      const wiredPush = resolveGarmentSkinPushout(garment, body, pushOpts);
      const wiredTrim = createAutoUnderMeshTrimMask(body, garment, 0.055);
      expect(wiredPush.initialPenetrationCount).toBe(refPushout.initialPenetrationCount);
      expect(wiredPush.remainingPenetrationCount).toBe(refPushout.remainingPenetrationCount);
      expect(Array.from(wiredTrim.hiddenFlags)).toEqual(Array.from(refTrim));
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }
  });

  it("미로딩·잘못된 입력·비유한 파라미터·해제된 커널에서는 예외 없이 null(Fail-Closed)을 반환한다", async () => {
    const pos = new Float32Array([0, 1, 0]);
    const nrm = new Float32Array([0, 0, 1]);
    const prof: BodyZoneFitProfile = {
      heightScale: 1, shoulderWidthScale: 1, chestDepthScale: 1, waistWidthScale: 1, hipWidthScale: 1,
    };
    const opts: GarmentConformOptions = { minClearanceMm: 3.5, pushoutIterations: 2, collisionSearchRadiusM: 0.12 };

    resetScene3dWasmKernelCache(null);
    expect(tryWasmConformVrmGarmentToBody(pos, prof)).toBeNull();
    expect(tryWasmResolveVrmGarmentSkinPushout(pos, pos, nrm, opts)).toBeNull();
    expect(tryWasmBuildVrmUndermeshTrimMask(pos, nrm, pos, 0.045)).toBeNull();

    // 비정상 길이/비유한 파라미터 거부
    expect(tryWasmConformVrmGarmentToBody(new Float32Array([1, 2]), prof, 1.7, kernel64)).toBeNull();
    expect(tryWasmConformVrmGarmentToBody(pos, { ...prof, heightScale: Number.NaN }, 1.7, kernel64)).toBeNull();
    expect(tryWasmResolveVrmGarmentSkinPushout(pos, pos, new Float32Array(1), opts, kernel64)).toBeNull();
    expect(tryWasmResolveVrmGarmentSkinPushout(pos, pos, nrm, { ...opts, collisionSearchRadiusM: Number.POSITIVE_INFINITY }, kernel64)).toBeNull();
    expect(tryWasmBuildVrmUndermeshTrimMask(pos, nrm, pos, Number.NaN, kernel64)).toBeNull();

    // M2: 1 GiB FFI 버퍼 상한 초과 정점 수는 할당 시도 없이 null로 fail-closed
    const fakeHuge = Object.create(Float32Array.prototype, {
      length: { value: 90_000_000 * 3 },
    }) as Float32Array;
    expect(tryWasmConformVrmGarmentToBody(fakeHuge, prof, 1.7, kernel64)).toBeNull();
    expect(tryWasmResolveVrmGarmentSkinPushout(fakeHuge, pos, nrm, opts, kernel64)).toBeNull();
    expect(tryWasmBuildVrmUndermeshTrimMask(pos, nrm, fakeHuge, 0.045, kernel64)).toBeNull();

    // 해제된 커널 Fail-Closed
    const ephemeral = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels.wasm"),
      { expectMemory64: false },
    );
    ephemeral.dispose();
    expect(tryWasmConformVrmGarmentToBody(pos, prof, 1.7, ephemeral)).toBeNull();
    expect(tryWasmResolveVrmGarmentSkinPushout(pos, pos, nrm, opts, ephemeral)).toBeNull();
    expect(tryWasmBuildVrmUndermeshTrimMask(pos, nrm, pos, 0.045, ephemeral)).toBeNull();
  });
});
