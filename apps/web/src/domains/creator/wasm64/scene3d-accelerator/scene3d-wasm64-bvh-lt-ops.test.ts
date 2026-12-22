/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT } from "../../contracts/studio-bg3d-six-pass-settings";
import {
  assembleStudioBg3dSixPassLtLayers,
  multiplyStudioBg3dByteRounded,
} from "../../bg3d/studio-bg3d-six-pass-lt-render";
import {
  extractStudioLift3dMask,
  resampleStudioLift3dImage,
} from "../../lift3d/studio-lift3d-mask";
import { buildStudioLift3dGeometry } from "../../lift3d/studio-lift3d-mesh";
import { buildStudioLift3dDepthField } from "../../lift3d/studio-lift3d-depth";
import {
  discImage,
  opaqueSquareImage,
  verticalGradientImage,
} from "../../lift3d/studio-lift3d.test-fixture";
import { createRandomTriangleSoup } from "../../scene-3d/pathtrace-test-scenes";
import { buildStudioPathtraceBvh } from "../../studio-pathtrace-bvh";
import {
  tryWasmAssembleSixPassLtLayers,
  tryWasmBuildPathtraceSahBvh,
  tryWasmRefineLift3dMaskAndQuads,
  tryWasmResampleLift3dBoxGrid,
} from "./scene3d-wasm64-bvh-lt-ops";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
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

function bufEq(a: ArrayBufferView, b: ArrayBufferView): boolean {
  const ba = Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  const bb = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  return Buffer.compare(ba, bb) === 0;
}

describe("BVH 빌드 · Lift3D 리샘플/마스크/사각형 · 6패스 LT WASM64/WASM32 바이트 동등성", () => {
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

  it("SAH BVH가 1k/10k/50k·퇴화 평면 점군에서 JS와 바이트 단위 100% 동일하다", () => {
    const cases: Array<{ label: string; positions: Float32Array; indices: Uint32Array }> = [
      { label: "1k", ...createRandomTriangleSoup(17, 1000) },
      { label: "10k", ...createRandomTriangleSoup(29, 10000) },
      { label: "50k", ...createRandomTriangleSoup(43, 50000) },
    ];

    // 동중심 퇴화 + 공평면 점군(중앙값 분할 폴백 + 타이브레이크 강제)
    const degCount = 256;
    const degPos = new Float32Array(degCount * 9);
    const degIdx = new Uint32Array(degCount * 3);
    for (let t = 0; t < degCount; t += 1) {
      const s = 1 + (t % 17) * 0.01;
      degPos.set([-s, -s, 0, s, -s, 0, 0, s, 0], t * 9);
      degIdx.set([t * 3, t * 3 + 1, t * 3 + 2], t * 3);
    }
    cases.push({ label: "degenerate-256", positions: degPos, indices: degIdx });

    for (const c of cases) {
      resetScene3dWasmKernelCache(null);
      const js = buildStudioPathtraceBvh(c.positions, c.indices);
      for (const [name, kernel] of [["wasm64", kernel64], ["wasm32", kernel32]] as const) {
        const w = tryWasmBuildPathtraceSahBvh(c.positions, c.indices, kernel);
        expect(w, `${c.label} ${name}`).not.toBeNull();
        expect(w!.nodeCount, `${c.label} ${name} nodeCount`).toBe(js.nodeCount);
        expect(w!.maxDepth, `${c.label} ${name} maxDepth`).toBe(js.maxDepth);
        expect(w!.triangleCount).toBe(js.triangleCount);
        expect(bufEq(w!.nodeBounds, js.nodeBounds), `${c.label} ${name} nodeBounds`).toBe(true);
        expect(bufEq(w!.nodeMeta, js.nodeMeta), `${c.label} ${name} nodeMeta`).toBe(true);
        expect(bufEq(w!.triIndex, js.triIndex), `${c.label} ${name} triIndex`).toBe(true);
      }
    }

    // 배선 확인: 준비된 전역 커널이 있을 때 buildStudioPathtraceBvh도 동일 결과 반환
    const small = createRandomTriangleSoup(5, 128);
    resetScene3dWasmKernelCache(null);
    const refSmall = buildStudioPathtraceBvh(small.positions, small.indices);
    resetScene3dWasmKernelCache(kernel64);
    const wiredSmall = buildStudioPathtraceBvh(small.positions, small.indices);
    expect(bufEq(wiredSmall.nodeBounds, refSmall.nodeBounds)).toBe(true);
    expect(bufEq(wiredSmall.nodeMeta, refSmall.nodeMeta)).toBe(true);
    expect(bufEq(wiredSmall.triIndex, refSmall.triIndex)).toBe(true);
  });

  it("Lift3D 리샘플·마스크 정제·사각형 핀치 제거가 JS와 바이트 단위 동일하다", () => {
    const images = [discImage(97), opaqueSquareImage(83), verticalGradientImage(71)];
    for (const img of images) {
      resetScene3dWasmKernelCache(null);
      const jsGrid = resampleStudioLift3dImage(img, 48);
      const jsAlpha = extractStudioLift3dMask(jsGrid, { mode: "alpha", despeckle: true, keepLargestPart: true });
      const jsKey = extractStudioLift3dMask(jsGrid, { mode: "key", despeckle: true, keepLargestPart: true });
      const jsDepth = buildStudioLift3dDepthField(jsAlpha, jsGrid, { profile: "round", smoothing: 1 });
      const jsGeo = buildStudioLift3dGeometry(jsAlpha, jsDepth, { mode: "inflate", depthScale: 0.25, targetHeight: 1.7 });

      for (const kernel of [kernel64, kernel32]) {
        const wGrid = tryWasmResampleLift3dBoxGrid(img.pixels, img.width, img.height, jsGrid.width, jsGrid.height, kernel);
        expect(wGrid).not.toBeNull();
        expect(bufEq(wGrid!.color, jsGrid.color)).toBe(true);
        expect(bufEq(wGrid!.alpha, jsGrid.alpha)).toBe(true);
        expect(bufEq(wGrid!.luminance, jsGrid.luminance)).toBe(true);

        resetScene3dWasmKernelCache(kernel);
        const wAlpha = extractStudioLift3dMask(wGrid!, { mode: "alpha", despeckle: true, keepLargestPart: true });
        const wKey = extractStudioLift3dMask(wGrid!, { mode: "key", despeckle: true, keepLargestPart: true });
        expect(bufEq(wAlpha.cells, jsAlpha.cells)).toBe(true);
        expect(wAlpha.bounds).toEqual(jsAlpha.bounds);
        expect(wAlpha.coverage).toBe(jsAlpha.coverage);
        expect(bufEq(wKey.cells, jsKey.cells)).toBe(true);
        expect(wKey.bounds).toEqual(jsKey.bounds);
        const wDepth = buildStudioLift3dDepthField(wAlpha, wGrid!, { profile: "round", smoothing: 1 });
        const wGeo = buildStudioLift3dGeometry(wAlpha, wDepth, { mode: "inflate", depthScale: 0.25, targetHeight: 1.7 });
        expect(wGeo.ok).toBe(jsGeo.ok);
        if (wGeo.ok && jsGeo.ok) {
          expect(wGeo.value.quadCount).toBe(jsGeo.value.quadCount);
          expect(wGeo.warnings).toEqual(jsGeo.warnings);
        }
      }
    }

    // NW-SE 및 NE-SW 양방향 대각 핀치 제거 + 1열 원본 리샘플 경계
    const pinchCells = new Uint8Array([
      1, 1, 0, 1, 1,
      1, 1, 1, 1, 1,
      0, 1, 1, 1, 0,
      0, 0, 0, 0, 0,
    ]);
    for (const kernel of [kernel64, kernel32]) {
      const r = tryWasmRefineLift3dMaskAndQuads(pinchCells, 5, 4, { buildQuads: true }, kernel);
      expect(r).not.toBeNull();
      expect(r!.droppedPinches).toBe(2);
      expect(r!.quads![4]).toBe(0);
      expect(r!.quads![7]).toBe(0);
    }
    const narrowPx = new Uint8Array([255, 10, 20, 255, 10, 200, 30, 0]);
    const narrowJs = resampleStudioLift3dImage({ width: 1, height: 2, pixels: narrowPx }, 10);
    const narrowW = tryWasmResampleLift3dBoxGrid(narrowPx, 1, 2, narrowJs.width, narrowJs.height, kernel64);
    expect(narrowW).not.toBeNull();
    expect(bufEq(narrowW!.color, narrowJs.color)).toBe(true);
    expect(bufEq(narrowW!.alpha, narrowJs.alpha)).toBe(true);
  });

  it("6패스 LT 합성기가 전 65,536 (sa, sha) 조합·꼬리 픽셀·오류 경계에서 비트 완전 일치한다", () => {
    const total = 65536;
    const flat = new Uint8Array(total * 4);
    const shadow = new Uint8Array(total * 4);
    const linearDepth = new Float32Array(total);
    for (let sa = 0; sa < 256; sa += 1) {
      for (let sha = 0; sha < 256; sha += 1) {
        const p = sa * 256 + sha;
        flat[p * 4] = (sa * 3) & 255;
        flat[p * 4 + 1] = sha;
        flat[p * 4 + 2] = (sa ^ sha) & 255;
        flat[p * 4 + 3] = sa;
        shadow[p * 4 + 3] = sha;
        linearDepth[p] = ((p * 37) % 1001) / 1000;
      }
    }

    const settings = { ...DEFAULT_STUDIO_BG3D_SIX_PASS_LT, fogNearMeters: 2, fogFarMeters: 8 };
    const input = {
      width: 256,
      height: 256,
      rgba: flat,
      flatColorRgba: flat,
      shadowRgba: shadow,
      linearDepth,
      linearDepthNearMeters: 0.5,
      linearDepthFarMeters: 10.5,
    };
    const emptyGen = { toneLayer: null, textureLayer: null, mainLayer: null };
    resetScene3dWasmKernelCache(null);
    const jsLayers = assembleStudioBg3dSixPassLtLayers(input, settings, emptyGen);

    for (const kernel of [kernel64, kernel32]) {
      resetScene3dWasmKernelCache(kernel);
      const wLayers = assembleStudioBg3dSixPassLtLayers(input, settings, emptyGen);
      for (let i = 0; i < 3; i += 1) {
        expect(bufEq(wLayers[i]!.data, jsLayers[i]!.data), `layer ${i}`).toBe(true);
      }
      // 전 65,536쌍 shadow alpha 정밀 검증
      for (let p = 0; p < total; p += 1) {
        const sa = flat[p * 4 + 3]!;
        const sha = shadow[p * 4 + 3]!;
        const want = sa === 0 || sha === 0 ? 0 : multiplyStudioBg3dByteRounded(sha, sa);
        expect(wLayers[2]!.data[p * 4 + 3]).toBe(want);
      }
      // 꼬리 픽셀(길이 5) + 비유한/범위 밖 깊이 -> 정확한 RangeError
      for (const bad of [Number.NaN, -0.01, 1.01, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        const badDepth = Float32Array.of(0.1, 0.2, 0.3, 0.4, bad);
        expect(() => assembleStudioBg3dSixPassLtLayers({
          width: 5,
          height: 1,
          rgba: new Uint8Array(20),
          flatColorRgba: new Uint8Array(20),
          shadowRgba: new Uint8Array(20),
          linearDepth: badDepth,
          linearDepthNearMeters: 0,
          linearDepthFarMeters: 10,
        }, settings, emptyGen)).toThrowError(new RangeError("6패스 선형 깊이는 0..1이어야 해요."));
      }
      // SIMD 레인(인덱스 1) 범위 밖 깊이 거부
      const badLane = tryWasmAssembleSixPassLtLayers({
        pixelCount: 4,
        flatColorRgba: new Uint8Array(16),
        shadowRgba: new Uint8Array(16),
        linearDepth: Float32Array.of(0, -0.5, 0.5, 1),
        near: 0,
        far: 10,
        fogNear: 2,
        fogFar: 8,
        tintRgbPacked: 0xaad7fe,
      }, kernel);
      expect(badLane).toEqual({ ok: false, reason: "invalid-depth" });
    }
  });
});
